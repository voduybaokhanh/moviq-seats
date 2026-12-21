# Seats

Small event sign-up app: organizers create events with limited capacity, attendees sign up, extra attendees join a waitlist, and a cancellation promotes the first person waiting.

## Run it

Needs Node 20.9+ (developed on Node 24).

```bash
npm install
npm run seed   # optional: 3 demo events (safe to re-run, skips if events exist)
npm run dev    # http://localhost:3000
npm test       # 20 tests
```

The SQLite file is created at `data/seats.db` on first start. Override with `SEATS_DB_PATH`.

## How it works

```mermaid
flowchart TD
  A[Attendee sends name and email] --> B{Event already started?}
  B -- Yes --> X[Reject: sign-ups closed]
  B -- No --> C{Email already registered for this event?}
  C -- Yes --> Y[Reject: duplicate email]
  C -- No --> D{Seat available?}
  D -- Yes --> E[Confirmed]
  D -- No --> F[Waitlisted, shown their position]
```

```mermaid
stateDiagram-v2
  [*] --> Confirmed: signs up, seat free
  [*] --> Waitlisted: signs up, event full
  Waitlisted --> Confirmed: a confirmed attendee cancels and they are first in line
  Confirmed --> [*]: cancels, first waitlisted person is promoted
  Waitlisted --> [*]: cancels, nobody is promoted
```

Sign-up and cancel each run inside one `BEGIN IMMEDIATE` transaction, so the capacity check and the insert (or the delete and the promotion) cannot be interleaved by another writer.

Layers: route handlers (`app/api`) validate and delegate to `lib/seats/service.ts`, the only code that touches SQLite. Server-rendered pages call the same service directly.

API (all responses are `{ data }` or `{ error: { code, message } }`):

| Method       | Path                            | Purpose                        |
| ------------ | ------------------------------- | ------------------------------ |
| GET / POST   | `/api/events`                   | list / create                  |
| GET          | `/api/events/:id`               | event, attendees, waitlist     |
| POST         | `/api/events/:id/registrations` | sign up, returns `cancelToken` |
| GET / DELETE | `/api/registrations/:token`     | my status / cancel             |

## Assumptions

- **No login.** Each sign-up returns a secret token; the page `/r/<token>` shows the attendee's status and is the only way to cancel. Cancelling by email alone would let anyone cancel anyone.
- Emails are never shown publicly (only names), and are compared case-insensitively. One spot per email per event.
- Sign-ups close when the event starts. Cancelling stays possible.
- Someone who cancels and signs up again goes to the back of the waitlist.
- No emails are sent: a promoted person sees it on their `/r/<token>` page (reload).
- Times are stored in UTC and shown in the viewer's time zone (the server-rendered HTML says "UTC" until the browser takes over). Capacity is 1 to 10,000.
- The event list shows upcoming events first (soonest on top), then past events.

## Key decisions and trade-offs

- **SQLite via `better-sqlite3`** instead of Postgres: one-command setup, no Docker, and transactions are enough for correctness here. Trade-off: single node only; moving to Postgres would use `SELECT ... FOR UPDATE` on the event row for the same guarantee.
- **Waitlist order = registration id** (monotonic), so there is no separate position column to keep in sync. Position is computed on read.
- **Service takes the DB and a clock as arguments**, so tests run on an in-memory DB with a fixed time and no mocks.
- **Dropped the scaffold's `cacheComponents` flags** from `next.config.ts`: they require a Suspense boundary around every DB read, extra complexity for no benefit in this app.

## Tests and why these

`tests/service.test.ts` covers the logic where bugs would hurt: capacity is never exceeded, waitlist order is FIFO (also after a waitlisted person leaves), cancelling a waitlisted person promotes nobody, a used token fails, duplicate emails (case-insensitive), validation, closed sign-ups, and that email and token never appear in the public view. I checked the tests catch real bugs by removing the promotion line and the capacity check: 2 and 5 tests failed respectively.

`tests/concurrency.test.ts` starts 10 separate Node processes that sign up at once against one DB file with capacity 3, and expects exactly 3 confirmed and 7 waitlisted. With `signUp` switched to a plain (non-`IMMEDIATE`) transaction it failed with `SQLITE_BUSY` in 2 of 3 runs, so it detects a missing lock but is not guaranteed to fail every time.

`tests/api.test.ts` calls the route handlers directly and checks the contract: each failure maps to its HTTP status and the `{ error: { code, message } }` shape, invalid JSON gives 400, a held database write lock gives 503 `BUSY` (tested with a real second connection holding the lock), and an unexpected error gives a generic 500 with no internal detail (checked by making the 500 echo the error: the test failed).

CI (`.github/workflows/ci.yml`) runs lint, tests and build on every push to `main` and on pull requests. It has not run on GitHub yet: I only verified the same three commands locally and from a fresh clone.

The UI was checked by hand in a browser at 320px and desktop width (no horizontal overflow on the three pages). There are no automated tests for the React components.

## Not done / next with more time

- Email notification on promotion, and a "resend my link" flow for lost tokens.
- Rate limiting on sign-up, organizer-side editing and deleting events, pagination of the event list.

## Time spent

TODO: fill in the real hours before submitting.

## AI usage notes

I used Claude Code throughout. Moments where I changed what it produced:

1. **Scaffold config.** `create-next-app` enabled `cacheComponents`, which makes every page that reads the DB need Suspense. The assistant first planned `force-dynamic` pages, which that mode forbids; I removed the two flags rather than restructure every page.
2. **Dependency conflict.** Installing Vitest failed on a peer conflict with `@types/node@20`. Instead of `--force`, I bumped `@types/node` to `^24` to match the Node in use.
3. **Concurrency test.** The plan promised a "two sign-ups for the last seat" race test. With a synchronous driver in one process that test cannot interleave and would always pass, proving nothing. I first replaced it with invariant tests plus mutation checks, then added a real multi-process test (separate Node processes on one DB file) and mutation-checked that too.

Checked myself rather than trusting: the HTTP error paths with `curl` (duplicate, bad JSON, 404, cancel and promote) and the full sign-up, waitlist and cancel flow in a browser.

## Part 1

See [ANSWERS.md](./ANSWERS.md).
