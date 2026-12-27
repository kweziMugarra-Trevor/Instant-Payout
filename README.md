# InstantPayout — sample-only interface demo

InstantPayout is a static HTML, CSS, and JavaScript learning project for exploring a fictional request-tracking interface. It is not a verified copy of a production product.

## Important boundaries

- This is a front-end-only demo. It has no backend, makes no network requests, and has no external dependencies.
- It has no actual NSSF affiliation and is not connected to NSSF, a bank, mobile-money service, or payment provider.
- It cannot check identity or eligibility, approve or reject an application, process a transfer, or confirm a real payment. All statuses—including the sample confirmation branch—are local simulations; no funds are sent or received.
- Use fictional names, references, and amounts only. Do not enter real personal, account, or financial information.

## Features

- Load a fictional example into the form without submitting it; its reference is chosen case-insensitively to avoid existing history references.
- Create fictional requests using a name, reference, positive whole-number UGX amount, sample channel, and one of four simulated scenarios.
- Track a selected request through its status timeline, advance its sample state, and switch among independent request histories.
- Search history by fictional name, reference, channel, or displayed status, and filter by simulated outcome.
- See whole-history reconciliation-style counts for in-progress, simulated confirmation, rejected, failed, and unresolved-delay examples. These are demo counts only and are independent of the active history filter.
- Review and clear history with a confirmation dialog; clearing also resets search and outcome filters.
- Accessible form labels and validation hints, visible keyboard focus, and responsive layouts.

## Files

- `index.html` — page structure, sample-only notice, form, tracker, simulated reconciliation summary, history filters, and clear-history confirmation.
- `style.css` — visual styling, focus states, and responsive layouts.
- `script-core.js` — scenario definitions, validation, outcome categories, and temporary session storage.
- `script.js` — rendering, history search/filtering, request selection, and button actions.
- `tests/` — automated Node.js tests of validation, storage, scenarios, and the demo interface.
- `IMPLEMENTATION-ROADMAP.md` — planned controls and agreements needed for any future authorized integration.

Run the automated checks with `node --test tests/*.test.js` using a recent version of Node.js. The tests use simulated browser objects; they do not replace testing in a real browser.

## Run locally

1. Keep all four files together in one folder.
2. Open `index.html` in a modern browser (for example, double-click it in File Explorer). No server, install, sign-in, or internet connection is required.
3. Select **Load fictional example** to fill the form without creating a request. Its reference is checked against current history without regard to case. Review the example, or replace it with other made-up details.
4. Select **Create sample request** only when you want to add the fictional entry. This creates no real request and sends no funds.
5. Select **Advance sample status** to move through the chosen fictional path. Use the history search and outcome filter; the simulated reconciliation counts always summarize all saved sample requests, even when the table is filtered. Create more requests and use **Track request** to switch among them.
6. Select **Clear sample history** and confirm to remove the requests from this tab and reset the search/filter.

## Validation and scenarios

- Name: required after trimming; at most 80 characters.
- Reference: required after trimming; at most 32 characters; unique without regard to letter case among requests in the current history.
- Amount: positive whole-number digits only, within JavaScript's safe-integer range. Decimals, signs, separators, and exponent notation are rejected.
- Up to 100 sample requests are kept at a time.
- Scenarios: sample confirmation, rejection during review, processing delay (ends without confirmation), and failed sample transfer. Each step is explicitly fictional; no status is a real-world outcome.

## Storage and privacy

Requests are kept in this tab's `sessionStorage` when the browser allows it, so they can usually be restored after a refresh in the same tab. Session storage is temporary, not durable, and may be cleared when the tab/session ends or by browser settings. If storage is blocked or fails, the page falls back to memory-only history, which may disappear on refresh. The page does not send or collect entered values. Clearing history removes the saved sample list for this page session when storage is available.

## Study route

1. In `index.html`, follow the form IDs and `aria-describedby` error hints.
2. In `style.css`, inspect the layout, focus-visible rules, and mobile breakpoints.
3. In `script-core.js`, read the scenario definitions, `validateForm()`, and `saveRequests()` / `loadRequests()`; then inspect the rendering and event listeners in `script.js`.

A real disbursement system would require authorized institutional services, secure backend controls, identity and eligibility processes, auditability, privacy/security review, and approved payment-provider integrations. This demo provides none of those.
