"""SQLite persistence and transactional sample-request state transitions."""
from __future__ import annotations

from datetime import datetime, timezone

import re
import secrets
import sqlite3

from backend_server import (
    MAX_REQUESTS, MAX_AMOUNT, ALLOWED_CHANNELS, SCENARIO_STEPS, DB_PATH,
    ConflictError, InputError, RequestStorageMixin, _is_plain_int,
    _validate_name, _validate_reference, _validate_request,
)


class RequestService(RequestStorageMixin):
    @staticmethod
    def utc_timestamp() -> str:
        return datetime.now(timezone.utc).isoformat(timespec="seconds")

    def list_requests(self) -> list[dict]:
        with self._connection() as con:
            rows = con.execute("SELECT * FROM requests ORDER BY rowid DESC LIMIT ?", (MAX_REQUESTS,)).fetchall()
        return [self._public(row) for row in rows]
    def audit_events(self) -> list[dict]:
        """Internal/testing inspection; this is intentionally not an HTTP route."""
        with self._connection() as con:
            rows = con.execute("SELECT * FROM audit_events ORDER BY event_id").fetchall()
        return [dict(row) for row in rows]
    def _initialize(self) -> None:
        with self._connection() as con:
            con.executescript("""
                PRAGMA journal_mode = WAL;
                CREATE TABLE IF NOT EXISTS requests (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    reference TEXT NOT NULL,
                    reference_key TEXT NOT NULL UNIQUE,
                    amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 1000000000),
                    channel TEXT NOT NULL CHECK(channel IN (
                        'MTN Mobile Money (sample)', 'Airtel Money (sample)', 'Bank transfer (sample)'
                    )),
                    scenario TEXT NOT NULL CHECK(scenario IN ('success','rejected','delay','failed')),
                    step INTEGER NOT NULL CHECK(step >= 0),
                    CHECK((scenario = 'rejected' AND step BETWEEN 0 AND 2) OR
                          (scenario IN ('success','delay','failed') AND step BETWEEN 0 AND 3)),
                    CHECK(length(name) BETWEEN 1 AND 80),
                    CHECK(length(reference) BETWEEN 1 AND 32)
                );
                CREATE TABLE IF NOT EXISTS audit_events (
                    event_id INTEGER PRIMARY KEY AUTOINCREMENT,
                    request_id TEXT NOT NULL,
                    action TEXT NOT NULL CHECK(action IN ('created','advanced','history_cleared')),
                    scenario TEXT,
                    from_step INTEGER,
                    to_step INTEGER,
                    happened_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS audit_request_id_idx ON audit_events(request_id);
                -- Triggers also protect databases initialized by an earlier
                -- schema version whose table CHECK constraint was weaker.
                CREATE TRIGGER IF NOT EXISTS requests_step_bound_insert
                BEFORE INSERT ON requests
                WHEN NOT ((NEW.scenario = 'rejected' AND NEW.step BETWEEN 0 AND 2) OR
                          (NEW.scenario IN ('success','delay','failed') AND NEW.step BETWEEN 0 AND 3))
                BEGIN SELECT RAISE(ABORT, 'step outside scenario bounds'); END;
                CREATE TRIGGER IF NOT EXISTS requests_step_bound_update
                BEFORE UPDATE OF scenario, step ON requests
                WHEN NOT ((NEW.scenario = 'rejected' AND NEW.step BETWEEN 0 AND 2) OR
                          (NEW.scenario IN ('success','delay','failed') AND NEW.step BETWEEN 0 AND 3))
                BEGIN SELECT RAISE(ABORT, 'step outside scenario bounds'); END;
            """)

    @staticmethod
    def _public(row: sqlite3.Row | dict) -> dict:
        """Refuse to expose malformed or legacy-corrupt stored state."""
        result = {key: row[key] for key in ("id", "name", "reference", "amount", "channel", "scenario", "step")}
        try:
            if not isinstance(result["id"], str) or not re.fullmatch(r"REQ-[A-F0-9]{16}", result["id"]):
                raise InputError("Stored ID is invalid.")
            if _validate_name(result["name"]) != result["name"]:
                raise InputError("Stored name is not normalized.")
            if _validate_reference(result["reference"]) != result["reference"]:
                raise InputError("Stored reference is not normalized.")
            if row["reference_key"] != result["reference"].casefold():
                raise InputError("Stored reference key is inconsistent.")
            if not _is_plain_int(result["amount"]) or not 1 <= result["amount"] <= MAX_AMOUNT:
                raise InputError("Stored amount is invalid.")
            if result["channel"] not in ALLOWED_CHANNELS:
                raise InputError("Stored channel is invalid.")
            scenario, step = result["scenario"], result["step"]
            if scenario not in SCENARIO_STEPS or not _is_plain_int(step) or not 0 <= step < len(SCENARIO_STEPS[scenario]):
                raise InputError("Stored scenario step is invalid.")
        except (InputError, TypeError, KeyError) as exc:
            raise RuntimeError("Stored sample record failed integrity checks.") from exc
        return result

    def create_request_result(self, payload: object) -> tuple[dict, bool]:
        """Create a sample, or safely replay an identical reference submission.

        A normalized unique reference is the create idempotency key. Reusing that
        key with different request data is a conflict; exact retries return the
        persisted record without another row or audit event.
        """
        request = _validate_request(payload)
        reference_key = request["reference"].casefold()
        request_id = "REQ-" + secrets.token_hex(8).upper()
        with self._connection() as con:
            con.execute("BEGIN IMMEDIATE")
            existing = con.execute("SELECT * FROM requests WHERE reference_key=?", (reference_key,)).fetchone()
            if existing is not None:
                same_data = (
                    existing["name"] == request["name"] and
                    existing["reference"].casefold() == request["reference"].casefold() and
                    all(existing[key] == request[key] for key in ("amount", "channel", "scenario"))
                )
                if same_data:
                    return self._public(existing), False
                raise ConflictError("That sample reference is already used for different request data.")
            count = con.execute("SELECT COUNT(*) FROM requests").fetchone()[0]
            if count >= MAX_REQUESTS:
                raise ConflictError("This demo stores at most 100 fictional requests. Clear its history first.")
            try:
                con.execute(
                    "INSERT INTO requests(id,name,reference,reference_key,amount,channel,scenario,step) VALUES(?,?,?,?,?,?,?,0)",
                    (request_id, request["name"], request["reference"], reference_key,
                     request["amount"], request["channel"], request["scenario"]),
                )
            except sqlite3.IntegrityError as exc:
                # BEGIN IMMEDIATE serializes writers. If a uniqueness conflict
                # nevertheless occurs (e.g. generated ID collision), fail closed.
                raise ConflictError("Sample request could not be stored because its unique key conflicted.") from None
            con.execute(
                "INSERT INTO audit_events(request_id,action,scenario,from_step,to_step,happened_at) VALUES(?,?,?,?,?,?)",
                (request_id, "created", request["scenario"], None, 0, self.utc_timestamp()),
            )
            row = con.execute("SELECT * FROM requests WHERE id=?", (request_id,)).fetchone()
        return self._public(row), True

    def create_request(self, payload: object) -> dict:
        """Compatibility helper returning the created or replayed record."""
        return self.create_request_result(payload)[0]

    def advance_request(self, request_id: str, expected_step: object) -> dict:
        if not re.fullmatch(r"REQ-[A-F0-9]{16}", request_id):
            raise KeyError("Sample request not found.")
        if not _is_plain_int(expected_step) or not 0 <= expected_step < max(map(len, SCENARIO_STEPS.values())):
            raise InputError("Advance requires the integer step currently shown by the client.")
        with self._connection() as con:
            con.execute("BEGIN IMMEDIATE")
            row = con.execute("SELECT * FROM requests WHERE id=?", (request_id,)).fetchone()
            if row is None:
                raise KeyError("Sample request not found.")
            current = int(row["step"])
            last = len(SCENARIO_STEPS[row["scenario"]]) - 1
            if current < 0 or current > last:
                # Treat any corrupt on-disk state as an error, not a status to serve.
                raise RuntimeError("Stored sample state is outside the allowed scenario path.")
            if current < expected_step:
                raise ConflictError("Sample state changed; refresh before advancing again.")
            # A repeated request with the same expected step is a safe replay:
            # do not advance a second time after a lost response.
            if current == expected_step and current < last:
                next_step = current + 1
                con.execute("UPDATE requests SET step=? WHERE id=? AND step=?", (next_step, request_id, current))
                con.execute(
                    "INSERT INTO audit_events(request_id,action,scenario,from_step,to_step,happened_at) VALUES(?,?,?,?,?,?)",
                    (request_id, "advanced", row["scenario"], current, next_step, self.utc_timestamp()),
                )
            row = con.execute("SELECT * FROM requests WHERE id=?", (request_id,)).fetchone()
        return self._public(row)

