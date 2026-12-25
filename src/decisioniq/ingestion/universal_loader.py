"""Extended universal data ingestion supporting CSV, multi-sheet Excel, JSON, Parquet, SQLite, and SQL connections."""

from __future__ import annotations

import csv
import hashlib
import json
import sqlite3
import threading
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

import pandas as pd

from decisioniq.ingestion.exceptions import (
    DataReadError,
    EmptyDatasetError,
    FileSizeLimitError,
    UnsupportedFormatError,
)
from decisioniq.ingestion.loader import DataLoader
from decisioniq.ingestion.metadata import DatasetMetadata, calculate_file_hash
from decisioniq.utils.config import PROJECT_ROOT, load_config
from decisioniq.utils.logger import get_logger

try:
    import chardet
except ImportError:  # pragma: no cover
    chardet = None

try:
    import polars as pl
except ImportError:  # pragma: no cover
    pl = None


logger = get_logger("decisioniq.ingestion.universal")

ProgressCallback = Callable[[str, float, str], None]

DEFAULT_MISSING_TOKENS = [
    "",
    "NA",
    "N/A",
    "null",
    "NULL",
    "None",
    "NaN",
    "nan",
    "-",
    "?",
]


class IngestionCancelledError(RuntimeError):
    """Raised when an ingestion operation is cancelled by a cancellation token."""


@dataclass(frozen=True)
class ExtendedDatasetMetadata:
    """Rich metadata produced by UniversalDataLoader including fingerprint & inference diagnostics."""

    file_name: str
    file_format: str
    file_size_bytes: int
    file_hash: str | None
    schema_fingerprint: str
    dataset_fingerprint: str
    ingested_at: str
    row_count: int
    column_count: int
    column_names: list[str]
    inferred_dtypes: dict[str, str]
    memory_usage_bytes: int
    archived_path: str | None
    encoding: str | None = None
    delimiter: str | None = None
    sheet_name: str | int | None = None
    available_sheets: list[str] | None = None
    header_row: int | None = 0
    source_table: str | None = None
    chunked: bool = False
    warnings: list[str] | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def compute_schema_fingerprint(df: pd.DataFrame) -> str:
    """Compute a deterministic SHA-256 fingerprint of column names and physical dtypes."""
    parts = [f"{col}:{df[col].dtype}" for col in df.columns]
    payload = "|".join(parts).encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def compute_dataset_fingerprint(
    file_hash: str | None,
    schema_fingerprint: str,
    row_count: int,
    column_count: int,
) -> str:
    """Combine content hash, schema fingerprint, and dimensions into a dataset fingerprint."""
    payload = f"{file_hash or 'virtual'}:{schema_fingerprint}:{row_count}x{column_count}"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def detect_encoding(path: Path, sample_bytes: int = 131_072) -> str:
    """Detect text file encoding using BOM inspection, chardet, and UTF-8 validation."""
    with path.open("rb") as source:
        raw = source.read(sample_bytes)
    if not raw:
        return "utf-8"

    if raw.startswith(b"\xef\xbb\xbf"):
        return "utf-8-sig"
    if raw.startswith((b"\xff\xfe", b"\xfe\xff")):
        return "utf-16"

    try:
        raw.decode("utf-8")
        return "utf-8"
    except UnicodeDecodeError:
        pass

    if chardet is not None:
        guess = chardet.detect(raw)
        enc = guess.get("encoding")
        conf = float(guess.get("confidence") or 0.0)
        if enc and conf >= 0.55:
            return enc

    return "latin-1"


def detect_delimiter(path: Path, encoding: str = "utf-8", sample_lines: int = 25) -> str:
    """Detect CSV delimiter reliably across comma, semicolon, tab, and pipe."""
    candidates = [",", ";", "\t", "|"]
    lines: list[str] = []
    with path.open("r", encoding=encoding, errors="replace") as f:
        for _ in range(sample_lines):
            line = f.readline(8192)
            if not line:
                break
            if line.strip():
                lines.append(line)

    if not lines:
        return ","

    sample_text = "".join(lines)
    try:
        dialect = csv.Sniffer().sniff(sample_text, delimiters="".join(candidates))
        if dialect.delimiter in candidates:
            return dialect.delimiter
    except csv.Error:
        pass

    best_delim = ","
    best_score = -1.0
    for delim in candidates:
        counts = [line.count(delim) for line in lines]
        if max(counts) == 0:
            continue
        consistent = sum(1 for c in counts if c == counts[0]) / len(counts)
        score = consistent * (1.0 + min(counts[0], 20) * 0.05)
        if score > best_score:
            best_score = score
            best_delim = delim

    return best_delim


