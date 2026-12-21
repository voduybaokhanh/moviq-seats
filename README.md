# Seats

Small event sign-up app: organizers create events with limited capacity, attendees sign up, extra attendees join a waitlist, and a cancellation (or a capacity increase) promotes the first people waiting and emails them.

## Run it

Needs Node 20.9+ (developed on Node 24).

```bash
npm install
npm run seed   # optional: 3 demo events (safe to re-run, skips if events exist)
npm run dev    # http://localhost:3000
npm test       # 114 tests
```

Configuration, all optional:

| Variable             | Default                      | Purpose                                                                                                                           |
| -------------------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `SEATS_DB_PATH`      | `data/seats.db`              | SQLite file, created on first start                                                                                               |
| `APP_URL`            | `http://localhost:3000`      | Base URL put in email links                                                                                                       |
| `SMTP_URL`           | unset                        | e.g. `smtps://user:pass@smtp.example.com`. Unset: emails are printed to the server console instead of sent                        |
| `MAIL_FROM`          | `Seats <no-reply@localhost>` | Sender of real emails                                                                                                             |
| `TRUSTED_PROXY_HOPS` | `0`                          | How many reverse proxies sit in front of the app. `0`: `X-Forwarded-For` is ignored and every client shares one rate-limit bucket |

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
  E -- Yes --> F[Promote the first people in line and queue their emails]
  E -- No --> G{Start time changed?}
  F --> G
  G -- Yes --> H[Queue a new-time email for everyone else signed up]
  G -- No --> I[Done]
  H --> I
```

```mermaid
flowchart TD
  A[Someone signs up with an email] --> B[Send that address only a confirmation mail]
  B --> C{Owner presses Confirm on the spot page?}
  C -- No --> D[No other mail: no seat-opened, time-change or cancelled-event emails]
  C -- Yes --> E[Seat-opened, time-change and cancelled-event emails are sent]
```

```mermaid
sequenceDiagram
  participant Attendee
  participant App
  participant DB as SQLite
  participant Mail
  Attendee->>App: cancel (private link)
  App->>DB: one transaction: delete spot, promote first waitlisted, queue their email
  DB-->>App: committed
  App-->>Attendee: done
  App--)Mail: send queued emails (after the request, and every 30 s for retries)
```

```mermaid
stateDiagram-v2
  [*] --> Pending: queued in the same transaction as the change
  Pending --> Sent: mail server accepts it
  Pending --> Pending: send fails, retry after 1, 5, 30 or 120 minutes (same Message-ID)
  Pending --> Failed: 5th attempt fails
  Sent --> [*]: deleted after 7 days
  Failed --> [*]: deleted after 30 days
