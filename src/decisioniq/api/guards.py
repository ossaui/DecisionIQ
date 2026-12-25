"""Request limits for a single API process. No bodies, headers or identifiers in logs."""
import logging
import os
import threading
import time
from collections import OrderedDict
from pathlib import Path
from zipfile import BadZipFile, ZipFile

from fastapi import HTTPException, Request
from starlette.formparsers import MultiPartException
from starlette.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

LOG = logging.getLogger("decisioniq.security")
MIB = 1024 * 1024
MAX_ROWS = 250_000
MAX_COLS = 512
MAX_CELLS = 5_000_000
MAX_UPLOAD = int(os.getenv("DECISIONIQ_UPLOAD_MB", "25")) * MIB
if not MIB <= MAX_UPLOAD <= 250 * MIB:
    raise RuntimeError("DECISIONIQ_UPLOAD_MB must be between 1 and 250.")
UPLOAD = "/api/v1/datasets/upload"


class Window:
    def __init__(self):
        self.buckets = OrderedDict()
        self.lock = threading.Lock()

    def accept(self, key, limit):
        now = time.monotonic()
        with self.lock:
            while self.buckets and next(iter(self.buckets.values()))[0] <= now:
                self.buckets.popitem(last=False)
            if key not in self.buckets and len(self.buckets) >= 10000:
                return False
            expiry, count = self.buckets.get(key, (now + 60, 0))
            if count >= limit:
                return False
            self.buckets[key] = (expiry, count + 1)
            return True


class RequestGuard:
    def __init__(self, app, auth):
        self.app, self.auth = app, auth
        self.window = Window()
        self.slots = threading.BoundedSemaphore(2)

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or not scope["path"].startswith("/api/"):
            return await self.app(scope, receive, send)
        req = Request(scope)
        path = scope["path"].rstrip("/")
        upload = path == UPLOAD and req.method == "POST"
        cap = MAX_UPLOAD + MIB if upload else (16384 if "/auth/" in path else MIB)
        used = 0
        started = False

        async def bounded_receive():
            nonlocal used
            msg = await receive()
            used += len(msg.get("body", b""))
            if used > cap:
                if req.headers.get("content-type", "").startswith("multipart/form-data"):
                    # Starlette closes partial temporary files on this exception.
                    raise MultiPartException("Request too large.")
                raise HTTPException(413, "Request too large.")
            return msg

        async def respond(msg):
            nonlocal started
            if msg["type"] == "http.response.start":
                started = True
                if used > cap:
                    msg["status"] = 413
                status = msg["status"]
                if status >= 400:
                    LOG.warning("request_rejected status=%d category=%s", status, category)
                msg["headers"] = list(msg.get("headers", [])) + [
                    (b"cache-control", b"no-store"), (b"x-content-type-options", b"nosniff"),
                    (b"x-frame-options", b"DENY"), (b"referrer-policy", b"no-referrer"),
                    (b"permissions-policy", b"camera=(), microphone=(), geolocation=()"),
                    (b"content-security-policy", b"default-src 'none'; frame-ancestors 'none'; base-uri 'none'")]
                if scope["scheme"] == "https":
                    msg["headers"].append((b"strict-transport-security", b"max-age=31536000"))
            await send(msg)

        category = "api"
        held = False
        try:
            if "/auth/" in path:
                category = "auth"
            elif upload:
                category = "upload"
            elif path.endswith("/ai/query"):
                category = "ai"
            elif path.startswith("/api/v1/datasets/") and (
                req.method == "POST" or path.endswith(("/statistics", "/relationships", "/temporal", "/anomalies", "/ml/explain"))
            ):
                category = "analysis"
            length = req.headers.get("content-length")
            if length is not None:
                if not length.isascii() or not length.isdecimal() or len(length) > 16:
                    raise HTTPException(400, "Invalid request length.")
                if int(length) > cap:
                    raise HTTPException(413, "Request too large.")
            if upload:
                # Dependencies on multipart endpoints run only after parsing.
                if not await run_in_threadpool(self.auth.authenticate, req):
                    raise HTTPException(401, "Sign in to upload datasets.", headers={"WWW-Authenticate": "Bearer"})
            if category in {"upload", "ai", "analysis"} and req.method != "OPTIONS":
                host = req.client.host if req.client else "unknown"
                if not self.window.accept((host, category), {"upload": 12, "ai": 20, "analysis": 60}[category]):
                    raise HTTPException(429, "Request limit reached. Retry shortly.", headers={"Retry-After": "60"})
                held = self.slots.acquire(blocking=False)
                if not held:
                    raise HTTPException(429, "Analysis busy. Retry shortly.", headers={"Retry-After": "5"})
            await self.app(scope, bounded_receive, respond)
        except HTTPException as exc:
            if started:
                raise
            await JSONResponse({"detail": exc.detail}, exc.status_code, headers=exc.headers)(scope, receive, respond)
        except Exception:
            LOG.error("request_failed category=%s", category)
            if started:
                raise
            await JSONResponse({"detail": "Request failed. Please try again."}, 500)(scope, receive, respond)
        finally:
            if held:
                self.slots.release()


