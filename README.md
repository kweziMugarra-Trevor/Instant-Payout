# InstantPayout — fictional request-tracking demo

InstantPayout is a learning demo with two local run modes: an offline browser-only session and a localhost-only Python/SQLite backend. All names, references, amounts, channels, statuses, and outcomes are fictional. It is not a verified copy of a production product.

## Important boundaries

- Use fictional names, references, and amounts only. Never enter real personal, account, or financial information.
- This demo has no sign-in and no connection to NSSF, a bank, mobile-money service, payment provider, or other external service. It cannot check identity or eligibility, assess a real application, or send or receive funds. Every status—including the sample confirmation—is simulated.
- In backend mode the browser makes HTTP requests only to the Python server on this computer (`127.0.0.1`). The server binds to IPv4 loopback, serves an explicit list of local app files, and does not make outbound network requests. This is not a production security or payment system.

## Run with the local SQLite backend (Windows)

1. Open Command Prompt or PowerShell and change directory to the folder containing `backend_server.py` and `index.html`.
2. Start the server:

   ```text
   python backend_server.py
   ```

   Python's standard library includes the required HTTP server and SQLite support; no package installation, account, or internet connection is needed.
3. Leave that terminal open and visit <http://127.0.0.1:8765/> in your browser. Use the page's **Refresh local data** control to retry if the backend was unavailable when the page loaded. Backend mode does not silently switch to offline storage when the server is down.
4. To stop the server, focus its terminal and press **Ctrl+C**.

The Python server serves the app and its JSON API on the same local origin. The UI uses the API to create fictional requests, advance their sample states, load history, and clear history. The server validates input and stores up to 100 requests in SQLite; sample references are unique without regard to case. No information is sent beyond the local machine by this application.

## Offline `file://` session mode

For the browser-only version, double-click `index.html` in File Explorer. Its address starts with `file://`; this mode makes no HTTP requests and needs no server. Requests are kept in that browser tab's `sessionStorage` when available, so they are temporary and may disappear when the tab/session ends or browser storage is cleared. If storage is unavailable, the page uses memory only and data may disappear on refresh. This is separate from the backend database: offline history is not imported into or synchronized with backend mode, and backend history is not loaded into file mode.

## Clear-history and local-data behavior

- In offline mode, **Clear sample history** removes the saved sample list for that tab and resets search and outcome filters. It does not affect other tabs or the backend database.
- In backend mode, confirming **Clear sample history** deletes all request rows from the local SQLite database and resets the UI filters. The SQLite file remains, and its audit log is retained: earlier create/advance metadata and a `history_cleared` marker remain, but the clear marker does not contain request fields. Clearing the UI is therefore not a full erase of the database file or its audit metadata.
- The backend database is `instantpayout.sqlite3` in the project folder. It is local-only and ignored by Git (`.gitignore` also ignores SQLite sidecar files); it should not be committed or published. To remove the entire local database and its audit metadata, stop the server first, then delete `instantpayout.sqlite3` and any `instantpayout.sqlite3-wal` or `instantpayout.sqlite3-shm` sidecars if present. The server creates a fresh empty database on its next start.

## Features

- Load a fictional example into the form without submitting it; its reference is chosen case-insensitively to avoid references in the current history.
- Create fictional requests with a name, reference, positive whole-number UGX amount, sample channel, and one of four simulated scenarios.
- Track and advance a selected request through its sample timeline; switch among request histories.
- Search history and filter by simulated outcome. Reconciliation-style counts summarize the full history, independently of the active filter.
- Clear history with a confirmation dialog; accessible labels, validation hints, keyboard focus states, and responsive layouts.

## Files and architecture

- `index.html`, `style.css` — page structure, notices, form, tracker, history, and visual styles.
- `script-core.js` — validation, scenarios, and browser-session storage used in offline mode.
- `script.js` — rendering and interaction; chooses offline mode for `file://` and backend mode on localhost, then calls the local API in backend mode.
- `backend_server.py` — Python standard-library HTTP server, request validation/service, and SQLite persistence. It binds only to `127.0.0.1`, serves an allow-list of static files, and exposes local JSON operations for reading, creating, advancing, and clearing sample requests.
- `tests/test_backend.py` — Python service, persistence, API, validation, and loopback tests.
- `tests/core.test.js`, `tests/ui.test.js` — Node tests for frontend validation, storage, scenarios, and interface behavior.
- `IMPLEMENTATION-ROADMAP.md` — controls and agreements that would be needed for any future authorized integration.

The backend uses a SQLite `requests` table for current demo entries and an `audit_events` table for create/advance/clear metadata. It has no user accounts or authentication because it is only intended for local demonstration on a trusted computer. The API accepts only the sample fields and limits request size, field formats, channels, scenarios, and the number of records; these protections do not make it suitable for real personal or financial data.

## Tests

Run both suites from the project folder:

```text
python -m unittest discover -s tests -p "test_*.py"
node --test tests/*.test.js
```

The Python suite uses temporary databases and a temporary loopback server; it does not write test records into the project's `instantpayout.sqlite3`. The Node tests use simulated browser objects and do not replace testing in a real browser.

## Validation and scenarios

- Name: required after trimming; at most 80 characters.
- Reference: 1–32 sample letters, digits, dots, underscores, or hyphens; duplicate references are rejected case-insensitively.
- Amount: positive whole-number UGX amount from 1 to 1,000,000,000.
- At most 100 sample requests are kept.
- Scenarios: sample confirmation, rejection during review, processing delay ending without confirmation, and failed sample transfer. Each step is explicitly fictional.

## Study route

1. In `index.html`, follow the form IDs and accessible error hints.
2. In `style.css`, inspect layout, visible keyboard focus, and mobile breakpoints.
3. In `script-core.js` and `script.js`, follow validation, mode selection, rendering, browser storage, and local API calls.
4. In `backend_server.py`, follow `RequestService`, input validation, SQLite operations, and HTTP route handling; then run `tests/test_backend.py`.

A real disbursement system would require authorized institutional services, secure backend controls, identity and eligibility processes, auditability, privacy/security review, and approved payment-provider integrations. This demo provides none of those.
