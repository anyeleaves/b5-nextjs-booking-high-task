# Next.js booking workspace

A small booking app built with Next.js 16 (App Router) and React 19. Serverless-style business
handlers live in `functions/`; Next.js route handlers adapt them to HTTP. The initial state has
three interface-integration defects plus a stale-response race in the slot list and a missing
per-user confirmed-appointment limit.

## Run

Requires Node.js 20+ (tested on Node 24.17.0).

```bash
npm install
npm run dev
# open http://127.0.0.1:3000/
```

Other scripts:

```bash
npm test        # visible handler-level tests (no Next.js server required)
npm run build
npm run start
```

## Layout

- `app/page.js` — React client page (services, slots, load-more, booking, retry, appointments).
- `app/api/**/route.js` — thin Next.js route handlers.
- `functions/*.mjs` — serverless-style handlers with the business logic.
- `lib/store.mjs` — simulated shared datastore (fixture; **do not modify**).
- `data/seed.mjs` — deterministic seed data (fixture; **do not modify**).
- `lib/api-client.mjs` — browser/Node-friendly API client used by the page.
- `lib/next-route.mjs` — Request ↔ API-Gateway-event adapter (no business logic).
- `tests/visible.test.mjs` — visible checks, including the reported failures.

## Demo tokens

The seed users use `demo-token-user1` and `demo-token-user2`. These are development fixtures, not
real credentials.

## API summary

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/api/health` | no | health check |
| GET | `/api/services?q=&sort=` | no | search and list services |
| GET | `/api/slots?serviceId=&date=&tz=&cursor=&limit=` | no | slots for a local calendar date |
| POST | `/api/appointments` | Bearer | creates an appointment; `Idempotency-Key` required |
| GET | `/api/appointments?status=` | Bearer | the caller's appointments |
| POST | `/api/appointments/:id/cancel` | Bearer | cancel an own appointment |

The reported defects and full acceptance criteria are in `../instruction.md`.