def validate_shape(rows, columns):
    if rows > MAX_ROWS or columns > MAX_COLS or rows * columns > MAX_CELLS:
        raise HTTPException(413, "Dataset exceeds row, column or cell limits.")


def inspect_file(path: Path):
    """Before invoking a dataset parser, reject mismatches and excessive expansion."""
    ext = path.suffix.lower()
    with path.open("rb") as stream:
        head = stream.read(8192)
    invalid = HTTPException(400, "File contents do not match a supported dataset.")
    if not head or (head.startswith(b"MZ") and len(head) > 3 and head[2] in (0x90, 0)):
        raise invalid
    if ext == ".xlsx":
        try:
            with ZipFile(path) as archive:
                entries = archive.infolist()
                names = {e.filename for e in entries}
                if not {"xl/workbook.xml", "[Content_Types].xml"} <= names or len(names) != len(entries):
                    raise invalid
                if len(entries) > 2000 or sum(e.file_size for e in entries) > 100 * MIB:
                    raise HTTPException(413, "Workbook exceeds expansion limits.")
                for e in entries:
                    if e.flag_bits & 1 or e.filename.lower().endswith("vbaproject.bin") or ".." in Path(e.filename).parts:
                        raise invalid
                    if e.file_size > 200 * max(1, e.compress_size):
                        raise HTTPException(413, "Workbook compression ratio exceeds limit.")
        except BadZipFile:
            raise invalid from None
    elif ext == ".parquet":
        if not head.startswith(b"PAR1"):
            raise invalid
        from pyarrow.parquet import ParquetFile
        with ParquetFile(path, thrift_string_size_limit=4*MIB, thrift_container_size_limit=100000) as table:
            meta = table.metadata
            validate_shape(meta.num_rows, meta.num_columns)
            if sum(meta.row_group(i).total_byte_size for i in range(meta.num_row_groups)) > 96*MIB:
                raise HTTPException(413, "Parquet data exceeds expansion limits.")
    elif ext in {".db", ".sqlite", ".sqlite3"}:
        if not head.startswith(b"SQLite format 3\x00"):
            raise invalid
    elif ext == ".xls":
        if not head.startswith(bytes.fromhex("D0CF11E0A1B11AE1")):
            raise invalid
    elif ext in {".json", ".jsonl", ".ndjson"} and path.stat().st_size > 8 * MIB:
        raise HTTPException(413, "JSON uploads are limited to 8 MiB.")
    elif head.startswith((b"PK\x03\x04", b"\x7fELF", b"PAR1", b"\x1f\x8b")) or (
        b"\0" in head and not head.startswith((b"\xff\xfe", b"\xfe\xff"))
    ):
        raise invalid
    elif ext in {".csv", ".tsv", ".txt"}:
        import csv
        from decisioniq.ingestion.universal_loader import detect_encoding, detect_delimiter
        encoding = detect_encoding(path)
        delimiter = "\t" if ext == ".tsv" else detect_delimiter(path, encoding)
        with path.open(encoding=encoding, newline="") as stream:
            width = 0
            for row_count, row in enumerate(csv.reader(stream, delimiter=delimiter), 1):
                width = max(width, len(row))
                validate_shape(max(0, row_count - 1), width)
