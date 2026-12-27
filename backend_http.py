"""Loopback-only HTTP routes for the fictional sample backend."""
from __future__ import annotations

import json
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit
import ipaddress

from backend_server import (
    LoopbackThreadingHTTPServer,
    DB_PATH, HOST, PORT, ROOT, STATIC_FILES, MAX_BODY_BYTES, HTTPBaseMixin,
    ConflictError, InputError,
)
from backend_service import RequestService


class BackendHandler(HTTPBaseMixin, BaseHTTPRequestHandler):
    server_version = "InstantPayoutSample/1.0"
    sys_version = ""
    service: RequestService

    def _check_host_origin(self, mutation: bool = False) -> bool:
        try:
            host_header = self._single_header("Host", "") or ""
            origin = self._single_header("Origin")
            fetch_site_header = self._single_header("Sec-Fetch-Site", "") or ""
            parsed_host = urlsplit("//" + host_header)
            host = (parsed_host.hostname or "").lower()
            port = parsed_host.port
            if parsed_host.username is not None or parsed_host.password is not None or parsed_host.path or parsed_host.query or parsed_host.fragment:
                raise ValueError
            if host not in {"127.0.0.1", "localhost"}:
                raise ValueError
            expected_port = self.server.server_port
            if port != (expected_port if expected_port != 80 else None):
                raise ValueError
            if origin is not None:
                parsed_origin = urlsplit(origin)
                origin_port = parsed_origin.port
                if (parsed_origin.scheme != "http" or parsed_origin.hostname is None or
                    parsed_origin.hostname.lower() != host or
                    origin_port != (expected_port if expected_port != 80 else None) or
                    parsed_origin.username is not None or parsed_origin.password is not None or
                    parsed_origin.path not in ("", "/") or parsed_origin.query or parsed_origin.fragment):
                    raise ValueError
            elif mutation:
                # Browser same-origin POST/fetch includes Origin; requiring it blocks
                # originless cross-site/simple form write attempts too.
                return False
            fetch_site = fetch_site_header.lower()
            if mutation and fetch_site in {"cross-site", "same-site"}:
                return False
        except (ValueError, TypeError):
            return False
        return True

    def _json_body(self) -> object:
        transfer_values = self.headers.get_all("Transfer-Encoding", [])
        length_values = self.headers.get_all("Content-Length", [])
        type_values = self.headers.get_all("Content-Type", [])
        if len(transfer_values) > 1 or len(length_values) > 1 or len(type_values) > 1:
            self.close_connection = True
            raise InputError("Duplicate framing or content headers are not accepted.")
        if transfer_values:
            self.close_connection = True
            raise InputError("Chunked request bodies are not accepted.")
        if not type_values or type_values[0].split(";", 1)[0].strip().lower() != "application/json":
            self.close_connection = True
            raise TypeError("Content-Type must be application/json.")
        length_header = length_values[0] if length_values else None
        if length_header is None or not re.fullmatch(r"[0-9]+", length_header.strip()):
            self.close_connection = True
            raise InputError("A valid Content-Length is required.")
        length_text = length_header.strip()
        if len(length_text) > len(str(MAX_BODY_BYTES)):
            self.close_connection = True
            raise OverflowError("Request body is empty or too large.")
        length = int(length_text)
        if not 1 <= length <= MAX_BODY_BYTES:
            self.close_connection = True
            raise OverflowError("Request body is empty or too large.")
        raw = self.rfile.read(length)
        if len(raw) != length:
            self.close_connection = True
            raise InputError("Request body was incomplete.")
        try:
            def unique_object(pairs):
                result = {}
                for key, value in pairs:
                    if key in result:
                        raise InputError("Duplicate JSON fields are not accepted.")
                    result[key] = value
                return result
            return json.loads(
                raw.decode("utf-8"),
                object_pairs_hook=unique_object,
                parse_constant=lambda _value: (_ for _ in ()).throw(InputError("Invalid JSON number.")),
            )
        except InputError:
            raise
        except (UnicodeDecodeError, json.JSONDecodeError, ValueError, OverflowError, RecursionError):
            raise InputError("Request body must contain valid UTF-8 JSON.") from None

    def do_GET(self) -> None:
        if not self._check_host_origin():
            self.close_connection = True
            return self._error(403, "Only the local same-origin demo is allowed.")
        lengths = self.headers.get_all("Content-Length", [])
        transfers = self.headers.get_all("Transfer-Encoding", [])
        if len(lengths) > 1 or len(transfers) > 1 or transfers or (lengths and lengths[0].strip() != "0"):
            self.close_connection = True
            return self._error(400, "GET does not accept a request body.")
        path = urlsplit(self.path).path
        if path == "/api/requests":
            return self._send(200, {"requests": self.service.list_requests()})
        item = STATIC_FILES.get(path)
        if item:
            filename, media_type = item
            candidate = ROOT / filename
            try:
                # Recheck the resolved file so allow-listed symlinks cannot escape.
                resolved = candidate.resolve(strict=True)
                if resolved != candidate or not resolved.is_file() or resolved.stat().st_size > 2_000_000:
                    return self._error(404, "Not found.")
                raw = resolved.read_bytes()
            except OSError:
                return self._error(404, "Not found.")
            return self._send(200, raw, media_type)
        return self._error(404, "Not found.")

    def do_POST(self) -> None:
        if not self._check_host_origin(mutation=True):
            self.close_connection = True
            return self._error(403, "Only local same-origin writes are allowed.")
        try:
            data = self._json_body()
            path = urlsplit(self.path).path
            if path == "/api/requests":
                request, created = self.service.create_request_result(data)
                return self._send(201 if created else 200, {"request": request})
            match = re.fullmatch(r"/api/requests/(REQ-[A-F0-9]{16})/advance", path)
            if match:
                if not isinstance(data, dict) or set(data) != {"expected_step"}:
                    raise InputError("Advance requires only expected_step, the step currently shown by the client.")
                request = self.service.advance_request(match.group(1), data["expected_step"])
                return self._send(200, {"request": request})
            return self._error(404, "Not found.")
        except OverflowError as exc:
            return self._error(413, str(exc))
        except TypeError as exc:
            return self._error(415, str(exc))
        except ConflictError as exc:
            return self._error(409, str(exc))
        except InputError as exc:
            return self._error(400, str(exc))
        except KeyError as exc:
            return self._error(404, str(exc).strip("'"))
        except Exception:
            return self._error(500, "The local sample service encountered an unexpected error.")

    def do_DELETE(self) -> None:
        if not self._check_host_origin(mutation=True):
            self.close_connection = True
            return self._error(403, "Only local same-origin writes are allowed.")
        lengths = self.headers.get_all("Content-Length", [])
        transfers = self.headers.get_all("Transfer-Encoding", [])
        if len(lengths) > 1 or len(transfers) > 1 or transfers or (lengths and lengths[0].strip() != "0"):
            self.close_connection = True
            return self._error(400, "DELETE does not accept a request body.")
        if urlsplit(self.path).path != "/api/requests":
            return self._error(404, "Not found.")
        try:
            self.service.clear_requests()
            return self._send(200, {"ok": True})
        except Exception:
            return self._error(500, "The local sample service encountered an unexpected error.")


def create_server(service: RequestService | None = None, host: str = HOST, port: int = PORT) -> ThreadingHTTPServer:
    """Build an HTTP server only on the IPv4 loopback address."""
    try:
        if ipaddress.ip_address(host) != ipaddress.ip_address(HOST):
            raise ValueError
    except ValueError:
        raise ValueError("The sample backend may bind only to 127.0.0.1.") from None
    if not 0 <= int(port) <= 65535:
        raise ValueError("Port must be between 0 and 65535.")
    handler = type("BoundBackendHandler", (BackendHandler,), {
        "service": service if service is not None else RequestService(DB_PATH)
    })
    return LoopbackThreadingHTTPServer((HOST, int(port)), handler)
def main() -> None:
    service = RequestService(DB_PATH)
    server = create_server(service)
    print(f"InstantPayout fictional sample backend listening at http://{HOST}:{server.server_port}")
    print("Loopback only; fictional sample data only. No real service or funds. Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping local sample backend...")
    finally:
        server.server_close()
