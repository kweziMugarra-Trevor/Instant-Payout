"""Shared validation, constants, and small reusable backend mixins."""
from __future__ import annotations

import json
import os
import re
import sqlite3
import unicodedata
from contextlib import contextmanager
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
DB_PATH = ROOT / "instantpayout.sqlite3"
HOST = "127.0.0.1"
PORT = int(os.environ.get("INSTANTPAYOUT_PORT", "8765"))
MAX_BODY_BYTES = 8192
MAX_REQUESTS = 100
MAX_NAME_LENGTH = 80
MAX_REFERENCE_LENGTH = 32
MAX_AMOUNT = 1_000_000_000
ALLOWED_CHANNELS = frozenset({
    "MTN Mobile Money (sample)",
    "Airtel Money (sample)",
    "Bank transfer (sample)",
})
SCENARIO_STEPS = {
    "success": (
        ("Sample request recorded", "Only this page recorded the fictional request."),
        ("Demo review complete", "Illustrative step only; no eligibility or institutional check took place."),
        ("Demo transfer started", "Display state only; no payment request was sent."),
        ("Sample confirmation displayed", "Fictional success branch; no funds were sent or received."),
    ),
    "rejected": (
        ("Sample request recorded", "Only this page recorded the fictional request."),
        ("Demo review started", "Illustrative step only; nobody reviewed this request."),
        ("Sample request rejected", "Fictional rejection branch; no real application was assessed."),
    ),
    "delay": (
        ("Sample request recorded", "Only this page recorded the fictional request."),
        ("Demo review complete", "Illustrative step only; no eligibility or institutional check took place."),
        ("Simulated processing delay", "A sample delay is shown; no transfer is processing."),
        ("Demo paused — no confirmation", "This sample path stops without a result; no provider was contacted."),
    ),
    "failed": (
        ("Sample request recorded", "Only this page recorded the fictional request."),
        ("Demo review complete", "Illustrative step only; no eligibility or institutional check took place."),
        ("Demo transfer started", "Display state only; no payment request was sent."),
        ("Demo transfer failed", "Fictional failure branch; no real payment was attempted."),
    ),
}
# Static paths are an explicit allow-list: neither paths from the URL nor the
# SQLite database can be opened by the HTTP file handler.
STATIC_FILES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/index.html": ("index.html", "text/html; charset=utf-8"),
    "/style.css": ("style.css", "text/css; charset=utf-8"),
    "/script-core.js": ("script-core.js", "text/javascript; charset=utf-8"),
    "/script-storage.js": ("script-storage.js", "text/javascript; charset=utf-8"),
    "/script-mode.js": ("script-mode.js", "text/javascript; charset=utf-8"),
    "/script-view.js": ("script-view.js", "text/javascript; charset=utf-8"),
    "/script-api.js": ("script-api.js", "text/javascript; charset=utf-8"),
    "/script.js": ("script.js", "text/javascript; charset=utf-8"),
}

class InputError(ValueError):
    """A safe, client-correctable request error."""

class ConflictError(ValueError):
    """A unique reference or capacity conflict."""

def _is_plain_int(value: object) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)

def _validate_name(value: object) -> str:
    if not isinstance(value, str):
        raise InputError("Name must be a fictional name of at most 80 characters.")
    value = value.strip()
    if not value or len(value) > MAX_NAME_LENGTH:
        raise InputError("Name must be a fictional name of 1 to 80 characters.")
    # Only letters, combining marks, spaces, and ordinary name punctuation;
    # this excludes email addresses, phone numbers, IDs and control characters.
    for char in value:
        category = unicodedata.category(char)
        if not (category.startswith("L") or category.startswith("M") or char in " .'-’"):
            raise InputError("Use a fictional name only; do not enter contact or account details.")
    if not any(unicodedata.category(char).startswith("L") for char in value):
        raise InputError("Enter a fictional name.")
    return value

def _validate_reference(value: object) -> str:
    if not isinstance(value, str):
        raise InputError("Reference must contain 1 to 32 sample letters, digits, dots, underscores, or hyphens.")
    value = value.strip()
    if len(value) > MAX_REFERENCE_LENGTH or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,31}", value):
        raise InputError("Reference must contain 1 to 32 sample letters, digits, dots, underscores, or hyphens.")
    if sum(char.isdigit() for char in value) >= 7:
        raise InputError("Use a fictional reference only; do not enter a phone, account, or personal identifier.")
    return value