def detect_header_row(
    path: Path,
    encoding: str = "utf-8",
    delimiter: str = ",",
    max_scan_rows: int = 10,
) -> int:
    """Detect the header row index by finding the first non-empty row with predominantly string labels."""
    rows: list[list[str]] = []
    with path.open("r", encoding=encoding, errors="replace", newline="") as f:
        reader = csv.reader(f, delimiter=delimiter)
        for idx, row in enumerate(reader):
            if idx >= max_scan_rows:
                break
            rows.append(row)

    if not rows:
        return 0

    best_idx = 0
    best_score = -1.0
    max_cols = max((len(r) for r in rows), default=1)
    for idx, row in enumerate(rows):
        non_empty = [cell.strip() for cell in row if cell.strip()]
        if not non_empty:
            continue
        text_like = 0
        for cell in non_empty:
            try:
                float(cell.replace(",", ""))
            except ValueError:
                text_like += 1
        uniqueness = len(set(non_empty)) / len(non_empty)
        width_ratio = len(row) / max(1, max_cols)
        score = (text_like / len(non_empty)) * 2.0 + uniqueness + width_ratio
        if score > best_score and len(non_empty) >= max(1, int(max_cols * 0.5)):
            best_score = score
            best_idx = idx
            if idx == 0 and text_like == len(non_empty) and len(non_empty) == max_cols:
                break

    return best_idx


