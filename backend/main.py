from __future__ import annotations

import csv
import json
import math
import sqlite3
from io import StringIO
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse


BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
UPLOAD_DIR = DATA_DIR / "uploads"
DB_PATH = DATA_DIR / "datacanvas.db"

DATA_DIR.mkdir(exist_ok=True)
UPLOAD_DIR.mkdir(exist_ok=True)

app = FastAPI(title="DataCanvas API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with get_connection() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS uploads (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                filename TEXT NOT NULL,
                saved_path TEXT NOT NULL,
                uploaded_at TEXT NOT NULL,
                row_count INTEGER NOT NULL,
                column_count INTEGER NOT NULL,
                summary_json TEXT NOT NULL
            )
            """
        )


init_db()


def safe_json_value(value: Any) -> Any:
    if isinstance(value, dict):
        return {str(key): safe_json_value(item) for key, item in value.items()}
    if isinstance(value, list):
        return [safe_json_value(item) for item in value]
    if isinstance(value, tuple):
        return [safe_json_value(item) for item in value]
    if isinstance(value, float) and (math.isnan(value) or math.isinf(value)):
        return None
    if pd.isna(value):
        return None
    if hasattr(value, "item"):
        return value.item()
    return value


def dataframe_preview(df: pd.DataFrame, limit: int = 100) -> list[dict[str, Any]]:
    preview = df.head(limit).copy()
    preview = preview.where(pd.notnull(preview), None)
    return safe_json_value(preview.to_dict(orient="records"))


def split_single_column_csv(df: pd.DataFrame) -> pd.DataFrame:
    """Fix CSV files where each row was accidentally stored as one comma string."""
    if len(df.columns) != 1:
        return df

    header_text = str(df.columns[0]).strip()

    first_values = df.iloc[:, 0].astype(str).head(5).tolist()
    looks_like_single_column_csv = "," in header_text or any("," in value for value in first_values)

    if not looks_like_single_column_csv:
        return df

    headers = next(csv.reader([header_text]))
    headers = [header.strip() or f"Column {index + 1}" for index, header in enumerate(headers)]

    rows: list[list[str]] = []

    for value in df.iloc[:, 0].astype(str).tolist():
        parsed_row = next(csv.reader([value]))

        if len(parsed_row) < len(headers):
            parsed_row = parsed_row + [""] * (len(headers) - len(parsed_row))

        if len(parsed_row) > len(headers):
            parsed_row = parsed_row[: len(headers)]

        rows.append([cell.strip() for cell in parsed_row])

    return pd.DataFrame(rows, columns=headers)


def read_csv_with_headers(path: Path) -> pd.DataFrame:
    text = path.read_text(encoding="utf-8-sig", errors="ignore")
    text = text.replace("\r\n", "\n").replace("\r", "\n")

    if "\\n" in text and "\n" not in text:
        text = text.replace("\\n", "\n")

    try:
        df = pd.read_csv(StringIO(text), sep=None, engine="python", skip_blank_lines=True)
    except Exception:
        df = pd.read_csv(StringIO(text), sep=",", skip_blank_lines=True)

    df = split_single_column_csv(df)

    df.columns = [
        str(column).strip() or f"Column {index + 1}"
        for index, column in enumerate(df.columns)
    ]

    print("DataCanvas parsed CSV columns:", df.columns.tolist(), flush=True)
    print("DataCanvas parsed CSV dataframe:", flush=True)
    print(df.to_string(index=False), flush=True)

    return df


def normalize_numeric_columns(df: pd.DataFrame) -> pd.DataFrame:
    next_df = df.copy()
    for column in next_df.columns:
        if pd.api.types.is_numeric_dtype(next_df[column]):
            continue

        cleaned = (
            next_df[column]
            .astype(str)
            .str.replace(r"[$,%]", "", regex=True)
            .str.replace(",", "", regex=False)
            .str.strip()
        )
        converted = pd.to_numeric(cleaned, errors="coerce")
        existing_values = next_df[column].notna().sum()
        converted_values = converted.notna().sum()
        if existing_values > 0 and converted_values / existing_values >= 0.8:
            next_df[column] = converted

    return next_df


def row_labels(df: pd.DataFrame) -> list[str]:
    non_numeric_columns = [
        column for column in df.columns if not pd.api.types.is_numeric_dtype(df[column])
    ]
    if non_numeric_columns:
        label_column = non_numeric_columns[0]
        return df[label_column].fillna("Missing").astype(str).head(30).tolist()
    return [str(index + 1) for index in range(min(len(df), 30))]


def points_from_column(df: pd.DataFrame, column: str) -> list[dict[str, Any]]:
    labels = row_labels(df)
    values = df[column].head(30).tolist()
    return [
        {"name": labels[index] if index < len(labels) else str(index + 1), "value": safe_json_value(value)}
        for index, value in enumerate(values)
        if safe_json_value(value) is not None
    ]


def build_summary(df: pd.DataFrame, filename: str) -> dict[str, Any]:
    df = normalize_numeric_columns(df)
    numeric_df = df.select_dtypes(include="number")
    numeric_columns = [str(column) for column in numeric_df.columns]
    missing_values = {
        str(column): int(count) for column, count in df.isna().sum().to_dict().items()
    }

    numeric_summaries: dict[str, dict[str, Any]] = {}
    for column in numeric_df.columns:
        series = numeric_df[column]
        numeric_summaries[str(column)] = {
            "count": int(series.count()),
            "mean": safe_json_value(series.mean()),
            "median": safe_json_value(series.median()),
            "min": safe_json_value(series.min()),
            "max": safe_json_value(series.max()),
            "std": safe_json_value(series.std()),
        }

    chart_data = {
        "bar": [],
        "pie": [],
        "line": [],
        "area": [],
    }

    if len(numeric_df.columns) > 0:
        first_numeric = numeric_df.columns[0]
        second_numeric = numeric_df.columns[1] if len(numeric_df.columns) > 1 else first_numeric
        third_numeric = numeric_df.columns[2] if len(numeric_df.columns) > 2 else first_numeric

        chart_data["bar"] = [
            {"name": str(column), "value": safe_json_value(numeric_df[column].sum())}
            for column in numeric_df.columns
        ]
        chart_data["line"] = [
            point for point in points_from_column(df, str(first_numeric))
        ]
        chart_data["area"] = [point for point in points_from_column(df, str(second_numeric))]
        pie_points = points_from_column(df, str(third_numeric))
        chart_data["pie"] = pie_points[:8]

    return {
        "filename": filename,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "row_count": int(len(df)),
        "column_count": int(len(df.columns)),
        "columns": [str(column) for column in df.columns],
        "headers": [str(column) for column in df.columns],
        "numeric_columns": numeric_columns,
        "missing_values": missing_values,
        "numeric_summaries": numeric_summaries,
        "statistics": numeric_summaries,
        "preview": dataframe_preview(df),
        "rows": dataframe_preview(df),
        "chart_data": chart_data,
    }


@app.get("/")
def health_check() -> dict[str, str]:
    return {"status": "ok", "app": "DataCanvas API"}


@app.post("/upload")
async def upload_csv(file: UploadFile = File(...)) -> JSONResponse:
    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Please upload a CSV file.")

    timestamp = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
    safe_name = Path(file.filename).name.replace(" ", "_")
    saved_path = UPLOAD_DIR / f"{timestamp}_{safe_name}"
    content = await file.read()
    saved_path.write_bytes(content)

    try:
        df = read_csv_with_headers(saved_path)
    except Exception as exc:
        saved_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail=f"Could not read CSV: {exc}") from exc

    summary = build_summary(df, file.filename)
    uploaded_at = datetime.now(timezone.utc).isoformat()

    with get_connection() as conn:
        cursor = conn.execute(
            """
            INSERT INTO uploads (
                filename, saved_path, uploaded_at, row_count, column_count, summary_json
            )
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                file.filename,
                str(saved_path),
                uploaded_at,
                summary["row_count"],
                summary["column_count"],
                json.dumps(summary),
            ),
        )
        upload_id = cursor.lastrowid

    return JSONResponse(
        safe_json_value({"id": upload_id, "uploaded_at": uploaded_at, "summary": summary})
    )


@app.get("/uploads")
def recent_uploads() -> dict[str, list[dict[str, Any]]]:
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT id, filename, uploaded_at, row_count, column_count
            FROM uploads
            ORDER BY id DESC
            LIMIT 10
            """
        ).fetchall()

    return {"uploads": [dict(row) for row in rows]}


@app.get("/summary/{upload_id}")
def get_summary(upload_id: int) -> dict[str, Any]:
    with get_connection() as conn:
        row = conn.execute(
            "SELECT summary_json FROM uploads WHERE id = ?", (upload_id,)
        ).fetchone()

    if row is None:
        raise HTTPException(status_code=404, detail="Upload not found.")

    return json.loads(row["summary_json"])


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
