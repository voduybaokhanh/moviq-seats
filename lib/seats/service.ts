import { randomBytes, randomUUID } from "node:crypto";
import type { z } from "zod";
import type { Db } from "../db";
import { AppError } from "../errors";
import {
  createEventSchema,
  listEventsSchema,
  resendLinkSchema,
  signUpSchema,
  updateEventSchema,
  type CreateEventInput,
  type SignUpInput,
} from "./schemas";
import type {
  Attendee,
  CancelResult,
  CreatedEvent,
  DeleteEventResult,
  EventDetail,
  EventPage,
  EventSummary,
  ManagedAttendee,
  ManagedEvent,
  MyRegistration,
  PromotedAttendee,
  RegistrationStatus,
  SeatsHooks,
  SignUpResult,
  UpdateEventResult,
} from "./types";

interface EventRow {
  id: string;
  title: string;
  starts_at: string;
  capacity: number;
  confirmed_count: number;
  waitlist_count: number;
}

interface RegistrationRow {
  id: number;
  event_id: string;
  name: string;
  status: RegistrationStatus;
  cancel_token: string;
  email_verified_at: string | null;
}

type PromotedRow = PromotedAttendee & { emailVerified: boolean };

const EVENT_WITH_COUNTS = `
  SELECT e.id, e.title, e.starts_at, e.capacity,
    COALESCE(SUM(r.status = 'confirmed'), 0)  AS confirmed_count,
    COALESCE(SUM(r.status = 'waitlisted'), 0) AS waitlist_count
  FROM events e
  LEFT JOIN registrations r ON r.event_id = e.id
`;

function toSummary(row: EventRow): EventSummary {
  return {
    id: row.id,
    title: row.title,
    startsAt: row.starts_at,
    capacity: row.capacity,
    confirmedCount: row.confirmed_count,
    waitlistCount: row.waitlist_count,
    seatsLeft: Math.max(0, row.capacity - row.confirmed_count),
  };
}

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new AppError(
      "VALIDATION",
      result.error.issues.map((i) => i.message).join("; "),
    );
  }
  return result.data;
}