class UniversalDataLoader(DataLoader):
    """Universal ingestion engine supporting CSV, Excel (multi-sheet), JSON, Parquet, SQLite, and SQL."""

    UNIVERSAL_FORMATS = {".csv", ".tsv", ".txt", ".xlsx", ".xls", ".parquet", ".json", ".jsonl", ".ndjson", ".db", ".sqlite", ".sqlite3"}

    def __init__(self, config: dict[str, Any] | None = None):
        super().__init__(config=config)
        self.supported_formats = self.supported_formats | self.UNIVERSAL_FORMATS

    @staticmethod
    def _check_cancel(cancel_event: threading.Event | None) -> None:
        if cancel_event is not None and cancel_event.is_set():
            raise IngestionCancelledError("Ingestion cancelled by user.")

    @staticmethod
    def _emit(
        callback: ProgressCallback | None,
        stage: str,
        progress: float,
        message: str,
    ) -> None:
        if callback is not None:
            callback(stage, progress, message)

    def list_excel_sheets(self, file_path: str | Path) -> list[str]:
        """Return sheet names for an Excel workbook without loading all sheets."""
        import openpyxl

        path = Path(file_path).resolve()
        if not path.is_file():
            raise FileNotFoundError(f"File not found: {path}")
        try:
            wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
            sheets = list(wb.sheetnames)
            wb.close()
            return sheets
        except Exception as exc:
            raise DataReadError(f"Unable to inspect Excel workbook sheets: {exc}") from exc

    def list_sqlite_tables(self, file_path: str | Path) -> list[str]:
        """Return user table names inside a SQLite database file."""
        path = Path(file_path).resolve()
        if not path.is_file():
            raise FileNotFoundError(f"SQLite file not found: {path}")
        try:
            with sqlite3.connect(path.as_uri() + "?mode=ro&immutable=1", uri=True) as conn:
                conn.execute("PRAGMA trusted_schema=OFF")
                conn.execute("PRAGMA query_only=ON")
                rows = conn.execute(
                    "SELECT name FROM sqlite_master WHERE type='table' AND rootpage > 0 AND name NOT LIKE 'sqlite_%' ORDER BY name LIMIT 512"
                ).fetchall()
            return [r[0] for r in rows]
        except Exception as exc:
            raise DataReadError(f"Unable to inspect SQLite database: {exc}") from exc

    def _read_csv_adaptive(
        self,
        path: Path,
        encoding: str | None = None,
        delimiter: str | None = None,
        header_row: int | None = None,
        na_values: list[str] | None = None,
        chunksize: int | None = None,
        max_rows: int | None = None,
        cancel_event: threading.Event | None = None,
        progress_callback: ProgressCallback | None = None,
    ) -> tuple[pd.DataFrame, dict[str, Any]]:
        self._check_cancel(cancel_event)
        detected_encoding = encoding or detect_encoding(path)
        if delimiter:
            detected_delimiter = delimiter
        elif path.suffix.lower() == ".tsv":
            detected_delimiter = "\t"
        else:
            detected_delimiter = detect_delimiter(path, detected_encoding)

        detected_header = (
            header_row
            if header_row is not None
            else detect_header_row(path, detected_encoding, detected_delimiter)
        )
        missing_tokens = na_values if na_values is not None else self.settings.get("na_values")

        read_kwargs: dict[str, Any] = {
            "encoding": detected_encoding,
            "sep": detected_delimiter,
            "header": detected_header,
            "low_memory": False,
        }
        if missing_tokens is not None:
            read_kwargs["na_values"] = missing_tokens
            read_kwargs["keep_default_na"] = True
        if max_rows is not None:
            read_kwargs["nrows"] = max_rows

        file_mb = path.stat().st_size / (1024 * 1024)
        effective_chunksize = chunksize or (100_000 if file_mb > 25 else None)
        used_chunking = False

        if effective_chunksize is not None and max_rows is None:
            used_chunking = True
            chunks: list[pd.DataFrame] = []
            reader = pd.read_csv(path, chunksize=effective_chunksize, **read_kwargs)
            for idx, chunk in enumerate(reader):
                self._check_cancel(cancel_event)
                chunks.append(chunk)
                self._emit(
                    progress_callback,
                    "reading_dataset",
                    min(0.85, 0.2 + 0.1 * (idx + 1)),
                    f"Read chunk {idx + 1} ({sum(len(c) for c in chunks):,} rows)",
                )
            df = pd.concat(chunks, ignore_index=True) if chunks else pd.DataFrame()
        else:
            # Use Polars for fast single-pass large CSVs when no custom header skip > 0 & polars available
            if pl is not None and file_mb > 10 and detected_header == 0 and missing_tokens is None and max_rows is None:
                try:
                    pl_df = pl.read_csv(
                        path,
                        separator=detected_delimiter,
                        encoding="utf8" if detected_encoding.startswith("utf-8") else "utf8-lossy",
                        ignore_errors=False,
                        infer_schema_length=10_000,
                    )
                    df = pl_df.to_pandas()
                except Exception:
                    df = pd.read_csv(path, **read_kwargs)
            else:
                df = pd.read_csv(path, **read_kwargs)

        return df, {
            "encoding": detected_encoding,
            "delimiter": detected_delimiter,
            "header_row": detected_header,
            "chunked": used_chunking,
        }

    def load_universal(
        self,
        file_path: str | Path,
        *,
        sheet_name: str | int | None = None,
        encoding: str | None = None,
        delimiter: str | None = None,
        header_row: int | None = None,
        na_values: list[str] | None = None,
        table_name: str | None = None,
        chunksize: int | None = None,
        max_rows: int | None = None,
        preserve_raw: bool | None = None,
        progress_callback: ProgressCallback | None = None,
        cancel_event: threading.Event | None = None,
    ) -> tuple[pd.DataFrame, ExtendedDatasetMetadata]:
        """Load any supported format while preserving raw files untouched and emitting progress."""
        self._check_cancel(cancel_event)
        path = Path(file_path).resolve()
        self._emit(progress_callback, "validating_file", 0.05, f"Validating {path.name}")
        self.validate_file(path)

        ext = path.suffix.lower()
        file_hash = calculate_file_hash(path) if self.settings.get("calculate_file_hash", True) else None
        self._check_cancel(cancel_event)

        should_preserve = (
            self.settings.get("preserve_raw_data", True)
            if preserve_raw is None
            else preserve_raw
        )
        archived_path: Path | None = None
        if should_preserve:
            self._emit(progress_callback, "archiving_raw", 0.12, "Preserving raw dataset snapshot")
            archived_path = self.archive_file(path, file_hash)

        read_path = archived_path or path
        self._emit(progress_callback, "reading_dataset", 0.2, f"Reading {ext} dataset")

        warnings: list[str] = []
        extra: dict[str, Any] = {
            "encoding": encoding,
            "delimiter": delimiter,
            "sheet_name": sheet_name,
            "available_sheets": None,
            "header_row": header_row if header_row is not None else 0,
            "source_table": table_name,
            "chunked": False,
        }

        try:
            if ext in {".csv", ".tsv", ".txt"}:
                df, csv_meta = self._read_csv_adaptive(
                    read_path,
                    encoding=encoding,
                    delimiter=delimiter,
                    header_row=header_row,
                    na_values=na_values,
                    chunksize=chunksize,
                    max_rows=max_rows,
                    cancel_event=cancel_event,
                    progress_callback=progress_callback,
                )
                extra.update(csv_meta)

            elif ext in {".xlsx", ".xls"}:
                sheets = self.list_excel_sheets(read_path) if ext == ".xlsx" else []
                extra["available_sheets"] = sheets
                target_sheet = sheet_name if sheet_name is not None else self.settings.get("excel_sheet", 0)
                extra["sheet_name"] = target_sheet
                if len(sheets) > 1 and sheet_name is None:
                    warnings.append(
                        f"Workbook contains {len(sheets)} sheets ({', '.join(sheets)}); loaded sheet '{sheets[0]}'."
                    )
                engine = "openpyxl" if ext == ".xlsx" else None
                df = pd.read_excel(
                    read_path,
                    sheet_name=target_sheet,
                    header=header_row if header_row is not None else 0,
                    na_values=na_values,
                    nrows=max_rows,
                    engine=engine,
                )

            elif ext == ".parquet":
                df = pd.read_parquet(read_path)
                if max_rows is not None:
                    df = df.head(max_rows)

            elif ext in {".json", ".jsonl", ".ndjson"}:
                if ext in {".jsonl", ".ndjson"}:
                    df = pd.read_json(read_path, lines=True)
                else:
                    raw_text = read_path.read_text(encoding=encoding or detect_encoding(read_path))
                    parsed = json.loads(raw_text)
                    if isinstance(parsed, list):
                        df = pd.json_normalize(parsed)
                    elif isinstance(parsed, dict):
                        # Support {"records": [...]} or column-oriented dict
                        if all(isinstance(v, list) for v in parsed.values()):
                            df = pd.DataFrame(parsed)
                        else:
                            list_keys = [k for k, v in parsed.items() if isinstance(v, list)]
                            if list_keys:
                                df = pd.json_normalize(parsed[list_keys[0]])
                                warnings.append(f"Extracted array key '{list_keys[0]}' from JSON object.")
                            else:
                                df = pd.json_normalize([parsed])
                    else:
                        raise DataReadError("Unsupported JSON top-level structure; expected array or object.")
                if max_rows is not None:
                    df = df.head(max_rows)

            elif ext in {".db", ".sqlite", ".sqlite3"}:
                tables = self.list_sqlite_tables(read_path)
                if not tables:
                    raise EmptyDatasetError("SQLite database contains no user tables.")
                chosen_table = table_name or tables[0]
                if chosen_table not in tables:
                    raise DataReadError(f"Table '{chosen_table}' not found in SQLite database.")
                extra["source_table"] = chosen_table
                extra["available_sheets"] = tables
                quoted = '"' + chosen_table.replace('"', '""') + '"'
                limit_clause = f" LIMIT {int(max_rows)}" if max_rows is not None else ""
                with sqlite3.connect(Path(read_path).resolve().as_uri() + "?mode=ro&immutable=1", uri=True) as conn:
                    conn.execute("PRAGMA trusted_schema=OFF")
                    conn.execute("PRAGMA query_only=ON")
                    conn.setlimit(sqlite3.SQLITE_LIMIT_LENGTH, 4 * 1024 * 1024)
                    conn.setlimit(sqlite3.SQLITE_LIMIT_COLUMN, 512)
                    df = pd.read_sql_query(f"SELECT * FROM {quoted}{limit_clause}", conn)
            else:
                raise UnsupportedFormatError(f"Unsupported format: {ext}")

        except (EmptyDatasetError, UnsupportedFormatError, FileSizeLimitError, IngestionCancelledError):
            raise
        except pd.errors.EmptyDataError as exc:
            raise EmptyDatasetError("No readable data found in file.") from exc
        except Exception as exc:
            raise DataReadError(f"Unable to read {ext} file: {exc}") from exc

        self._check_cancel(cancel_event)

        if df.empty:
            raise EmptyDatasetError("Dataset contains no records.")

        # Ensure string column names for clean downstream JSON/API serialization
        df = df.copy()
        df.columns = [str(c) for c in df.columns]

        self._emit(progress_callback, "inferring_schema", 0.9, "Generating fingerprints and metadata")
        schema_fp = compute_schema_fingerprint(df)
        dataset_fp = compute_dataset_fingerprint(file_hash, schema_fp, len(df), len(df.columns))

        metadata = ExtendedDatasetMetadata(
            file_name=path.name,
            file_format=ext.lstrip("."),
            file_size_bytes=path.stat().st_size,
            file_hash=file_hash,
            schema_fingerprint=schema_fp,
            dataset_fingerprint=dataset_fp,
            ingested_at=datetime.now(timezone.utc).isoformat(),
            row_count=len(df),
            column_count=len(df.columns),
            column_names=list(df.columns),
            inferred_dtypes={col: str(df[col].dtype) for col in df.columns},
            memory_usage_bytes=int(df.memory_usage(deep=True).sum()),
            archived_path=str(archived_path) if archived_path else None,
            encoding=extra["encoding"],
            delimiter=extra["delimiter"],
            sheet_name=extra["sheet_name"],
            available_sheets=extra["available_sheets"],
            header_row=extra["header_row"],
            source_table=extra["source_table"],
            chunked=extra["chunked"],
            warnings=warnings,
        )
        self._emit(progress_callback, "completed", 1.0, f"Loaded {len(df):,} rows × {len(df.columns)} columns")
        return df, metadata

    def load_sql_connection(
        self,
        connection_url: str,
        table_or_query: str,
        *,
        is_query: bool = False,
        max_rows: int = 250_000,
    ) -> tuple[pd.DataFrame, ExtendedDatasetMetadata]:
        """Load a table or safe SELECT query from a configured SQLAlchemy database connection."""
        from sqlalchemy import create_engine, inspect, text

        if is_query:
            normalized = table_or_query.strip().lower()
            if not (normalized.startswith("select ") or normalized.startswith("with ")):
                raise ValueError("Only read-only SELECT or WITH queries are permitted.")
            for forbidden in ("insert ", "update ", "delete ", "drop ", "alter ", "create ", "attach ", "pragma "):
                if forbidden in normalized:
                    raise ValueError(f"Forbidden SQL keyword detected: {forbidden.strip()}")

        engine = create_engine(connection_url)
        try:
            with engine.connect() as conn:
                if is_query:
                    df = pd.read_sql_query(text(table_or_query), conn)
                else:
                    inspector = inspect(engine)
                    tables = inspector.get_table_names()
                    if table_or_query not in tables:
                        raise DataReadError(f"Table '{table_or_query}' not found.")
                    df = pd.read_sql_table(table_or_query, conn)
        finally:
            engine.dispose()

        if len(df) > max_rows:
            df = df.head(max_rows)
        if df.empty:
            raise EmptyDatasetError("SQL source returned 0 records.")

        df.columns = [str(c) for c in df.columns]
        schema_fp = compute_schema_fingerprint(df)
        content_hash = hashlib.sha256(f"sql:{table_or_query}:{len(df)}".encode("utf-8")).hexdigest()
        dataset_fp = compute_dataset_fingerprint(content_hash, schema_fp, len(df), len(df.columns))

        meta = ExtendedDatasetMetadata(
            file_name=f"sql:{table_or_query if not is_query else 'query'}",
            file_format="sql",
            file_size_bytes=int(df.memory_usage(deep=True).sum()),
            file_hash=content_hash,
            schema_fingerprint=schema_fp,
            dataset_fingerprint=dataset_fp,
            ingested_at=datetime.now(timezone.utc).isoformat(),
            row_count=len(df),
            column_count=len(df.columns),
            column_names=list(df.columns),
            inferred_dtypes={col: str(df[col].dtype) for col in df.columns},
            memory_usage_bytes=int(df.memory_usage(deep=True).sum()),
            archived_path=None,
            source_table=table_or_query if not is_query else None,
            warnings=[],
        )
        return df, meta
