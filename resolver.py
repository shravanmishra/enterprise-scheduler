"""
Table-driven payload variable resolver.

Variables are stored in `template_variables` and evaluated in row-insertion order
so later variables can reference earlier ones (e.g. t_plus_1 can use run_date).

Source types:
  LITERAL — a plain string, may contain {other_var} references already in context
  SQL     — SELECT query; first column of first row becomes the value;
            {var} tokens in the query are expanded before execution
  PYTHON  — a single expression evaluated in a restricted namespace;
            all currently-resolved variables are available by name
"""

import sqlite3
from datetime import date, datetime, timedelta

from config import DB_FILE


def resolve_payload(payload: dict, run_date_str: str) -> dict:
    ctx = _build_context(run_date_str)
    return _substitute(payload, ctx)


def get_all_variables(run_date_str: str) -> list[dict]:
    """Return variable registry with resolved values for a given run_date."""
    conn = sqlite3.connect(DB_FILE)
    conn.row_factory = sqlite3.Row
    rows = []
    try:
        rows = conn.execute(
            "SELECT name, source_type, source, description FROM template_variables ORDER BY rowid;"
        ).fetchall()
    except Exception:
        pass
    finally:
        conn.close()

    ctx = {"run_date": run_date_str}
    result = [{"name": "run_date", "source_type": "BUILTIN", "source": "", "description": "Batch run date (from workflow trigger)", "resolved": run_date_str}]

    for row in rows:
        name, source_type, source, description = row["name"], row["source_type"], row["source"], row["description"]
        resolved, error = _evaluate(name, source_type, source, ctx)
        ctx[name] = resolved if error is None else f"#ERR"
        result.append({
            "name": name,
            "source_type": source_type,
            "source": source,
            "description": description or "",
            "resolved": resolved if error is None else f"#ERR: {error}",
        })

    return result


# ── internal ──────────────────────────────────────────────────────────────────

def _build_context(run_date_str: str) -> dict:
    conn = sqlite3.connect(DB_FILE)
    conn.row_factory = sqlite3.Row
    try:
        rows = conn.execute(
            "SELECT name, source_type, source FROM template_variables ORDER BY rowid;"
        ).fetchall()
    except Exception:
        rows = []
    finally:
        conn.close()

    ctx = {"run_date": run_date_str}
    for row in rows:
        value, err = _evaluate(row["name"], row["source_type"], row["source"], ctx)
        ctx[row["name"]] = value if err is None else f"#ERR:{err}"

    return ctx


def _evaluate(name: str, source_type: str, source: str, ctx: dict):
    try:
        if source_type == "LITERAL":
            return source.format_map(ctx), None

        if source_type == "SQL":
            query = source.format_map(ctx)
            return _eval_sql(query), None

        if source_type == "PYTHON":
            return str(_eval_python(source, ctx)), None

        return source, None
    except Exception as e:
        return None, str(e)


def _eval_sql(query: str):
    conn = sqlite3.connect(DB_FILE)
    try:
        row = conn.execute(query).fetchone()
        return str(row[0]) if row and row[0] is not None else ""
    finally:
        conn.close()


_SAFE_GLOBALS = {
    # No __builtins__ restriction — expressions are admin-authored (DB-stored),
    # not arbitrary user input. Restricting __builtins__: {} breaks datetime C internals.
    "datetime": datetime,
    "timedelta": timedelta,
    "date": date,
    "int": int,
    "str": str,
    "abs": abs,
    "max": max,
    "min": min,
    "len": len,
}


def _eval_python(expr: str, ctx: dict):
    return eval(expr, _SAFE_GLOBALS, ctx)  # noqa: S307


def _substitute(obj, ctx: dict):
    if isinstance(obj, str):
        try:
            return obj.format_map(ctx)
        except (KeyError, ValueError):
            return obj
    if isinstance(obj, dict):
        return {k: _substitute(v, ctx) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_substitute(v, ctx) for v in obj]
    return obj
