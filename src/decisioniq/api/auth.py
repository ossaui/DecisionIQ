"""Account authentication and revocable, short-lived bearer sessions."""
from __future__ import annotations

import os
import re
import secrets
import threading
import time
import uuid
from contextvars import ContextVar

import jwt
from argon2 import PasswordHasher, Type
from argon2.exceptions import VerificationError
from fastapi import HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError

from decisioniq.storage.store import AuthSessionRecord, UserRecord, WorkspaceStore

current_user: ContextVar[str | None] = ContextVar("current_user", default=None)
TTL = 8 * 60 * 60


class Credentials(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        value = value.strip().lower()
        if not re.fullmatch(r"[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+", value):
            raise ValueError("Enter a valid email address.")
        return value


class AuthService:
    def __init__(self, store: WorkspaceStore, secret: str | None = None):
        self.store = store
        self.secret = secret or os.getenv("JWT_SECRET_KEY")
        if not self.secret:
            if os.getenv("DECISIONIQ_ENV", "").lower() == "production":
                raise RuntimeError("JWT_SECRET_KEY must be configured in production.")
            self.secret = secrets.token_urlsafe(48)
        if len(self.secret.strip().encode()) < 32:
            raise RuntimeError("JWT_SECRET_KEY must contain at least 32 characters.")
        self.hasher = PasswordHasher(type=Type.ID, time_cost=2, memory_cost=19456, parallelism=1)
        self.dummy_hash = self.hasher.hash(secrets.token_urlsafe(32))
        self._attempts: dict[str, tuple[float, int]] = {}
        self._lock = threading.Lock()

    def throttle(self, request: Request, email: str) -> None:
        # Per-process bounded limiter; do not trust arbitrary forwarding headers.
        ip = request.client.host if request.client else "unknown"
        now = time.monotonic()
        with self._lock:
            self._attempts = {k: v for k, v in self._attempts.items() if now - v[0] < 300}
            keys = [(f"ip:{ip}", 40), (f"email:{email}", 12)]
            for key, limit in keys:
                if self._attempts.get(key, (now, 0))[1] >= limit:
                    raise HTTPException(429, "Too many sign-in attempts. Try again in five minutes.")
            if len(self._attempts) >= 10000:
                raise HTTPException(429, "Too many authentication requests. Try again later.")
            for key, _ in keys:
                start, count = self._attempts.get(key, (now, 0))
                self._attempts[key] = (start, count + 1)

    def _session(self, user: UserRecord, s) -> dict:
        now = int(time.time())
        sid = uuid.uuid4().hex
        s.execute(delete(AuthSessionRecord).where(AuthSessionRecord.expires_at <= now))
        s.add(AuthSessionRecord(id=sid, user_id=user.id, expires_at=now + TTL))
        token = jwt.encode({"sub": user.id, "jti": sid, "iat": now, "exp": now + TTL,
                            "iss": "decisioniq", "aud": "decisioniq-api"}, self.secret, algorithm="HS256")
        result = {"access_token": token, "token_type": "bearer", "expires_in": TTL,
                  "user": {"id": user.id, "email": user.email}}
        s.commit()
        return result

    def register(self, req: Credentials, request: Request) -> dict:
        self.throttle(request, req.email)
        if len(req.password) < 12:
            raise HTTPException(400, "Use a password with at least 12 characters.")
        with self.store.SessionLocal() as s:
            user = UserRecord(id=uuid.uuid4().hex, email=req.email, password_hash=self.hasher.hash(req.password),
                              created_at=self.store._now())
            s.add(user)
            try:
                s.flush()
                return self._session(user, s)
            except IntegrityError:
                s.rollback()
                raise HTTPException(409, "Unable to create account. If you already registered, sign in.") from None

    def login(self, req: Credentials, request: Request) -> dict:
        self.throttle(request, req.email)
        with self.store.SessionLocal() as s:
            user = s.scalar(select(UserRecord).where(UserRecord.email == req.email))
            try:
                valid = self.hasher.verify(user.password_hash if user else self.dummy_hash, req.password)
            except VerificationError:
                valid = False
            if not user or not valid:
                raise HTTPException(401, "Invalid email or password.")
            if self.hasher.check_needs_rehash(user.password_hash):
                user.password_hash = self.hasher.hash(req.password)
            return self._session(user, s)

    def authenticate(self, request: Request) -> dict | None:
        header = request.headers.get("authorization")
        if not header:
            return None
        scheme, _, token = header.partition(" ")
        invalid = HTTPException(401, "Sign in to continue.", headers={"WWW-Authenticate": "Bearer"})
        if scheme.lower() != "bearer" or not token or len(token) > 4096:
            raise invalid
        try:
            claims = jwt.decode(token, self.secret, algorithms=["HS256"], audience="decisioniq-api",
                                issuer="decisioniq", options={"require": ["sub", "jti", "iat", "exp"]})
            if not all(isinstance(claims[k], str) and re.fullmatch(r"[0-9a-f]{32}", claims[k])
                       for k in ("jti", "sub")):
                raise invalid
        except (jwt.InvalidTokenError, TypeError, ValueError, OverflowError):
            raise invalid from None
        with self.store.SessionLocal() as s:
            session = s.get(AuthSessionRecord, claims["jti"])
            user = s.get(UserRecord, claims["sub"])
            if not session or not user or session.user_id != user.id or session.expires_at <= time.time():
                raise invalid
            return {"id": user.id, "email": user.email, "session_id": session.id}

    def logout(self, principal: dict) -> None:
        with self.store.SessionLocal() as s:
            s.execute(delete(AuthSessionRecord).where(AuthSessionRecord.id == principal["session_id"]))
            s.commit()


def require_user() -> str:
    user = current_user.get()
    if not user:
        raise HTTPException(401, "Sign in to manage your datasets.", headers={"WWW-Authenticate": "Bearer"})
    return user
