# Reference solution

Both patches apply to a clean copy of `workspace/`:

```bash
cp -r workspace /tmp/booking-ref
cd /tmp/booking-ref
git apply /path/to/solution/reference.patch
npm install && npm run build
```

`alt.patch` is a second, deliberately different correct implementation. It is not a variant of the
reference solution that merely renames code; it changes the approach in three key places.

## What the fixes do

1. **Local calendar date**
   - `lib/time.mjs` now formats an instant in the requested IANA time zone and returns the local
     `YYYY-MM-DD`. `functions/slots.mjs` validates the time zone and the calendar date before
     filtering.
   - Reference: `Intl.DateTimeFormat('en-US', ...).formatToParts(...)`.
   - Alternative: `Intl.DateTimeFormat('sv-SE', ...).format(...)` plus a round-trip date check.
2. **Cursor pagination**
   - `functions/slots.mjs` decodes the opaque cursor, rejects malformed or cross-query cursors, filters
     strictly after the last item, and returns at most `limit` items plus `nextCursor`.
   - Reference: base64url JSON with service/date/timezone/startUtc/id.
   - Alternative: base64url of a pipe-delimited string with the same fields.
   - `lib/api-client.mjs` forwards `cursor` and leaves `date` unchanged (no UTC conversion).
   - `app/page.js` forwards the cursor, appends only new slot ids, and updates the load-more state.
3. **Idempotent booking and concurrency**
   - `functions/appointments.mjs` requires a non-empty `Idempotency-Key`, binds it to the
     authenticated user, and stores the first successful appointment per `(user, key)`.
   - Booking attempts are serialized around the simulated datastore's check-then-write gap, so a slot
     is never sold twice even when requests arrive concurrently. Replays return the original
     appointment (HTTP 200 or 201), a key reused for another slot returns 409, and a different key
     racing for the same slot gets 409 for all but one request.
   - Reference: promise-chain mutex + `Map` keyed by `userId:key`.
   - Alternative: FIFO waiter-queue mutex + array-backed idempotency records.
   - `app/page.js` creates one key per booking attempt and reuses it if the user clicks retry; it
     clears the key after success.
4. **Per-user confirmation limit**
   - `functions/appointments.mjs` counts the user's confirmed appointments inside the booking lock,
     rejects a new booking beyond 4 with `409 BOOKING_LIMIT_REACHED`, and performs cancellation in the
     same lock so create/cancel cannot race the limit. Idempotent replays are handled before the limit.
   - `CONFIRMED_LIMIT = 4`; the seed's cancelled appointment does not count. Cancelling frees capacity.
5. **Stale-response race**
   - `app/page.js` tracks a request sequence for slot queries and ignores a response that is not the
     latest one; the browser E2E holds an older request, issues a newer date query, then releases the old
     response while the page must show the newer date's slots.
6. **Fixtures remain untouched**: `lib/store.mjs` and `data/seed.mjs` are identical in both solutions;
   their hashes are checked by the verifier.

The Next.js API route handlers (`app/api/**/route.js`) and `lib/next-route.mjs` stay thin adapters;
the business-logic fixes are in the shared `functions/*.mjs` modules so direct handler tests and
Next.js HTTP tests both observe them.

## Expected results

- Initial workspace: visible tests 2/5 pass; verifier 5/16 pass; browser E2E fails at the date
  assertion.
- Reference and alternative: visible tests 5/5 pass; verifier 16/16 pass; browser E2E passes,
  including the stale-response race test.

The patches add no runtime dependencies. The verifier requires a production build
(`npm install && npm run build`). The reference and alternative implementations are independently
checked by the verifier's black-box API/handler/client tests and browser flow, including the
per-user limit and the stale-response race.
