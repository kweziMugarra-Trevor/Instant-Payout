# InstantPayout — sample-only interface demo

A small static HTML/CSS/JavaScript learning project for exploring a fictional request-tracking screen. It is not a verified copy of a production product.

## Important boundaries

- This is a front-end-only demo: there is no backend and no network request or external dependency.
- It has no actual NSSF affiliation and is not connected to NSSF, a bank, mobile money, or any payment provider.
- It cannot check identity or eligibility, approve/reject an application, process a transfer, or confirm a real payment. Every status is a locally simulated screen state; even the sample confirmation branch sends or receives no funds.
- Enter fictional names, references, and amounts only. Do not enter real personal, account, or financial information.

## Files

- `index.html` — accessible page structure, sample-only notice, form, tracker, history, and clear-history confirmation.
- `style.css` — visual design, visible keyboard focus, contrast, and responsive layouts. The history table is the only horizontally scrollable region.
- `script-core.js` — sample scenarios, validation, and temporary session storage.
- `script.js` — display rendering, request selection, and button actions.

## Run on Windows

1. Keep `index.html`, `style.css`, `script-core.js`, and `script.js` together in this folder.
2. Open `index.html` directly in a modern browser (double-click it in File Explorer, or use **Open with**). No server, install, sign-in, or internet connection is needed.
3. Make up a name and reference, enter a positive whole-number sample amount, select a fictional channel and a scenario, then choose **Create sample request**.
4. Use **Advance sample status** to step through that request. Create additional requests and choose **Track request** in the history table to switch between their independent paths.
5. **Clear sample history** asks for confirmation before removing the requests from this tab.

## Validation and sample scenarios

- Name: required after trimming; at most 80 characters.
- Reference: required after trimming; at most 32 characters; unique without regard to letter case among requests in the history.
- Amount: positive, whole-number digits only, and within JavaScript's safe integer range. Decimals, signs, separators, and exponent notation are rejected.
- The demo holds up to 100 sample requests at a time.
- Scenarios: sample confirmation, rejection during review, processing delay (ends without a confirmation), and failed sample transfer. Each step explicitly describes itself as fictional; no status is a real-world outcome.

## Storage and privacy

Requests are kept in this tab's `sessionStorage` when the browser allows it, so they can usually be restored after a refresh in the same tab. Session storage is temporary and not durable; it may be cleared when the tab/session ends or by browser settings. If storage is blocked or fails, the page continues with memory-only history, which can disappear on refresh. The page does not send or collect the entered values. Clear history removes the saved sample list for this page session when storage is available.

## Study route

1. In `index.html`, follow the form IDs and the `aria-describedby` error hints.
2. In `style.css`, inspect the layout, focus-visible rules, and mobile breakpoints.
3. In `script-core.js`, read the scenario definitions, `validateForm()`, and `saveRequests()` / `loadRequests()`. Then read the render and event-listener functions in `script.js`.

A real disbursement system would require authorized institutional services, secure backend controls, identity and eligibility processes, auditability, privacy/security review, and approved payment-provider integrations; this demo provides none of those.