```

Sign-up, cancel and organizer changes each run inside one `BEGIN IMMEDIATE` transaction, so the capacity check and the write cannot be interleaved by another writer. Emails are written to an `outbox` table in that same transaction: a change and its emails commit or roll back together, and a crash cannot lose a queued email.

Layers: route handlers (`app/api`) validate and delegate to `lib/seats/service.ts`, the only code that touches the event tables. Server-rendered pages call the same service directly. Mail goes through `lib/mail` (a `Mailer` interface, templates, the outbox), rate limiting through `lib/rate-limit.ts`. `instrumentation.ts` starts a 30-second timer that retries mail that failed earlier.

API (all responses are `{ data }` or `{ error: { code, message } }`):

| Method               | Path                                 | Purpose                                                                                                        |
| -------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| GET / POST           | `/api/events`                        | list (`?page=&pageSize=`, default 10, max 50) / create (optional `organizerEmail`; returns `manageToken` once) |
| GET                  | `/api/events/:id`                    | event, attendees, waitlist (names only)                                                                        |
| POST                 | `/api/events/:id/registrations`      | sign up, returns `cancelToken`                                                                                 |
| POST                 | `/api/events/:id/resend-link`        | email a registered person their link; always 202, whatever the email                                           |
| POST                 | `/api/events/:id/resend-manage-link` | email the organizer the manage link; always 202, whatever the email                                            |
| GET / DELETE         | `/api/registrations/:token`          | my status / cancel                                                                                             |
| POST                 | `/api/registrations/:token/verify`   | confirm the email address (POST only: opening a link must not confirm anything)                                |
| GET / PATCH / DELETE | `/api/manage/:token`                 | organizer: view with emails / edit title, time, capacity / delete event                                        |

Errors: `400 VALIDATION`, `404 *_NOT_FOUND`, `409 ALREADY_REGISTERED | EVENT_STARTED`, `429 RATE_LIMITED` (with `Retry-After`), `503 BUSY`, `500 INTERNAL`.

## Assumptions

- **No accounts.** Two secret links stand in for login. An attendee's `/r/<token>` shows their status and is the only way to cancel. An organizer's `/manage/<token>` is shown right after creating the event and is the only way to edit or delete it. Anyone holding a link can use it.
- Lost attendee link: `Lost your link?` on the event page emails it to the address that signed up. Lost organizer link: recoverable only if the organizer gave an email when creating the event (optional); otherwise it is gone.
- **Double opt-in.** Signing up sends that address one confirmation mail and nothing else. Until its owner presses Confirm on the spot page, the address gets no seat-opened, time-change or cancelled-event emails, and the spot page says so. Asking for the link again repeats the confirmation mail. Someone who types another person's address therefore costs that person at most a few confirmation mails (limited to 5 per hour per address). Unconfirmed sign-ups still hold their seat and do not expire; the organizer sees an "unconfirmed" label next to them. Registrations that existed before this feature count as confirmed.
- Emails are never shown publicly (only names; organizers see emails), and are compared case-insensitively. One spot per email per event.
- Sign-ups close when the event starts. Cancelling stays possible.
- Someone who cancels and signs up again goes to the back of the waitlist.
- Lowering capacity below the confirmed headcount is refused; nobody is evicted. Raising it promotes the waitlist in sign-up order.
- Everyone signed up (including the waitlist) is emailed when an event moves to a new time or is deleted. Title and capacity changes are not announced.
- Times are stored in UTC and shown in the viewer's time zone (the server-rendered HTML says "UTC" until the browser takes over). Emails always show UTC. Capacity is 1 to 10,000.
- The event list shows upcoming events first (soonest on top), then past events, 10 per page.
- Rate limits per client IP: 10 sign-ups per 10 minutes, 10 events per hour, 3 link requests per 10 minutes (attendee and organizer links counted separately), plus 3 link requests per hour per email address.

## Key decisions and trade-offs

- **SQLite via `better-sqlite3`** instead of Postgres: one-command setup, no Docker, and transactions are enough for correctness here. Trade-off: single node only; moving to Postgres would use `SELECT ... FOR UPDATE` on the event row for the same guarantee.
- **Waitlist order = registration id** (monotonic), so there is no separate position column to keep in sync. Position is computed on read.
- **Service takes the DB, a clock and hooks as arguments**, so tests run on an in-memory DB with a fixed time and a spy instead of a mail server.
- **Transactional outbox for email.** Queuing happens inside the transaction of the change; sending happens afterwards with retries and backoff. Delivery is at least once: if the process dies after the mail server accepted a mail but before the row is marked sent, that mail is sent again. Every mail carries a `Message-ID` fixed per outbox row (`<outbox-<id>@seats.local>`), so a resend is recognisable as a duplicate by mail systems and clients; SMTP itself offers no exactly-once guarantee. A row being sent is leased for 5 minutes so two processes do not send it twice. Old rows are deleted because their bodies contain secret links.
- **Rate limiter lives in SQLite** (fixed window), so several processes on one DB share it, with no extra service. Trade-off: fixed windows allow a short burst at a window edge.
- **`X-Forwarded-For` is trusted only for the configured number of proxy hops** (`TRUSTED_PROXY_HOPS`), counted from the right, where proxies append. The default trusts nothing, which is safe but means all clients share one limit until the setting is made.
- **Dropped the scaffold's `cacheComponents` flags** from `next.config.ts`: they require a Suspense boundary around every DB read, extra complexity for no benefit in this app.

## Tests and why these

`tests/service.test.ts` covers the logic where bugs would hurt: capacity is never exceeded, waitlist order is FIFO (also after a waitlisted person leaves), cancelling a waitlisted person promotes nobody, duplicate emails, validation, closed sign-ups, email and tokens never in the public view, resend-link (own link only, silent for unknown emails), organizer edit (capacity up promotes in order, capacity down refused, partial updates, organizer email cannot be changed), delete (cascade), change notices (everyone told once, nothing when only the title changes, a promoted person is not mailed twice), and pagination (no event lost or repeated across pages). A hook that throws rolls the whole change back.

`tests/concurrency.test.ts` starts 10 separate Node processes that sign up at once against one DB file with capacity 3 and expects exactly 3 confirmed and 7 waitlisted. With `signUp` switched to a plain (non-`IMMEDIATE`) transaction it failed with `SQLITE_BUSY` in 2 of 3 runs, so it detects a missing lock but is not guaranteed to fail every time.

`tests/api.test.ts` calls the route handlers directly: error to HTTP status mapping, invalid JSON, `503 BUSY` (a real second connection holds the lock), a generic 500 that leaks nothing, `429` with `Retry-After` for one IP without affecting another, identical `202` for known and unknown emails (attendee and organizer), manage-token access and pagination parameters.

`tests/outbox.test.ts` covers queuing and rollback, retries with the exact backoff, giving up after 5 attempts, storing only an error code, no double send when two drains overlap, a crashed sender's lease expiring, and purging old rows. `tests/smtp.test.ts` runs a real SMTP server on localhost (`smtp-server`) and sends through nodemailer, so the actual SMTP protocol is exercised: sender, recipient, subject, body and Message-ID arrive, and a mail queued while the server is down is delivered once, with the same Message-ID, after it comes back. `tests/mail-flow.test.ts` checks through the real wiring that a cancel or link request leaves the right mail in the outbox.

`tests/components.test.tsx` renders the React components with Testing Library: the two-step cancel, the email request forms (including the rate-limit message), the edit form sending only changed fields, the create form leaving out an empty organizer email, and `LocalTime` in the browser versus on the server.

`tests/rate-limit.test.ts` (including that a forged `X-Forwarded-For` entry is ignored), `tests/migrations.test.ts` (upgrading real v1 and v2 schemas), `tests/mailer.test.ts`, `tests/templates.test.ts` and `tests/reads.test.ts` (reads are not blocked by a writer; `getEvent` uses one snapshot) cover the supporting pieces.

I checked these tests catch real bugs by breaking the code on purpose (no promotion, no capacity guard, no lease on outbox rows, flat retry backoff, the hook running after the commit instead of inside it, a mail sent to anyone instead of the organizer, taking the forgeable leftmost proxy entry, a missing confirm step in the cancel button, and others): each time at least one test failed.

There is no CI. Before submitting I ran `npm run lint`, `npm test` and `npm run build` locally and from a fresh clone. The UI was also checked by hand in a browser at 320px and desktop width. The SMTP transport is tested against a local SMTP server but never against a real provider (no credentials, no TLS or authentication exercised); in my manual runs emails were printed by the console mailer.

## Not done / next with more time

- Expiring unconfirmed sign-ups so they stop holding seats, and bounce handling.
- Organizer accounts with login instead of secret links.
- Exactly-once email delivery: not achievable over plain SMTP; the stable Message-ID only helps receivers drop duplicates. A provider API with an idempotency key would.
- Announcing title or capacity changes to attendees.
- A smoke test against a real provider (STARTTLS, authentication) in a staging environment.

## Time spent

About 1 hour 45 minutes in total (started coding at 9:45, last commit at 11:29, same day).

- The requested scope (create an event, event page, sign-up with waitlist, cancel with promotion, tests, README) was working about 40 minutes in, at roughly 10:25.
- The rest went on extras that the brief did not ask for: email on promotion and the other notices, resend-link, rate limiting, organizer edit and delete, pagination, a retrying email outbox, email confirmation, and the extra tests and README sections for them. Those are listed under "Assumptions" and "Key decisions" so they can be ignored when judging the core.

## AI usage notes

I used Claude Code throughout. Moments where I changed what it produced:

1. **Scaffold config.** `create-next-app` enabled `cacheComponents`, which makes every page that reads the DB need Suspense. The assistant first planned `force-dynamic` pages, which that mode forbids; I removed the two flags rather than restructure every page.
2. **Dependency conflict.** Installing Vitest failed on a peer conflict with `@types/node@20`. Instead of `--force`, I bumped `@types/node` to `^24` to match the Node in use.
3. **Concurrency test.** The plan promised a "two sign-ups for the last seat" race test. With a synchronous driver in one process that test cannot interleave and would always pass, proving nothing. I first replaced it with invariant tests plus mutation checks, then added a real multi-process test (separate Node processes on one DB file) and mutation-checked that too.
4. **Time zone bug.** The first `LocalTime` used `suppressHydrationWarning`, which only silences the warning and leaves the server's text in place. It looked right on my machine because server and browser share a time zone. Running the server with `TZ=UTC` showed 3:12 AM instead of 10:12 AM; the fix renders a labelled UTC time on the server and switches to the browser's time with `useSyncExternalStore`.
5. **Email design.** The first version sent mail in the background after the commit. That can lose an email if the process dies in between, and a mail failure could not be retried. I replaced it with an outbox written inside the transaction, which also meant moving the hooks inside the transaction and changing the test "a throwing hook does not fail the cancel" into "a throwing hook rolls the cancel back".
6. **Tests that passed on the first run.** The component tests were green immediately, which proves little, so I broke four components on purpose (no confirm step, always sending a field, sending an empty email, always showing UTC) and confirmed each break turned a test red.

7. **"Exactly-once" mail.** My own to-do list said exactly-once delivery was blocked only on a provider key. That was wrong: plain SMTP cannot promise it, so I did the part that is achievable (a stable Message-ID per mail) and documented the limit instead of claiming it.

Checked myself rather than trusting: the HTTP error paths with `curl`, the full sign-up, waitlist, cancel and organizer flows in a browser (including an upgrade of an existing v1 database, the emails printed after a capacity increase, and creating an event with an organizer email), and the pages at 320px.

## Part 1

See [ANSWERS.md](./ANSWERS.md).