// `now` is injected so tests do not depend on the wall clock.
export function createSeatsService(
  db: Db,
  now: () => Date = () => new Date(),
  hooks: SeatsHooks = {},
) {
  function findEvent(id: string): EventRow {
    const row = db
      .prepare(`${EVENT_WITH_COUNTS} WHERE e.id = ? GROUP BY e.id`)
      .get(id) as EventRow | undefined;
    if (!row) throw new AppError("EVENT_NOT_FOUND", "Event not found");
    return row;
  }

  function waitlistPosition(reg: RegistrationRow): number | null {
    if (reg.status !== "waitlisted") return null;
    const { ahead } = db
      .prepare(
        "SELECT COUNT(*) AS ahead FROM registrations WHERE event_id = ? AND status = 'waitlisted' AND id < ?",
      )
      .get(reg.event_id, reg.id) as { ahead: number };
    return ahead + 1;
  }

  function findRegistrationByToken(token: string): RegistrationRow {
    const reg = db
      .prepare(
        "SELECT id, event_id, name, status, cancel_token, email_verified_at FROM registrations WHERE cancel_token = ?",
      )
      .get(token) as RegistrationRow | undefined;
    if (!reg)
      throw new AppError("REGISTRATION_NOT_FOUND", "Registration not found");
    return reg;
  }

  // Moves the first `slots` waitlisted people (sign-up order) to confirmed.
  // Must run inside the caller's write transaction.
  function promoteFromWaitlist(eventId: string, slots: number): PromotedRow[] {
    if (slots <= 0) return [];
    const rows = db
      .prepare(
        "SELECT id, name, email, cancel_token, email_verified_at FROM registrations WHERE event_id = ? AND status = 'waitlisted' ORDER BY id LIMIT ?",
      )
      .all(eventId, slots) as {
      id: number;
      name: string;
      email: string;
      cancel_token: string;
      email_verified_at: string | null;
    }[];
    const mark = db.prepare(
      "UPDATE registrations SET status = 'confirmed' WHERE id = ?",
    );
    for (const r of rows) mark.run(r.id);
    if (rows.length === 0) return [];
    const event = findEvent(eventId);
    return rows.map((r) => ({
      name: r.name,
      email: r.email,
      cancelToken: r.cancel_token,
      eventId,
      eventTitle: event.title,
      eventStartsAt: event.starts_at,
      emailVerified: r.email_verified_at !== null,
    }));
  }

  // Runs inside the caller's write transaction (see SeatsHooks).
  // Unconfirmed addresses get no mail: they may belong to someone who never signed up.
  function notifyPromoted(promoted: PromotedRow[]): void {
    for (const { emailVerified, ...contact } of promoted) {
      if (emailVerified) hooks.onPromoted?.(contact);
    }
  }

  function verifiedRegistrationsOf(eventId: string) {
    return db
      .prepare(
        "SELECT name, email, cancel_token FROM registrations WHERE event_id = ? AND email_verified_at IS NOT NULL ORDER BY id",
      )
      .all(eventId) as { name: string; email: string; cancel_token: string }[];
  }

  function findEventByManageToken(token: string): EventRow {
    const row = db
      .prepare(`${EVENT_WITH_COUNTS} WHERE e.manage_token = ? GROUP BY e.id`)
      .get(token) as EventRow | undefined;
    if (!row) throw new AppError("EVENT_NOT_FOUND", "Event not found");
    return row;
  }

  function toMyRegistration(reg: RegistrationRow): MyRegistration {
    const event = findEvent(reg.event_id);
    return {
      eventId: event.id,
      eventTitle: event.title,
      eventStartsAt: event.starts_at,
      name: reg.name,
      status: reg.status,
      waitlistPosition: waitlistPosition(reg),
      emailVerified: reg.email_verified_at !== null,
    };
  }

  return {
    createEvent(input: unknown): CreatedEvent {
      const data: CreateEventInput = parse(createEventSchema, input);
      if (new Date(data.startsAt) <= now()) {
        throw new AppError("VALIDATION", "Event must start in the future");
      }
      const id = randomUUID();
      // starts_at is normalised so string comparison in SQL (listEvents ordering) matches time order.
      const startsAt = new Date(data.startsAt).toISOString();
      const manageToken = randomBytes(24).toString("base64url");
      return db
        .transaction((): CreatedEvent => {
          db.prepare(
            "INSERT INTO events (id, title, starts_at, capacity, created_at, manage_token, organizer_email) VALUES (?, ?, ?, ?, ?, ?, ?)",
          ).run(
            id,
            data.title,
            startsAt,
            data.capacity,
            now().toISOString(),
            manageToken,
            data.organizerEmail ?? null,
          );
          if (data.organizerEmail) {
            hooks.onOrganizerLink?.({
              email: data.organizerEmail,
              eventId: id,
              eventTitle: data.title,
              eventStartsAt: startsAt,
              manageToken,
            });
          }
          return { ...toSummary(findEvent(id)), manageToken };
        })
        .immediate();
    },

    // Same silence as requestLink: a known event always "succeeds", so the response does not
    // reveal whether an organizer email is on file or what it is.
    requestManageLink(eventId: string, input: unknown): void {
      const { email } = parse(resendLinkSchema, input);
      db.transaction(() => {
        const event = db
          .prepare(
            "SELECT title, starts_at, manage_token, organizer_email FROM events WHERE id = ?",
          )
          .get(eventId) as
          | {
              title: string;
              starts_at: string;
              manage_token: string;
              organizer_email: string | null;
            }
          | undefined;
        if (!event) throw new AppError("EVENT_NOT_FOUND", "Event not found");
        if (event.organizer_email !== email) return;
        hooks.onOrganizerLink?.({
          email,
          eventId,
          eventTitle: event.title,
          eventStartsAt: event.starts_at,
          manageToken: event.manage_token,
        });
      }).immediate();
    },

    // Organizer view of the event, located by the secret manage token.
    getManagedEvent(manageToken: string): ManagedEvent {
      return db.transaction((): ManagedEvent => {
        const event = findEventByManageToken(manageToken);
        const regs = db
          .prepare(
            "SELECT name, email, status, email_verified_at FROM registrations WHERE event_id = ? ORDER BY id",
          )
          .all(event.id) as {
          name: string;
          email: string;
          status: RegistrationStatus;
          email_verified_at: string | null;
        }[];
        const attendees: ManagedAttendee[] = [];
        const waitlist: ManagedAttendee[] = [];
        for (const r of regs) {
          const who = {
            name: r.name,
            email: r.email,
            emailVerified: r.email_verified_at !== null,
          };
          if (r.status === "confirmed") {
            attendees.push({ ...who, waitlistPosition: null });
          } else {
            waitlist.push({ ...who, waitlistPosition: waitlist.length + 1 });
          }
        }
        return { ...toSummary(event), attendees, waitlist };
      })();
    },

    // Registrations go with the event (ON DELETE CASCADE), so every attendee link stops working.
    deleteEvent(manageToken: string): DeleteEventResult {
      return db
        .transaction((): DeleteEventResult => {
          const event = findEventByManageToken(manageToken);
          // Read before deleting: the cascade removes these rows.
          for (const r of verifiedRegistrationsOf(event.id)) {
            hooks.onEventDeleted?.({
              name: r.name,
              email: r.email,
              eventTitle: event.title,
              eventStartsAt: event.starts_at,
            });
          }
          db.prepare("DELETE FROM events WHERE id = ?").run(event.id);
          return {
            removedRegistrations: event.confirmed_count + event.waitlist_count,
          };
        })
        .immediate();
    },

    // Raising the capacity immediately moves people off the waitlist (first come first
    // served); lowering it below the confirmed headcount is refused rather than evicting anyone.
    updateEvent(manageToken: string, input: unknown): UpdateEventResult {
      const data = parse(updateEventSchema, input);
      const { eventId, promoted } = db
        .transaction(() => {
          const event = findEventByManageToken(manageToken);
          const capacity = data.capacity ?? event.capacity;
          if (capacity < event.confirmed_count) {
            throw new AppError(
              "VALIDATION",
              `Capacity cannot be lower than the ${event.confirmed_count} people already confirmed`,
            );
          }
          if (data.startsAt !== undefined && new Date(data.startsAt) <= now()) {
            throw new AppError("VALIDATION", "Event must start in the future");
          }
          db.prepare(
            "UPDATE events SET title = ?, starts_at = ?, capacity = ? WHERE id = ?",
          ).run(
            data.title ?? event.title,
            data.startsAt === undefined
              ? event.starts_at
              : new Date(data.startsAt).toISOString(),
            capacity,
            event.id,
          );
          const title = data.title ?? event.title;
          const startsAt =
            data.startsAt === undefined
              ? event.starts_at
              : new Date(data.startsAt).toISOString();
          const promoted = promoteFromWaitlist(
            event.id,
            capacity - event.confirmed_count,
          );
          notifyPromoted(promoted);
          if (startsAt !== event.starts_at) {
            // People promoted just now already got a mail that shows the new time.
            const alreadyTold = new Set(promoted.map((p) => p.email));
            for (const r of verifiedRegistrationsOf(event.id)) {
              if (alreadyTold.has(r.email)) continue;
              hooks.onRescheduled?.({
                name: r.name,
                email: r.email,
                cancelToken: r.cancel_token,
                eventId: event.id,
                eventTitle: title,
                eventStartsAt: startsAt,
                previousStartsAt: event.starts_at,
              });
            }
          }
          return { eventId: event.id, promoted };
        })
        .immediate();
      return {
        ...toSummary(findEvent(eventId)),
        promotedCount: promoted.length,
      };
    },

    // Upcoming events first (soonest on top), then past ones (most recent first).
    listEvents(input: unknown = {}): EventPage {
      const { page, pageSize } = parse(listEventsSchema, input);
      return db.transaction((): EventPage => {
        const rows = db
          .prepare(
            `${EVENT_WITH_COUNTS} GROUP BY e.id
             ORDER BY e.starts_at < @now,
                      CASE WHEN e.starts_at >= @now THEN e.starts_at END ASC,
                      e.starts_at DESC,
                      e.id
             LIMIT @limit OFFSET @offset`,
          )
          .all({
            now: now().toISOString(),
            limit: pageSize,
            offset: (page - 1) * pageSize,
          }) as EventRow[];
        const { total } = db
          .prepare("SELECT COUNT(*) AS total FROM events")
          .get() as {
          total: number;
        };
        return { items: rows.map(toSummary), total, page, pageSize };
      })();
    },

    // One read transaction = one snapshot, so the counts and the lists always agree
    // even when another process writes in between the two queries.
    getEvent(id: string): EventDetail {
      return db.transaction((): EventDetail => {
        const summary = toSummary(findEvent(id));
        const regs = db
          .prepare(
            "SELECT id, name, status FROM registrations WHERE event_id = ? ORDER BY id",
          )
          .all(id) as Pick<RegistrationRow, "id" | "name" | "status">[];
        const attendees: Attendee[] = [];
        const waitlist: Attendee[] = [];
        for (const r of regs) {
          if (r.status === "confirmed")
            attendees.push({ name: r.name, waitlistPosition: null });
          else
            waitlist.push({
              name: r.name,
              waitlistPosition: waitlist.length + 1,
            });
        }
        return { ...summary, attendees, waitlist };
      })();
    },

    // BEGIN IMMEDIATE takes the write lock before the capacity check, so two
    // sign-ups for the last seat cannot both read "1 seat left".
    signUp(eventId: string, input: unknown): SignUpResult {
      const data: SignUpInput = parse(signUpSchema, input);
      return db
        .transaction((): SignUpResult => {
          const event = findEvent(eventId);
          if (new Date(event.starts_at) <= now()) {
            throw new AppError(
              "EVENT_STARTED",
              "Sign-ups are closed: the event has already started",
            );
          }
          const existing = db
            .prepare(
              "SELECT 1 FROM registrations WHERE event_id = ? AND email = ?",
            )
            .get(eventId, data.email);
          if (existing) {
            throw new AppError(
              "ALREADY_REGISTERED",
              "This email is already registered for the event",
            );
          }
          const status: RegistrationStatus =
            event.confirmed_count < event.capacity ? "confirmed" : "waitlisted";
          const cancelToken = randomBytes(24).toString("base64url");
          const info = db
            .prepare(
              "INSERT INTO registrations (event_id, name, email, status, cancel_token, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            )
            .run(
              eventId,
              data.name,
              data.email,
              status,
              cancelToken,
              now().toISOString(),
            );
          const reg: RegistrationRow = {
            id: Number(info.lastInsertRowid),
            event_id: eventId,
            name: data.name,
            status,
            cancel_token: cancelToken,
            email_verified_at: null,
          };
          // The only mail this address gets until its owner confirms it.
          hooks.onVerifyEmail?.({
            name: data.name,
            email: data.email,
            cancelToken,
            eventId,
            eventTitle: event.title,
            eventStartsAt: event.starts_at,
          });
          return { ...toMyRegistration(reg), cancelToken };
        })
        .immediate();
    },

    // Idempotent: confirming twice keeps the first confirmation time.
    verifyEmail(token: string): MyRegistration {
      return db
        .transaction((): MyRegistration => {
          const reg = findRegistrationByToken(token);
          if (reg.email_verified_at === null) {
            db.prepare(
              "UPDATE registrations SET email_verified_at = ? WHERE id = ?",
            ).run(now().toISOString(), reg.id);
          }
          return toMyRegistration(findRegistrationByToken(token));
        })
        .immediate();
    },

    getRegistration(token: string): MyRegistration {
      return toMyRegistration(findRegistrationByToken(token));
    },

    // Always succeeds for a known event, whether or not the email is registered,
    // so the response cannot be used to find out who signed up.
    requestLink(eventId: string, input: unknown): void {
      const { email } = parse(resendLinkSchema, input);
      db.transaction(() => {
        const event = findEvent(eventId);
        const reg = db
          .prepare(
            "SELECT name, status, cancel_token, email_verified_at FROM registrations WHERE event_id = ? AND email = ?",
          )
          .get(eventId, email) as
          | {
              name: string;
              status: RegistrationStatus;
              cancel_token: string;
              email_verified_at: string | null;
            }
          | undefined;
        if (!reg) return;
        if (reg.email_verified_at === null) {
          // Still unconfirmed: asking for the link repeats the confirmation mail, nothing more.
          hooks.onVerifyEmail?.({
            name: reg.name,
            email,
            cancelToken: reg.cancel_token,
            eventId,
            eventTitle: event.title,
            eventStartsAt: event.starts_at,
          });
          return;
        }
        hooks.onLinkRequested?.({
          name: reg.name,
          email,
          status: reg.status,
          cancelToken: reg.cancel_token,
          eventId,
          eventTitle: event.title,
          eventStartsAt: event.starts_at,
        });
      }).immediate();
    },

    // Delete + promote happen in one transaction, so a seat is never freed
    // without the first waitlisted person taking it.
    cancel(token: string): CancelResult {
      const promoted = db
        .transaction((): PromotedRow[] => {
          const reg = findRegistrationByToken(token);
          db.prepare("DELETE FROM registrations WHERE id = ?").run(reg.id);
          const promoted =
            reg.status === "confirmed"
              ? promoteFromWaitlist(reg.event_id, 1)
              : [];
          notifyPromoted(promoted);
          return promoted;
        })
        .immediate();
      return { promotedName: promoted[0]?.name ?? null };
    },
  };
}

export type SeatsService = ReturnType<typeof createSeatsService>;
