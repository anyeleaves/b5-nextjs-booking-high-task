# Independent verifier

This directory is intentionally separate from `workspace/` and `solution/`. It tests public
behaviour only, not the reference implementation's internal helper names.

## Run

The verifier starts `next start`, so first install and build the target workspace:

```bash
cd workspace
npm install
npm run build
```

```bash
# from the repository root; workspace/ is the default
node verifier/run.mjs

# test a patched or alternate copy
WORKSPACE_DIR=/path/to/workspace node verifier/run.mjs

# directly, if you prefer the Node test runner
WORKSPACE_DIR=/path/to/workspace node --test verifier/api.test.mjs verifier/handler.test.mjs verifier/client.test.mjs
```

Requirements: Node.js 20+ (tested on v24.17.0), with the workspace dependencies installed and
`npm run build` completed. The verifier itself uses Node.js standard-library modules.

`verifier/run.mjs` and `helpers.mjs` resolve the workspace from `WORKSPACE_DIR`, defaulting to
`../workspace` relative to this directory. `frozen-hashes.json` stores normalized SHA-256 hashes for
the two fixture files; the suite fails immediately if the solver modified `lib/store.mjs` or
`data/seed.mjs`.

## Test files

- `api.test.mjs` — starts the built Next.js server on an ephemeral port and uses HTTP only:
  health/static page, service search/sort, local-date filtering across 8 IANA zones, validation,
  complete cursor pagination, idempotent replay/conflicts, same-key and different-key concurrency,
  per-user confirmed limit (fill to 4, 409 `BOOKING_LIMIT_REACHED`, cancel releases capacity),
  auth/isolation/cancel/slot release regressions.
- `handler.test.mjs` — imports `functions/slots.mjs` and `functions/appointments.mjs` directly and
  invokes their `handler(event)` contracts, including the per-user limit. This catches solutions that
  only patch the Next.js route adapters.
- `client.test.mjs` — imports `lib/api-client.mjs`. It checks the exact date/cursor/tz query
  parameters, the booking headers/body, and API error propagation. The date check runs in a child
  process with `TZ=Asia/Shanghai` so the timezone-conversion bug is deterministic.
- `e2e/browser_test.py` — optional Playwright browser smoke test: loads the React page built by
  Next.js, checks the date in the `/api/slots` request, load-more appends unique slots and sends a
  cursor, booking refreshes the UI, a forced first-request abort followed by retry reuses the same
  `Idempotency-Key`, and a held older date request is released after a newer query to verify stale
  responses do not overwrite newer slots. It requires Python Playwright
  (`pip install -r e2e/requirements.txt`) and a local browser. It defaults to the installed Edge
  channel and runs against `workspace` unless `WORKSPACE_DIR` is set.

## Anti-cheat / implementation independence

- Fixture hashes are checked before tests start.
- Handler modules are called directly, so fixing only the Next.js route adapters fails.
- The client date check is run under a fixed timezone; hard-coded date strings fail.
- API tests compute expected slot sets independently from the frozen seed and compare exact IDs and
  order for multiple timezones.
- The verifier contains no assertions on internal function/variable names, cursor encoding, mutex
  implementation, or storage structure; the reference and alternative patches differ in all three and
  both pass 16/16.
- Tests are designed so partial fixes fail: a server-only cursor fix still fails the client cursor
  check, a client-only date fix still fails the API timezone check, and enforcing the per-user limit
  only in the route adapters fails the direct-handler limit test.

## Evidence

The top-level `evidence/` directory contains the raw logs for initial, reference, and alternative
runs, browser E2E results, and the browser screenshot. See the repository README for a summary.
