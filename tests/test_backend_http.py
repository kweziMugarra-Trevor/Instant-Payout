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


class BackendHTTPTests(unittest.TestCase):
    @staticmethod
    def payload(reference="HTTP-1", scenario="success"):
        return {
            "id": "frontend-row-1", "name": "Alex Example", "reference": reference,
            "amount": 55000, "channel": "MTN Mobile Money (sample)",
            "scenario": scenario, "step": 0,
        }

    def setUp(self):
        self.tempdir = tempfile.TemporaryDirectory()
        service = backend.RequestService(Path(self.tempdir.name) / "http.sqlite3")
        self.server = backend.create_server(service, port=0)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.port = self.server.server_port

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)
        self.tempdir.cleanup()

    def request(self, method, path, body=None, *, origin=True, host=None, content_type="application/json"):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        headers = {}
        headers["Host"] = host or f"127.0.0.1:{self.port}"
        if origin:
            headers["Origin"] = f"http://127.0.0.1:{self.port}"
        if body is not None:
            raw = body if isinstance(body, bytes) else json.dumps(body).encode()
            headers["Content-Length"] = str(len(raw))
            if content_type is not None:
                headers["Content-Type"] = content_type
        else:
            raw = None
        conn.request(method, path, body=raw, headers=headers)
        response = conn.getresponse()
        data = response.read()
        status = response.status
        response_headers = dict(response.getheaders())
        conn.close()
        parsed = json.loads(data) if response_headers.get("Content-Type", "").startswith("application/json") and data else None
        return status, parsed, response_headers

    def test_http_crud_contract_and_immutable_advance(self):
        status, data, headers = self.request("GET", "/api/requests")
        self.assertEqual(status, 200)
        self.assertEqual(data, {"requests": []})
        self.assertEqual(headers["X-Content-Type-Options"], "nosniff")
        self.assertNotIn("Access-Control-Allow-Origin", headers)
        payload = self.payload()
        payload.pop("id")
        status, data, _ = self.request("POST", "/api/requests", payload)
        self.assertEqual(status, 201)
        request = data["request"]
        self.assertRegex(request["id"], r"^REQ-[A-F0-9]{16}$")
        # A lost create response is safely retried with the same reference/data.
        status, replay, _ = self.request("POST", "/api/requests", payload)
        self.assertEqual(status, 200)
        self.assertEqual(replay, data)
        self.assertEqual(self.request("POST", f"/api/requests/{request['id']}/advance", None)[0], 415)
        status, data, _ = self.request("POST", f"/api/requests/{request['id']}/advance", {"expected_step": 0})
        self.assertEqual(status, 200)
        self.assertEqual(data["request"]["id"], request["id"])
        self.assertEqual(data["request"]["step"], 1)
        # Retrying the exact transition after a lost response returns state 1.
        status, retried, _ = self.request("POST", f"/api/requests/{request['id']}/advance", {"expected_step": 0})
        self.assertEqual((status, retried), (200, data))
        status, data, _ = self.request("POST", f"/api/requests/{request['id']}/advance", {"expected_step": 1})
        self.assertEqual(data["request"]["step"], 2)
        status, data, _ = self.request("DELETE", "/api/requests")
        self.assertEqual((status, data), (200, {"ok": True}))
        self.assertEqual(self.request("GET", "/api/requests")[1], {"requests": []})

    def test_http_conflict_validation_and_oversized_body(self):
        self.assertEqual(self.request("POST", "/api/requests", self.payload())[0], 201)
        duplicate = self.payload(reference="http-1")
        status, replay, _ = self.request("POST", "/api/requests", duplicate)
        self.assertEqual(status, 200)
        self.assertEqual(replay["request"]["reference"], "HTTP-1")
        different = self.payload(reference="http-1")
        different["amount"] = 55001
        self.assertEqual(self.request("POST", "/api/requests", different)[0], 409)
        bad = self.payload(reference="bad")
        bad["phone"] = "made-up"
        self.assertEqual(self.request("POST", "/api/requests", bad)[0], 400)
        status, data, _ = self.request("POST", "/api/requests", b"x" * (backend.MAX_BODY_BYTES + 1))
        self.assertEqual(status, 413)
        self.assertIn("too large", data["error"])

    def test_http_security_host_origin_content_type_and_static_allowlist(self):
        self.assertEqual(self.request("POST", "/api/requests", self.payload(), origin=False)[0], 403)
        self.assertEqual(self.request("POST", "/api/requests", self.payload(), host="evil.example")[0], 403)
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        body = json.dumps(self.payload()).encode()
        conn.request("POST", "/api/requests", body=body, headers={
            "Host": f"127.0.0.1:{self.port}",
            "Origin": "http://evil.example",
            "Content-Type": "application/json",
            "Content-Length": str(len(body)),
        })
        self.assertEqual(conn.getresponse().status, 403)
        conn.close()
        self.assertEqual(self.request("POST", "/api/requests", self.payload(), content_type="text/plain")[0], 415)
        body = json.dumps(self.payload(reference="DUP-HOST")).encode()
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        conn.putrequest("POST", "/api/requests", skip_host=True, skip_accept_encoding=True)
        conn.putheader("Host", f"127.0.0.1:{self.port}")
        conn.putheader("Host", f"127.0.0.1:{self.port}")
        conn.putheader("Origin", f"http://127.0.0.1:{self.port}")
        conn.putheader("Content-Type", "application/json")
        conn.putheader("Content-Length", str(len(body)))
        conn.endheaders(body)
        self.assertEqual(conn.getresponse().status, 403)
        conn.close()
        body = json.dumps(self.payload(reference="DUP-LENGTH")).encode()
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        conn.putrequest("POST", "/api/requests", skip_host=True, skip_accept_encoding=True)
        conn.putheader("Host", f"127.0.0.1:{self.port}")
        conn.putheader("Origin", f"http://127.0.0.1:{self.port}")
        conn.putheader("Content-Type", "application/json")
        conn.putheader("Content-Length", str(len(body)))
        conn.putheader("Content-Length", str(len(body)))
        conn.endheaders(body)
        self.assertEqual(conn.getresponse().status, 400)
        conn.close()
        self.assertEqual(self.request("GET", "/api/requests")[1], {"requests": []})
        self.assertEqual(self.request("GET", "/style.css")[0], 200)
        self.assertEqual(self.request("GET", "/script-core.js")[0], 200)
        for path in ("/../instantpayout.sqlite3", "/instantpayout.sqlite3", "/tests/test_backend.py", "/%2e%2e/instantpayout.sqlite3"):
            with self.subTest(path=path):
                self.assertEqual(self.request("GET", path)[0], 404)
        self.assertEqual(self.request("OPTIONS", "/api/requests")[0], 405)

    def test_originless_get_is_allowed_but_cross_site_fetch_metadata_is_not(self):
        self.assertEqual(self.request("GET", "/api/requests", origin=False)[0], 200)
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        body = json.dumps(self.payload()).encode()
        conn.request("POST", "/api/requests", body=body, headers={
            "Host": f"127.0.0.1:{self.port}",
            "Origin": f"http://127.0.0.1:{self.port}",
            "Sec-Fetch-Site": "cross-site",
            "Content-Type": "application/json",
            "Content-Length": str(len(body)),
        })
        response = conn.getresponse()
        self.assertEqual(response.status, 403)
        response.read()
        conn.close()

    def test_server_is_bound_only_to_ipv4_loopback(self):
        self.assertEqual(self.server.server_address[0], "127.0.0.1")
        self.assertFalse(self.server.daemon_threads)
        self.assertTrue(self.server.block_on_close)
        for host in ("0.0.0.0", "::", "localhost"):
            with self.subTest(host=host), self.assertRaises(ValueError):
                backend.create_server(backend.RequestService(Path(self.tempdir.name) / "unused.sqlite3"), host=host, port=0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
