# Seats

Small event sign-up app: organizers create events with limited capacity, attendees sign up, extra attendees join a waitlist, and a cancellation (or a capacity increase) promotes the first people waiting and emails them.

## Run it

Needs Node 20.9+ (developed on Node 24).

```bash
npm install
npm run seed   # optional: 3 demo events (safe to re-run, skips if events exist)
npm run dev    # http://localhost:3000
npm test       # 59 tests
```

Configuration, all optional:

| Variable        | Default                 | Purpose                                                                         |
| --------------- | ----------------------- | ------------------------------------------------------------------------------- |
| `SEATS_DB_PATH` | `data/seats.db`         | SQLite file, created on first start                                             |
| `APP_URL`       | `http://localhost:3000` | Base URL put in email links                                                     |
| `SMTP_URL`      | unset                   | e.g. `smtps://user:pass@smtp.example.com`. Unset: emails are printed to the server console instead of sent |
| `MAIL_FROM`     | `Seats <no-reply@localhost>` | Sender of real emails                                                      |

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
  Waitlisted --> Confirmed: a seat frees up and they are first in line
  Confirmed --> [*]: cancels, first waitlisted person is promoted
  Waitlisted --> [*]: cancels, nobody is promoted
```

```mermaid
flowchart TD
  A[Organizer saves changes with the manage link] --> B{New capacity below the confirmed headcount?}
  B -- Yes --> X[Reject, nobody is removed]
  B -- No --> C{New start time in the past?}
  C -- Yes --> Y[Reject]
  C -- No --> D[Save changes]
  D --> E{More seats than confirmed people, and a waitlist?}
  E -- Yes --> F[Promote the first people in line]
  E -- No --> G[Done]
  F --> H[Email each promoted person after the save is committed]
```

```mermaid
sequenceDiagram
  participant Attendee
  participant App
  participant DB as SQLite
  participant Mail
  Attendee->>App: cancel (private link)
  App->>DB: one transaction: delete spot, promote first waitlisted
  DB-->>App: committed
  App-->>Attendee: done
  App--)Mail: email the promoted person (background, failures only logged)
