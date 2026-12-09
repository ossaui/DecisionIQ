"""Background job manager with real stage progress tracking and cancellation support."""

from __future__ import annotations

import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from typing import Any, Callable


@dataclass
class JobState:
    job_id: str
    job_type: str
    status: str = "pending"
    stage: str = "queued"
    progress: float = 0.0
    message: str = "Queued"
    result: Any = None
    error: str | None = None
    created_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


class JobManager:
    """Thread-pool background job runner for long-running analytical pipelines."""

    def __init__(self, max_workers: int = 3):
        self._executor = ThreadPoolExecutor(max_workers=max_workers, thread_name_prefix="decisioniq-job")
        self._jobs: dict[str, JobState] = {}
        self._cancel_events: dict[str, threading.Event] = {}
        self._lock = threading.Lock()

    def submit(
        self,
        job_type: str,
        fn: Callable[[Callable[[str, float, str], None], threading.Event], Any],
    ) -> dict[str, Any]:
        job_id = f"job_{uuid.uuid4().hex[:10]}"
        cancel_event = threading.Event()
        state = JobState(job_id=job_id, job_type=job_type)
        with self._lock:
            self._jobs[job_id] = state
            self._cancel_events[job_id] = cancel_event

        def progress_cb(stage: str, progress: float, message: str) -> None:
            with self._lock:
                st = self._jobs[job_id]
                st.stage = stage
                st.progress = round(max(0.0, min(1.0, progress)), 3)
                st.message = message
                st.updated_at = datetime.now(timezone.utc).isoformat()

        def runner() -> None:
            with self._lock:
                self._jobs[job_id].status = "running"
                self._jobs[job_id].updated_at = datetime.now(timezone.utc).isoformat()
            try:
                res = fn(progress_cb, cancel_event)
                with self._lock:
                    st = self._jobs[job_id]
                    if cancel_event.is_set():
                        st.status = "cancelled"
                        st.stage = "cancelled"
                        st.message = "Cancelled"
                    else:
                        st.status = "completed"
                        st.stage = "completed"
                        st.progress = 1.0
                        st.message = "Completed"
                        st.result = res
                    st.updated_at = datetime.now(timezone.utc).isoformat()
            except Exception as exc:
                with self._lock:
                    st = self._jobs[job_id]
                    st.status = "cancelled" if cancel_event.is_set() else "failed"
                    st.error = str(exc)
                    st.message = f"Failed: {exc}"
                    st.updated_at = datetime.now(timezone.utc).isoformat()

        self._executor.submit(runner)
        return state.to_dict()

    def get(self, job_id: str) -> dict[str, Any] | None:
        with self._lock:
            st = self._jobs.get(job_id)
            return st.to_dict() if st else None

    def list_jobs(self) -> list[dict[str, Any]]:
        with self._lock:
            return [j.to_dict() for j in sorted(self._jobs.values(), key=lambda x: x.created_at, reverse=True)]

    def cancel(self, job_id: str) -> bool:
        with self._lock:
            ev = self._cancel_events.get(job_id)
            if not ev:
                return False
            ev.set()
            st = self._jobs[job_id]
            if st.status in {"pending", "running"}:
                st.status = "cancelled"
                st.message = "Cancellation requested"
                st.updated_at = datetime.now(timezone.utc).isoformat()
            return True
