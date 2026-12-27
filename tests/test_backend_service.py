"""Standalone tests for the local-only fictional InstantPayout backend."""
from __future__ import annotations

import http.client
import json
import sqlite3
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import backend_server as backend


class BackendServiceTests(unittest.TestCase):
    def setUp(self):
        self.tempdir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tempdir.name) / "requests.sqlite3"
        self.service = backend.RequestService(self.db_path)

    def tearDown(self):
        self.tempdir.cleanup()

    @staticmethod
    def payload(reference="DEMO-1", scenario="success", **changes):
        result = {
            "id": "frontend-row-1",
            "name": "Alex Example",
            "reference": reference,
            "amount": 55000,
            "channel": "MTN Mobile Money (sample)",
            "scenario": scenario,
            "step": 0,
        }
        result.update(changes)
        return result

    def test_create_list_casefold_duplicate_and_immutable_generated_id(self):
        frontend_payload = self.payload()
        frontend_payload.pop("id")  # The current frontend sends only the editable request fields.
        first = self.service.create_request(frontend_payload)
        self.assertRegex(first["id"], r"^REQ-[A-F0-9]{16}$")
        self.assertNotEqual(first["id"], "frontend-row-1")
        self.assertEqual(first["step"], 0)
        self.assertEqual(self.service.list_requests(), [first])
        replay = self.service.create_request_result(self.payload(reference="demo-1", id="different-client-id"))
        self.assertEqual(replay, (first, False))
        with self.assertRaises(backend.ConflictError):
            self.service.create_request(self.payload(reference="DEMO-1", amount=55001))
        self.assertEqual(len(self.service.list_requests()), 1)
        self.assertEqual([item["action"] for item in self.service.audit_events()], ["created"])
        second = self.service.create_request(self.payload(reference="DEMO-2", id="frontend-row-1"))
        self.assertNotEqual(first["id"], second["id"])
        self.assertEqual([item["reference"] for item in self.service.list_requests()], ["DEMO-2", "DEMO-1"])

    def test_concurrent_identical_create_retries_return_one_persisted_row(self):
        payload = self.payload(reference="RACE-1")
        with ThreadPoolExecutor(max_workers=12) as pool:
            results = list(pool.map(lambda _n: self.service.create_request(payload), range(24)))
        self.assertEqual(len({item["id"] for item in results}), 1)
        self.assertEqual(len(self.service.list_requests()), 1)
        self.assertEqual([item["action"] for item in self.service.audit_events()], ["created"])

    def test_validation_rejects_extra_pii_malformed_and_out_of_range_fields(self):
        for change in (
            {"amount": True}, {"amount": 0}, {"amount": 1_000_000_001},
            {"amount": 1.5}, {"amount": "55000"}, {"step": 1}, {"step": False},
            {"scenario": "pending"}, {"channel": "real bank"}, {"reference": "has space"},
            {"reference": "123456789"},
            {"name": "alex@example.com"}, {"name": "+256 700 123456"}, {"name": "A" * 81},
            {"unexpected": "personal data"},
        ):
            with self.subTest(change=change), self.assertRaises(backend.InputError):
                self.service.create_request(self.payload(**change))
        self.assertEqual(self.service.list_requests(), [])
        with self.assertRaises(backend.InputError):
            self.service.create_request({"request": self.payload()})

    def test_all_scenario_step_sequences_match_frontend_and_stop_at_terminal_state(self):
        expected = {
            "success": ["Sample request recorded", "Demo review complete", "Demo transfer started", "Sample confirmation displayed"],
            "rejected": ["Sample request recorded", "Demo review started", "Sample request rejected"],
            "delay": ["Sample request recorded", "Demo review complete", "Simulated processing delay", "Demo paused — no confirmation"],
            "failed": ["Sample request recorded", "Demo review complete", "Demo transfer started", "Demo transfer failed"],
        }
        for index, (scenario, labels) in enumerate(expected.items()):
            with self.subTest(scenario=scenario):
                request = self.service.create_request(self.payload(reference=f"PATH-{index}", scenario=scenario))
                observed = [backend.SCENARIO_STEPS[scenario][request["step"]][0]]
                for _ in range(10):
                    expected_step = request["step"]
                    request = self.service.advance_request(request["id"], expected_step)
                    self.assertLessEqual(request["step"], len(labels) - 1)
                    observed.append(backend.SCENARIO_STEPS[scenario][request["step"]][0])
                    # Retrying a lost response is a no-op and does not create audit noise.
                    before = len(self.service.audit_events())
                    replay = self.service.advance_request(request["id"], expected_step)
                    self.assertEqual(replay, request)
                    self.assertEqual(len(self.service.audit_events()), before)
                self.assertEqual(observed, labels + [labels[-1]] * (11 - len(labels)))

    def test_unknown_id_and_malformed_id_do_not_mutate(self):
        with self.assertRaises(KeyError):
            self.service.advance_request("../../requests.sqlite3", 0)
        with self.assertRaises(KeyError):
            self.service.advance_request("REQ-0000000000000000", 0)
        self.assertEqual(self.service.list_requests(), [])

    def test_persistence_and_audit_survive_service_restart_and_history_clear(self):
        request = self.service.create_request(self.payload(scenario="rejected"))
        request = self.service.advance_request(request["id"], expected_step=0)
        self.assertEqual(request["step"], 1)
        before = self.service.audit_events()
        self.assertEqual([item["action"] for item in before], ["created", "advanced"])
        self.assertEqual((before[1]["from_step"], before[1]["to_step"]), (0, 1))
        reopened = backend.RequestService(self.db_path)
        self.assertEqual(reopened.list_requests(), [request])
        reopened.clear_requests()
        self.assertEqual(reopened.list_requests(), [])
        actions = [item["action"] for item in reopened.audit_events()]
        self.assertEqual(actions, ["created", "advanced", "history_cleared"])

    def test_concurrent_advances_are_serialized_and_retries_do_not_skip_steps(self):
        request = self.service.create_request(self.payload(scenario="success"))
        with ThreadPoolExecutor(max_workers=12) as pool:
            for expected_step in range(3):
                results = list(pool.map(
                    lambda _n, expected=expected_step: self.service.advance_request(request["id"], expected),
                    range(24),
                ))
                self.assertTrue(all(item["step"] == expected_step + 1 for item in results))
        self.assertEqual(self.service.list_requests()[0]["step"], 3)
        # A delayed retry for step zero cannot advance a later state again.
        self.assertEqual(self.service.advance_request(request["id"], 0)["step"], 3)
        events = [e for e in self.service.audit_events() if e["action"] == "advanced"]
        self.assertEqual([(e["from_step"], e["to_step"]) for e in events], [(0, 1), (1, 2), (2, 3)])
        with self.assertRaises(backend.InputError):
            self.service.advance_request(request["id"], True)

    def test_corrupt_legacy_row_is_not_served(self):
        request = self.service.create_request(self.payload(scenario="rejected"))
        con = sqlite3.connect(self.db_path)
        try:
            con.execute("DROP TRIGGER requests_step_bound_update")
            con.execute("PRAGMA ignore_check_constraints=ON")
            con.execute("UPDATE requests SET step=3 WHERE id=?", (request["id"],))
            con.commit()
        finally:
            con.close()
        with self.assertRaisesRegex(RuntimeError, "integrity checks"):
            self.service.list_requests()

    def test_audit_failure_and_database_checks_fail_closed_atomically(self):
        request = self.service.create_request(self.payload(scenario="rejected"))
        with self.service._connection() as con:
            con.execute("""
                CREATE TRIGGER force_audit_failure BEFORE INSERT ON audit_events
                WHEN NEW.action = 'advanced'
                BEGIN SELECT RAISE(ABORT, 'audit write blocked'); END
            """)
        with self.assertRaises(sqlite3.IntegrityError):
            self.service.advance_request(request["id"], 0)
        self.assertEqual(self.service.list_requests()[0]["step"], 0)
        self.assertEqual([event["action"] for event in self.service.audit_events()], ["created"])
        with self.service._connection() as con, self.assertRaises(sqlite3.IntegrityError):
            con.execute("UPDATE requests SET step=3 WHERE id=?", (request["id"],))
        self.assertEqual(self.service.list_requests()[0]["step"], 0)

    def test_request_count_is_bounded(self):
        for number in range(backend.MAX_REQUESTS):
            self.service.create_request(self.payload(reference=f"LIMIT-{number}"))
        with self.assertRaises(backend.ConflictError):
            self.service.create_request(self.payload(reference="LIMIT-EXTRA"))
        self.assertEqual(len(self.service.list_requests()), backend.MAX_REQUESTS)


if __name__ == "__main__":
    unittest.main(verbosity=2)