```

Sign-up, cancel and organizer edits each run inside one `BEGIN IMMEDIATE` transaction, so the capacity check and the write cannot be interleaved by another writer. Emails are sent only after the commit and never block or fail the request.

Layers: route handlers (`app/api`) validate and delegate to `lib/seats/service.ts`, the only code that touches the event tables. Server-rendered pages call the same service directly. Email goes through a `Mailer` interface (`lib/mail`), rate limiting through `lib/rate-limit.ts`.

API (all responses are `{ data }` or `{ error: { code, message } }`):

| Method                | Path                            | Purpose                                                                  |
| --------------------- | ------------------------------- | ------------------------------------------------------------------------ |
| GET / POST            | `/api/events`                   | list (`?page=&pageSize=`, default 10, max 50) / create (returns `manageToken` once) |
| GET                   | `/api/events/:id`               | event, attendees, waitlist (names only)                                  |
| POST                  | `/api/events/:id/registrations` | sign up, returns `cancelToken`                                           |
| POST                  | `/api/events/:id/resend-link`   | email the registered person their link; always 202, whatever the email   |
| GET / DELETE          | `/api/registrations/:token`     | my status / cancel                                                       |
| GET / PATCH / DELETE  | `/api/manage/:token`            | organizer: view with emails / edit title, time, capacity / delete event  |

Errors: `400 VALIDATION`, `404 *_NOT_FOUND`, `409 ALREADY_REGISTERED | EVENT_STARTED`, `429 RATE_LIMITED` (with `Retry-After`), `503 BUSY`, `500 INTERNAL`.

## Assumptions

- **No accounts.** Two secret links stand in for login. An attendee's `/r/<token>` shows their status and is the only way to cancel. An organizer's `/manage/<token>` is shown right after creating the event and is the only way to edit or delete it. Anyone holding a link can use it.
- Lost attendee link: `Lost your link?` on the event page emails it to the address that signed up. **A lost organizer link cannot be recovered** (the organizer gives no email).
- Emails are never shown publicly (only names; organizers see emails), and are compared case-insensitively. One spot per email per event.
- Sign-ups close when the event starts. Cancelling stays possible.
- Someone who cancels and signs up again goes to the back of the waitlist.
- Lowering capacity below the confirmed headcount is refused; nobody is evicted. Raising it promotes the waitlist in sign-up order.
- Deleting an event removes every registration and does not notify attendees. Changing an event's time does not notify them either.
- Times are stored in UTC and shown in the viewer's time zone (the server-rendered HTML says "UTC" until the browser takes over). Emails always show UTC. Capacity is 1 to 10,000.
- The event list shows upcoming events first (soonest on top), then past events, 10 per page.
- Rate limits per client IP: 10 sign-ups per 10 minutes, 10 events per hour, 3 link requests per 10 minutes, plus 3 link requests per hour per email address.

## Key decisions and trade-offs

- **SQLite via `better-sqlite3`** instead of Postgres: one-command setup, no Docker, and transactions are enough for correctness here. Trade-off: single node only; moving to Postgres would use `SELECT ... FOR UPDATE` on the event row for the same guarantee.
- **Waitlist order = registration id** (monotonic), so there is no separate position column to keep in sync. Position is computed on read.
- **Service takes the DB, a clock and hooks as arguments**, so tests run on an in-memory DB with a fixed time and a spy instead of a mail server.
- **Emails are fire-and-forget after commit.** Simple and never blocks a request, but there is no retry or queue: if the process dies between commit and send, that email is lost (the promoted person still sees the new status on their page).
- **Rate limiter lives in SQLite** (fixed window), so several processes on one DB share it, with no extra service. Trade-off: fixed windows allow a short burst at a window edge.
- **The client IP comes from `X-Forwarded-For`**, which a client can forge unless a reverse proxy in front of the app overwrites it. Run it behind one in production.
- **Dropped the scaffold's `cacheComponents` flags** from `next.config.ts`: they require a Suspense boundary around every DB read, extra complexity for no benefit in this app.

## Tests and why these

`tests/service.test.ts` covers the logic where bugs would hurt: capacity is never exceeded, waitlist order is FIFO (also after a waitlisted person leaves), cancelling a waitlisted person promotes nobody, duplicate emails, validation, closed sign-ups, email and tokens never in the public view, the promotion hook (called with the right person, not called when nobody is promoted, a throwing hook does not fail the cancel), resend-link (own link only, same behaviour for unknown emails), organizer edit (capacity up promotes in order, capacity down refused, partial updates), delete (cascade), pagination (no event lost or repeated across pages).

`tests/concurrency.test.ts` starts 10 separate Node processes that sign up at once against one DB file with capacity 3 and expects exactly 3 confirmed and 7 waitlisted. With `signUp` switched to a plain (non-`IMMEDIATE`) transaction it failed with `SQLITE_BUSY` in 2 of 3 runs, so it detects a missing lock but is not guaranteed to fail every time.

`tests/api.test.ts` calls the route handlers directly: error to HTTP status mapping, invalid JSON, `503 BUSY` (a real second connection holds the lock), a generic 500 that leaks nothing, `429` with `Retry-After` for one IP without affecting another, identical `202` for known and unknown emails, manage-token access and pagination parameters.

`tests/rate-limit.test.ts`, `tests/migrations.test.ts` (upgrading a real v1 schema backfills manage tokens), `tests/mailer.test.ts`, `tests/templates.test.ts` and `tests/reads.test.ts` (reads are not blocked by a writer; `getEvent` uses one snapshot) cover the supporting pieces.

I checked these tests catch real bugs by breaking the code on purpose (removing the promotion, the capacity guard, the route's rate-limit call, the transaction around `getEvent`, the cascade, an off-by-one in paging and in the limiter, and others): each time at least one test failed.

CI (`.github/workflows/ci.yml`) runs lint, tests and build on pushes to `main` and on pull requests. It has not run successfully on GitHub: the runs were rejected because of a billing problem on my GitHub account, so I only verified the same three commands locally and from a fresh clone.

The UI was checked by hand in a browser at 320px and desktop width. There are no automated tests for the React components.

## Not done / next with more time

- Notify attendees when an event is rescheduled or deleted.
- A durable email queue with retries.
- Organizer accounts or an emailed manage link, so a lost organizer link can be recovered.
- Trust only a configured proxy for the client IP; clean up of stale rate-limit rows is opportunistic (when a new window starts).
- Tests for the React components.

## Time spent

TODO: fill in the real hours before submitting.

## AI usage notes

I used Claude Code throughout. Moments where I changed what it produced:

1. **Scaffold config.** `create-next-app` enabled `cacheComponents`, which makes every page that reads the DB need Suspense. The assistant first planned `force-dynamic` pages, which that mode forbids; I removed the two flags rather than restructure every page.
2. **Dependency conflict.** Installing Vitest failed on a peer conflict with `@types/node@20`. Instead of `--force`, I bumped `@types/node` to `^24` to match the Node in use.
3. **Concurrency test.** The plan promised a "two sign-ups for the last seat" race test. With a synchronous driver in one process that test cannot interleave and would always pass, proving nothing. I first replaced it with invariant tests plus mutation checks, then added a real multi-process test (separate Node processes on one DB file) and mutation-checked that too.
4. **Time zone bug.** The first `LocalTime` used `suppressHydrationWarning`, which only silences the warning and leaves the server's text in place. It looked right on my machine because server and browser share a time zone. Running the server with `TZ=UTC` showed 3:12 AM instead of 10:12 AM; the fix renders a labelled UTC time on the server and switches to the browser's time with `useSyncExternalStore`.

Checked myself rather than trusting: the HTTP error paths with `curl`, the full sign-up, waitlist, cancel and organizer-edit flow in a browser (including an upgrade of an existing v1 database and the emails printed after a capacity increase), and the pages at 320px.

## Part 1

See [ANSWERS.md](./ANSWERS.md).
