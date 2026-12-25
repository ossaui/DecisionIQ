"""Background job manager with real stage progress tracking and cancellation support."""

from __future__ import annotations

import logging
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from typing import Any, Callable


class QueueFull(Exception):
    pass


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
        self._capacity = threading.BoundedSemaphore(max_workers + 4)
        self._completed = []
        self._executor = ThreadPoolExecutor(max_workers=max_workers, thread_name_prefix="decisioniq-job")
        self._jobs: dict[str, JobState] = {}
        self._owners: dict[str, str | None] = {}
        self._datasets: dict[str, str | None] = {}
        self._removed: set[str] = set()
        self._cancel_events: dict[str, threading.Event] = {}
        self._lock = threading.Lock()

    def submit(
        self,
        job_type: str,
        fn: Callable[[Callable[[str, float, str], None], threading.Event], Any],
        *, owner_id: str | None = None, dataset_id: str | None = None,
    ) -> dict[str, Any]:
        if not self._capacity.acquire(blocking=False):
            raise QueueFull()
        job_id = f"job_{uuid.uuid4().hex}"
        cancel_event = threading.Event()
        state = JobState(job_id=job_id, job_type=job_type)
        with self._lock:
            self._owners[job_id] = owner_id
            self._datasets[job_id] = dataset_id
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
            except Exception:
                logging.getLogger("decisioniq.security").error("analysis_job_failed")
                with self._lock:
                    st = self._jobs[job_id]
                    st.status = "cancelled" if cancel_event.is_set() else "failed"
                    st.error = "Analysis failed. Check the dataset and try again."
                    st.message = st.error
                    st.updated_at = datetime.now(timezone.utc).isoformat()

        def finished(_future):
            with self._lock:
                self._completed.append(job_id)
                while len(self._completed) > 64:
                    old = self._completed.pop(0)
                    for mapping in (self._jobs, self._cancel_events, self._owners, self._datasets):
                        mapping.pop(old, None)
                    self._removed.discard(old)
            self._capacity.release()

        try:
            self._executor.submit(runner).add_done_callback(finished)
        except Exception:
            self._capacity.release()
            raise
        return state.to_dict()

    def get(self, job_id: str, owner_id: str | None = None) -> dict[str, Any] | None:
        with self._lock:
            st = self._jobs.get(job_id)
            return st.to_dict() if st and job_id not in self._removed and self._owners[job_id] in (None, owner_id) else None

    def list_jobs(self, owner_id: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            return [j.to_dict() for j in sorted(self._jobs.values(), key=lambda x: x.created_at, reverse=True) if j.job_id not in self._removed and self._owners[j.job_id] in (None, owner_id)]

    def cancel(self, job_id: str, owner_id: str | None = None) -> bool:
        with self._lock:
            ev = self._cancel_events.get(job_id)
            if not ev or not owner_id or self._owners[job_id] != owner_id or job_id in self._removed:
                return False
            ev.set()
            st = self._jobs[job_id]
            if st.status in {"pending", "running"}:
                st.status = "cancelled"
                st.message = "Cancellation requested"
                st.updated_at = datetime.now(timezone.utc).isoformat()
            return True


    def remove_dataset(self, dataset_id: str) -> None:
        with self._lock:
            for job_id, associated in self._datasets.items():
                if associated == dataset_id:
                    self._removed.add(job_id)
                    self._cancel_events[job_id].set()
                    self._jobs[job_id].result = None