def _validate_request(payload: object) -> dict:
    fields = {"id", "name", "reference", "amount", "channel", "scenario", "step"}
    required_fields = fields - {"id"}
    if not isinstance(payload, dict) or set(payload) not in (required_fields, fields):
        raise InputError("Send only the sample request fields; personal or account data is not accepted.")
    # A frontend row ID is optional, accepted only for compatibility, and never
    # stored or trusted. The backend always creates a fresh immutable ID.
    client_id = payload.get("id")
    if "id" in payload and (
        not isinstance(client_id, str) or not 1 <= len(client_id) <= 64 or
        not re.fullmatch(r"[A-Za-z0-9_-]+", client_id)
    ):
        raise InputError("Invalid sample request identifier.")
    amount = payload["amount"]
    if not _is_plain_int(amount) or not 1 <= amount <= MAX_AMOUNT:
        raise InputError(f"Amount must be a whole-number sample amount from 1 to {MAX_AMOUNT:,} UGX.")
    channel = payload["channel"]
    if not isinstance(channel, str) or channel not in ALLOWED_CHANNELS:
        raise InputError("Choose one of the listed fictional sample channels.")
    scenario = payload["scenario"]
    if not isinstance(scenario, str) or scenario not in SCENARIO_STEPS:
        raise InputError("Choose one of the four listed sample scenarios.")
    if payload["step"] != 0 or not _is_plain_int(payload["step"]):
        raise InputError("A new sample request must start at step zero.")
    return {
        "name": _validate_name(payload["name"]),
        "reference": _validate_reference(payload["reference"]),
        "amount": amount,
        "channel": channel,
        "scenario": scenario,
    }


class RequestStorageMixin:
    def __init__(self, db_path: str | Path):
        self.db_path = str(db_path)
        self._initialize()
    def _connect(self) -> sqlite3.Connection:
        con = sqlite3.connect(self.db_path, timeout=10, isolation_level=None)
        con.row_factory = sqlite3.Row
        con.execute("PRAGMA foreign_keys = ON")
        con.execute("PRAGMA busy_timeout = 10000")
        return con
    @contextmanager
    def _connection(self):
        con = self._connect()
        try:
            yield con
            con.commit()
        except Exception:
            con.rollback()
            raise
        finally:
            con.close()
    def clear_requests(self) -> None:
        with self._connection() as con:
            con.execute("BEGIN IMMEDIATE")
            # Preserve a non-sensitive audit marker without retaining request fields.
            con.execute(
                "INSERT INTO audit_events(request_id,action,scenario,from_step,to_step,happened_at) VALUES(?,?,?,?,?,?)",
                ("*", "history_cleared", None, None, None, self.utc_timestamp()),
            )
            con.execute("DELETE FROM requests")

class HTTPBaseMixin:
    def _single_header(self, name: str, default: str | None = None) -> str | None:
        values = self.headers.get_all(name, [])
        if len(values) > 1:
            raise ValueError("Duplicate HTTP header.")
        return values[0] if values else default
    def _send(self, status: int, payload: object, content_type: str = "application/json; charset=utf-8") -> None:
        raw = payload if isinstance(payload, bytes) else json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
        if self.close_connection:
            self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(raw)
    def _error(self, status: int, message: str) -> None:
        self._send(status, {"error": message})
    def setup(self) -> None:
        super().setup()
        # Avoid retaining a worker indefinitely on a stalled local client.
        self.connection.settimeout(15)
    def log_message(self, _format: str, *_args) -> None:
        # Do not write entered values or request URLs to console logs.
        return
    def do_OPTIONS(self) -> None:
        self._error(405, "Method not allowed.")
    def do_PUT(self) -> None:
        self._error(405, "Method not allowed.")
    def do_PATCH(self) -> None:
        self._error(405, "Method not allowed.")

# Alias this module during direct script execution so sibling imports share
# the same exception classes and constants.
import sys
if __name__ == "__main__":
    sys.modules.setdefault("backend_server", sys.modules[__name__])

class LoopbackThreadingHTTPServer(ThreadingHTTPServer):
    """Threaded server with graceful shutdown and address reuse."""
    daemon_threads = False
    block_on_close = True
    allow_reuse_address = True


from backend_service import RequestService
from backend_http import BackendHandler, create_server, main


if __name__ == "__main__":
    main()
