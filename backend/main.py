"""Convenience entrypoint allowing `uvicorn backend.main:app`."""

from decisioniq.api.main import app, create_app

__all__ = ["app", "create_app"]
