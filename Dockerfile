# Multi-stage Dockerfile for DecisionIQ (Next.js static export + FastAPI backend)
FROM node:22-slim AS frontend-builder
WORKDIR /app/frontend-next
COPY frontend-next/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend-next/ ./
RUN npm run build

FROM python:3.12-slim AS runtime
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

COPY pyproject.toml ./
COPY src/ ./src/
COPY backend/ ./backend/
COPY configs/ ./configs/
COPY data/demo/retail_supermarket.parquet ./data/demo/retail_supermarket.parquet
COPY data/external/ ./data/external/
COPY data/synthetic/ ./data/synthetic/
RUN pip install --no-cache-dir -e . \
    fastapi uvicorn python-multipart sqlalchemy scikit-learn xgboost \
    chardet matplotlib httpx statsmodels scipy duckdb pyarrow openpyxl pandera pyyaml psutil

COPY --from=frontend-builder /app/frontend-next/out ./frontend-next/out

RUN useradd --system --create-home decisioniq && mkdir -p data/raw data/processed data/warehouse logs reports \
    && chown decisioniq data/raw data/processed data/warehouse logs reports
USER decisioniq
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health')" || exit 1

CMD ["uvicorn", "decisioniq.api.main:app", "--no-access-log", "--host", "0.0.0.0", "--port", "8000"]
