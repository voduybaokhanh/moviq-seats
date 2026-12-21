import { beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "../lib/db";
import { AppError } from "../lib/errors";
import { createSeatsService, type SeatsService } from "../lib/seats/service";
import type {
  AttendeeContact,
  DeletedNotice,
  LinkRequest,
  OrganizerLink,
  PromotedAttendee,
  RescheduledNotice,
} from "../lib/seats/types";

const NOW = new Date("2027-01-01T00:00:00.000Z");
const STARTS = "2027-02-01T18:00:00.000Z";

let db: Db;
let svc: SeatsService;

beforeEach(() => {
  db = openDb(":memory:");
  svc = createSeatsService(db, () => NOW);
});

const person = (n: number) => ({
  name: `Person ${n}`,
  email: `p${n}@example.com`,
});

// Mail about a spot only goes to addresses whose owner pressed Confirm.
function signUpVerified(
  s: SeatsService,
  eventId: string,
  p: { name: string; email: string },
) {
  const reg = s.signUp(eventId, p);
  s.verifyEmail(reg.cancelToken);
  return reg;
}

function newEvent(capacity: number) {
  return svc.createEvent({ title: "Meetup", startsAt: STARTS, capacity });
}

function expectAppError(fn: () => unknown, code: string) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).code).toBe(code);
    return;
  }
  throw new Error(`expected AppError ${code}, nothing thrown`);
}

describe("sign up", () => {
  it("confirms attendees while seats remain, then waitlists in order", () => {
    const ev = newEvent(2);
    const a = svc.signUp(ev.id, person(1));
    const b = svc.signUp(ev.id, person(2));
    const c = svc.signUp(ev.id, person(3));
    const d = svc.signUp(ev.id, person(4));

    expect([a.status, b.status, c.status, d.status]).toEqual([
      "confirmed",
      "confirmed",
      "waitlisted",
      "waitlisted",
    ]);
    expect([c.waitlistPosition, d.waitlistPosition]).toEqual([1, 2]);
    expect(svc.getEvent(ev.id).seatsLeft).toBe(0);
  });

  it("never confirms more people than capacity", () => {
    const ev = newEvent(3);
    for (let i = 1; i <= 20; i++) svc.signUp(ev.id, person(i));
    const detail = svc.getEvent(ev.id);
    expect(detail.attendees).toHaveLength(3);
    expect(detail.waitlist).toHaveLength(17);
  });

  it("treats the same email as a duplicate regardless of case", () => {
    const ev = newEvent(5);
    svc.signUp(ev.id, { name: "A", email: "Dup@Example.com" });
    expectAppError(
      () => svc.signUp(ev.id, { name: "B", email: "dup@example.COM" }),
      "ALREADY_REGISTERED",
    );
  });

  it("rejects bad input and unknown events", () => {
    const ev = newEvent(1);
    expectAppError(
      () => svc.signUp(ev.id, { name: "  ", email: "a@b.co" }),
      "VALIDATION",
    );
    expectAppError(
      () => svc.signUp(ev.id, { name: "A", email: "not-an-email" }),
      "VALIDATION",
    );
    expectAppError(() => svc.signUp("missing", person(1)), "EVENT_NOT_FOUND");
  });

  it("closes sign-ups once the event has started", () => {
    const ev = newEvent(5);
    const late = createSeatsService(
      db,
      () => new Date("2027-02-01T18:00:00.000Z"),
    );
    expectAppError(() => late.signUp(ev.id, person(1)), "EVENT_STARTED");
  });

  it("never exposes email or cancel token in the public event view", () => {
    const ev = newEvent(1);
    svc.signUp(ev.id, person(1));
    expect(JSON.stringify(svc.getEvent(ev.id))).not.toMatch(
      /example\.com|cancel/i,
    );
  });
});

describe("cancel", () => {
  it("promotes the first waitlisted person when a confirmed attendee cancels", () => {
    const ev = newEvent(1);
    const a = svc.signUp(ev.id, person(1));
    const b = svc.signUp(ev.id, person(2));
    svc.signUp(ev.id, person(3));

    const result = svc.cancel(a.cancelToken);

    expect(result.promotedName).toBe("Person 2");
    expect(svc.getRegistration(b.cancelToken).status).toBe("confirmed");
    const detail = svc.getEvent(ev.id);
    expect(detail.attendees.map((x) => x.name)).toEqual(["Person 2"]);
    expect(detail.waitlist.map((x) => [x.name, x.waitlistPosition])).toEqual([
      ["Person 3", 1],
    ]);
  });

  it("promotes in sign-up order even after a waitlisted person leaves", () => {
    const ev = newEvent(1);
    const a = svc.signUp(ev.id, person(1));
    const b = svc.signUp(ev.id, person(2));
    svc.signUp(ev.id, person(3));
    svc.signUp(ev.id, person(4));

    svc.cancel(b.cancelToken); // leaves the waitlist, nobody is promoted
    const result = svc.cancel(a.cancelToken);

    expect(result.promotedName).toBe("Person 3");
  });

  it("does not promote anyone when a waitlisted person cancels", () => {
    const ev = newEvent(1);
    svc.signUp(ev.id, person(1));
    const b = svc.signUp(ev.id, person(2));

    expect(svc.cancel(b.cancelToken).promotedName).toBeNull();
    expect(svc.getEvent(ev.id).attendees).toHaveLength(1);
  });

  it("leaves the seat free when nobody is waiting", () => {
    const ev = newEvent(2);
    const a = svc.signUp(ev.id, person(1));
    svc.cancel(a.cancelToken);
    expect(svc.getEvent(ev.id).seatsLeft).toBe(2);
  });

  it("puts someone who cancels and signs up again at the back of the waitlist", () => {
    const ev = newEvent(1);
    const a = svc.signUp(ev.id, person(1));
    svc.signUp(ev.id, person(2));
    svc.cancel(a.cancelToken);
    const again = svc.signUp(ev.id, person(1));
    expect([again.status, again.waitlistPosition]).toEqual(["waitlisted", 1]);
  });

  it("rejects an unknown token and a token that was already used", () => {
    const ev = newEvent(1);
    const a = svc.signUp(ev.id, person(1));
    svc.cancel(a.cancelToken);
    expectAppError(() => svc.cancel(a.cancelToken), "REGISTRATION_NOT_FOUND");
    expectAppError(() => svc.cancel("nope"), "REGISTRATION_NOT_FOUND");
  });
});

describe("promotion hook", () => {
  function withHook(onPromoted: (p: PromotedAttendee) => void) {
    return createSeatsService(db, () => NOW, { onPromoted });
  }

  it("tells the hook who was promoted, with a token that opens their confirmed spot", () => {
    const promoted: PromotedAttendee[] = [];
    const s = withHook((p) => promoted.push(p));
    const ev = s.createEvent({
      title: "Meetup",
      startsAt: STARTS,
      capacity: 1,
    });
    const a = signUpVerified(s, ev.id, person(1));
    signUpVerified(s, ev.id, person(2));

    s.cancel(a.cancelToken);

    expect(promoted).toHaveLength(1);
    expect(promoted[0]).toMatchObject({
      name: "Person 2",
      email: "p2@example.com",
      eventTitle: "Meetup",
    });
    expect(s.getRegistration(promoted[0].cancelToken).status).toBe("confirmed");
  });

  it("does not call the hook when nobody is promoted", () => {
    const promoted: PromotedAttendee[] = [];
    const s = withHook((p) => promoted.push(p));
    const ev = s.createEvent({
      title: "Meetup",
      startsAt: STARTS,
      capacity: 1,
    });
    const a = signUpVerified(s, ev.id, person(1));
    const b = signUpVerified(s, ev.id, person(2));

    s.cancel(b.cancelToken); // waitlisted person leaves
    s.cancel(a.cancelToken); // nobody left to promote

    expect(promoted).toEqual([]);
  });

  it("rolls the whole cancel back when the hook throws, so a change never exists without its mail", () => {
    const s = withHook(() => {
      throw new Error("outbox write failed");
    });
    const ev = s.createEvent({
      title: "Meetup",
      startsAt: STARTS,
      capacity: 1,
    });
    const a = signUpVerified(s, ev.id, person(1));
    const b = signUpVerified(s, ev.id, person(2));

    expect(() => s.cancel(a.cancelToken)).toThrow("outbox write failed");

    expect(s.getRegistration(a.cancelToken).status).toBe("confirmed");
    expect(s.getRegistration(b.cancelToken).status).toBe("waitlisted");
  });
});

describe("resend link", () => {
  function withLinkHook(onLinkRequested: (r: LinkRequest) => void) {
    return createSeatsService(db, () => NOW, { onLinkRequested });
  }

  it("sends the registered person their own link, matching the email case-insensitively", () => {
    const requests: LinkRequest[] = [];
    const s = withLinkHook((r) => requests.push(r));
    const ev = s.createEvent({
      title: "Meetup",
      startsAt: STARTS,
      capacity: 1,
    });
    const a = signUpVerified(s, ev.id, {
      name: "Ann",
      email: "ann@example.com",
    });

    s.requestLink(ev.id, { email: "ANN@Example.com" });

    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      email: "ann@example.com",
      status: "confirmed",
      cancelToken: a.cancelToken,
    });
  });

  it("does nothing, and does not reveal it, for an email that is not registered", () => {
    const requests: LinkRequest[] = [];
    const s = withLinkHook((r) => requests.push(r));
    const ev = s.createEvent({
      title: "Meetup",
      startsAt: STARTS,
      capacity: 1,
    });

    expect(() =>
      s.requestLink(ev.id, { email: "nobody@example.com" }),
    ).not.toThrow();
    expect(requests).toEqual([]);
  });

  it("only sends a link for the event that was asked about", () => {
    const requests: LinkRequest[] = [];
    const s = withLinkHook((r) => requests.push(r));
    const one = s.createEvent({ title: "One", startsAt: STARTS, capacity: 1 });
    const two = s.createEvent({ title: "Two", startsAt: STARTS, capacity: 1 });
    signUpVerified(s, one.id, person(1));

    s.requestLink(two.id, { email: person(1).email });

    expect(requests).toEqual([]);
  });

  it("validates the email and the event", () => {
    const ev = newEvent(1);
    expectAppError(
      () => svc.requestLink(ev.id, { email: "nope" }),
      "VALIDATION",
    );
    expectAppError(
      () => svc.requestLink("missing", { email: "a@b.co" }),
      "EVENT_NOT_FOUND",
    );
  });
});

describe("organizer: view and edit", () => {
  it("gives every event its own manage token, and the token unlocks the organizer view with emails", () => {
    const a = svc.createEvent({ title: "A", startsAt: STARTS, capacity: 1 });
    const b = svc.createEvent({ title: "B", startsAt: STARTS, capacity: 1 });
    svc.signUp(a.id, person(1));
    svc.signUp(a.id, person(2));

    expect(a.manageToken).not.toBe(b.manageToken);
    const managed = svc.getManagedEvent(a.manageToken);
    expect(managed.attendees.map((x) => x.email)).toEqual(["p1@example.com"]);
    expect(managed.attendees[0].emailVerified).toBe(false); // nobody confirmed yet
    svc.verifyEmail(svc.signUp(b.id, person(9)).cancelToken);
    expect(svc.getManagedEvent(b.manageToken).attendees[0].emailVerified).toBe(
      true,
    );
    expect(managed.waitlist.map((x) => [x.email, x.waitlistPosition])).toEqual([
      ["p2@example.com", 1],
    ]);
  });

  it("rejects an unknown manage token, and an attendee's cancel token is not one", () => {
    const ev = newEvent(1);
    const reg = svc.signUp(ev.id, person(1));
    expectAppError(() => svc.getManagedEvent("nope"), "EVENT_NOT_FOUND");
    expectAppError(
      () => svc.getManagedEvent(reg.cancelToken),
      "EVENT_NOT_FOUND",
    );
    expectAppError(
      () => svc.updateEvent(reg.cancelToken, { title: "x" }),
      "EVENT_NOT_FOUND",
    );
  });

  it("changes only the fields that were sent", () => {
    const ev = newEvent(3);
    const updated = svc.updateEvent(ev.manageToken, { title: "Renamed" });
    expect(updated).toMatchObject({
      title: "Renamed",
      capacity: 3,
      startsAt: STARTS,
      promotedCount: 0,
    });
  });

  it("promotes waitlisted people in order, and tells the hook, when capacity goes up", () => {
    const promoted: PromotedAttendee[] = [];
    const s = createSeatsService(db, () => NOW, {
      onPromoted: (p) => promoted.push(p),
    });
    const ev = s.createEvent({
      title: "Meetup",
      startsAt: STARTS,
      capacity: 1,
    });
    for (let i = 1; i <= 4; i++) signUpVerified(s, ev.id, person(i)); // 1 confirmed, 3 waiting

    const result = s.updateEvent(ev.manageToken, { capacity: 3 });

    expect(result.promotedCount).toBe(2);
    expect(promoted.map((p) => p.name)).toEqual(["Person 2", "Person 3"]);
    const detail = s.getEvent(ev.id);
    expect(detail.attendees.map((a) => a.name)).toEqual([
      "Person 1",
      "Person 2",
      "Person 3",
    ]);
    expect(detail.waitlist.map((a) => a.name)).toEqual(["Person 4"]);
  });

  it("promotes nobody when capacity grows and the waitlist is empty", () => {
    const ev = newEvent(1);
    svc.signUp(ev.id, person(1));
    expect(svc.updateEvent(ev.manageToken, { capacity: 5 })).toMatchObject({
      promotedCount: 0,
      seatsLeft: 4,
    });
  });

  it("refuses to lower capacity below the confirmed headcount, but allows exactly that number", () => {
    const ev = newEvent(3);
    for (let i = 1; i <= 4; i++) svc.signUp(ev.id, person(i)); // 3 confirmed, 1 waiting

    expectAppError(
      () => svc.updateEvent(ev.manageToken, { capacity: 2 }),
      "VALIDATION",
    );
    expect(svc.getEvent(ev.id).attendees).toHaveLength(3);
    expect(svc.updateEvent(ev.manageToken, { capacity: 3 }).promotedCount).toBe(
      0,
    );
  });

  it("validates the update", () => {
    const ev = newEvent(1);
    expectAppError(() => svc.updateEvent(ev.manageToken, {}), "VALIDATION");
    expectAppError(
      () => svc.updateEvent(ev.manageToken, { capacity: 0 }),
      "VALIDATION",
    );
    expectAppError(
      () =>
        svc.updateEvent(ev.manageToken, {
          startsAt: "2026-12-31T00:00:00.000Z",
        }),
      "VALIDATION",
    );
    expectAppError(
      () => svc.updateEvent(ev.manageToken, { title: " " }),
      "VALIDATION",
    );
  });
});

describe("list events: pagination", () => {
  function seedEvents(count: number) {
    // Hours apart so the order is unambiguous: event 0 is the soonest.
    for (let i = 0; i < count; i++) {
      const startsAt = new Date(
        NOW.getTime() + (i + 1) * 3_600_000,
      ).toISOString();
      svc.createEvent({ title: `E${i}`, startsAt, capacity: 1 });
    }
  }

  it("splits the list into pages without losing or repeating events, in the same order", () => {
    seedEvents(25);

    const pages = [1, 2, 3].map((page) =>
      svc.listEvents({ page, pageSize: 10 }),
    );

    expect(pages.map((p) => p.items.length)).toEqual([10, 10, 5]);
    expect(pages.every((p) => p.total === 25)).toBe(true);
    expect(pages.flatMap((p) => p.items.map((e) => e.title))).toEqual(
      Array.from({ length: 25 }, (_, i) => `E${i}`),
    );
  });

  it("defaults to page 1 with 10 per page, and accepts query-string strings", () => {
    seedEvents(12);
    expect(svc.listEvents()).toMatchObject({
      page: 1,
      pageSize: 10,
      total: 12,
    });
    expect(svc.listEvents().items).toHaveLength(10);
    expect(svc.listEvents({ page: "2", pageSize: "5" })).toMatchObject({
      page: 2,
      pageSize: 5,
    });
  });

  it("returns an empty page beyond the last one and for no events at all", () => {
    expect(svc.listEvents()).toMatchObject({ items: [], total: 0 });
    seedEvents(3);
    expect(svc.listEvents({ page: 9 })).toMatchObject({
      items: [],
      total: 3,
      page: 9,
    });
  });

  it("rejects page 0, a huge pageSize and non-numbers", () => {
    expectAppError(() => svc.listEvents({ page: 0 }), "VALIDATION");
    expectAppError(() => svc.listEvents({ pageSize: 51 }), "VALIDATION");
    expectAppError(() => svc.listEvents({ page: "abc" }), "VALIDATION");
    expectAppError(() => svc.listEvents({ page: 1.5 }), "VALIDATION");
  });
});

describe("organizer: change notifications", () => {
  const LATER = "2027-02-02T18:00:00.000Z";

  function withNotices() {
    const rescheduled: RescheduledNotice[] = [];
    const deleted: DeletedNotice[] = [];
    const promoted: PromotedAttendee[] = [];
    const s = createSeatsService(db, () => NOW, {
      onRescheduled: (n) => rescheduled.push(n),
      onEventDeleted: (n) => deleted.push(n),
      onPromoted: (p) => promoted.push(p),
    });
    return { s, rescheduled, deleted, promoted };
  }

  it("tells everyone signed up, confirmed and waiting, when the start time changes", () => {
    const { s, rescheduled } = withNotices();
    const ev = s.createEvent({
      title: "Meetup",
      startsAt: STARTS,
      capacity: 1,
    });
    signUpVerified(s, ev.id, person(1));
    signUpVerified(s, ev.id, person(2)); // waitlisted
    s.signUp(ev.id, person(3)); // waitlisted, email never confirmed: gets no mail

    s.updateEvent(ev.manageToken, { startsAt: LATER });

    expect(rescheduled.map((n) => n.email)).toEqual([
      "p1@example.com",
      "p2@example.com",
    ]);
    expect(rescheduled[0]).toMatchObject({
      previousStartsAt: STARTS,
      eventStartsAt: LATER,
      eventTitle: "Meetup",
    });
  });

  it("stays quiet when only the title or capacity changes, or the time is set to the same value", () => {
    const { s, rescheduled } = withNotices();
    const ev = s.createEvent({
      title: "Meetup",
      startsAt: STARTS,
      capacity: 2,
    });
    signUpVerified(s, ev.id, person(1));

    s.updateEvent(ev.manageToken, { title: "Renamed" });
    s.updateEvent(ev.manageToken, { capacity: 3 });
    s.updateEvent(ev.manageToken, { startsAt: "2027-02-01T18:00:00Z" }); // same instant, other spelling

    expect(rescheduled).toEqual([]);
  });

  it("sends a promoted person only the promotion mail when time and capacity change together", () => {
    const { s, rescheduled, promoted } = withNotices();
    const ev = s.createEvent({
      title: "Meetup",
      startsAt: STARTS,
      capacity: 1,
    });
    signUpVerified(s, ev.id, person(1));
    signUpVerified(s, ev.id, person(2)); // will be promoted
    signUpVerified(s, ev.id, person(3)); // stays waiting

    s.updateEvent(ev.manageToken, { capacity: 2, startsAt: LATER });

    expect(promoted.map((p) => p.email)).toEqual(["p2@example.com"]);
    expect(promoted[0].eventStartsAt).toBe(LATER);
    expect(rescheduled.map((n) => n.email)).toEqual([
      "p1@example.com",
      "p3@example.com",
    ]);
  });

  it("tells everyone before the event is deleted, and nobody when it was empty", () => {
    const { s, deleted } = withNotices();
    const full = s.createEvent({
      title: "Full",
      startsAt: STARTS,
      capacity: 1,
    });
    signUpVerified(s, full.id, person(1));
    signUpVerified(s, full.id, person(2));
    const empty = s.createEvent({
      title: "Empty",
      startsAt: STARTS,
      capacity: 1,
    });

    s.deleteEvent(full.manageToken);
    s.deleteEvent(empty.manageToken);

    expect(deleted.map((n) => [n.email, n.eventTitle])).toEqual([
      ["p1@example.com", "Full"],
      ["p2@example.com", "Full"],
    ]);
  });

  it("keeps the event and its sign-ups when a notice cannot be queued", () => {
    const s = createSeatsService(db, () => NOW, {
      onEventDeleted: () => {
        throw new Error("outbox write failed");
      },
    });
    const ev = s.createEvent({
      title: "Meetup",
      startsAt: STARTS,
      capacity: 1,
    });
    signUpVerified(s, ev.id, person(1));

    expect(() => s.deleteEvent(ev.manageToken)).toThrow("outbox write failed");

    expect(s.getEvent(ev.id).attendees).toHaveLength(1);
  });
});

describe("organizer email and manage link", () => {
  function withOrganizerHook() {
    const links: OrganizerLink[] = [];
    const s = createSeatsService(db, () => NOW, {
      onOrganizerLink: (l) => links.push(l),
    });
    return { s, links };
  }

  it("mails the manage link when an organizer email is given, normalised to lower case", () => {
    const { s, links } = withOrganizerHook();
    const ev = s.createEvent({
      title: "Meetup",
      startsAt: STARTS,
      capacity: 1,
      organizerEmail: "Boss@Example.com",
    });

    expect(links).toEqual([
      {
        email: "boss@example.com",
        eventId: ev.id,
        eventTitle: "Meetup",
        eventStartsAt: STARTS,
        manageToken: ev.manageToken,
      },
    ]);
  });

  it("sends nothing when no organizer email is given, and rejects a malformed one", () => {
    const { s, links } = withOrganizerHook();
    s.createEvent({ title: "Meetup", startsAt: STARTS, capacity: 1 });
    expect(links).toEqual([]);
    expectAppError(
      () =>
        s.createEvent({
          title: "Meetup",
          startsAt: STARTS,
          capacity: 1,
          organizerEmail: "nope",
        }),
      "VALIDATION",
    );
  });

  it("resends the link only to the email on file, for that event, and stays silent otherwise", () => {
    const { s, links } = withOrganizerHook();
    const a = s.createEvent({
      title: "A",
      startsAt: STARTS,
      capacity: 1,
      organizerEmail: "boss@example.com",
    });
    const b = s.createEvent({ title: "B", startsAt: STARTS, capacity: 1 });
    links.length = 0;

    s.requestManageLink(a.id, { email: "stranger@example.com" });
    s.requestManageLink(b.id, { email: "boss@example.com" }); // event B has no organizer email
    expect(links).toEqual([]);

    s.requestManageLink(a.id, { email: "BOSS@example.com" });
    expect(links.map((l) => [l.eventId, l.manageToken])).toEqual([
      [a.id, a.manageToken],
    ]);
  });

  it("validates the request and the event", () => {
    const { s } = withOrganizerHook();
    const ev = s.createEvent({ title: "A", startsAt: STARTS, capacity: 1 });
    expectAppError(
      () => s.requestManageLink(ev.id, { email: "nope" }),
      "VALIDATION",
    );
    expectAppError(
      () => s.requestManageLink("missing", { email: "a@b.co" }),
      "EVENT_NOT_FOUND",
    );
  });

  it("cannot change the organizer email later through an update", () => {
    const ev = svc.createEvent({
      title: "A",
      startsAt: STARTS,
      capacity: 1,
      organizerEmail: "boss@example.com",
    });
    expectAppError(
      () =>
        svc.updateEvent(ev.manageToken, {
          organizerEmail: "thief@example.com",
        }),
      "VALIDATION",
    );
  });
});

describe("email confirmation (double opt-in)", () => {
  function withConfirmHooks() {
    const confirmations: AttendeeContact[] = [];
    const promoted: PromotedAttendee[] = [];
    const linkRequests: LinkRequest[] = [];
    const deleted: DeletedNotice[] = [];
    const s = createSeatsService(db, () => NOW, {
      onVerifyEmail: (c) => confirmations.push(c),
      onPromoted: (p) => promoted.push(p),
      onLinkRequested: (r) => linkRequests.push(r),
      onEventDeleted: (n) => deleted.push(n),
    });
    return { s, confirmations, promoted, linkRequests, deleted };
  }

  it("asks the new address to confirm, and until then the spot says the email is unconfirmed", () => {
    const { s, confirmations } = withConfirmHooks();
    const ev = s.createEvent({
      title: "Meetup",
      startsAt: STARTS,
      capacity: 2,
    });

    const reg = s.signUp(ev.id, person(1));

    expect(reg.emailVerified).toBe(false);
    expect(confirmations).toHaveLength(1);
    expect(confirmations[0]).toMatchObject({
      email: "p1@example.com",
      cancelToken: reg.cancelToken,
      eventTitle: "Meetup",
    });
  });

  it("confirms with the private token, and confirming again changes nothing", () => {
    const { s } = withConfirmHooks();
    const ev = s.createEvent({
      title: "Meetup",
      startsAt: STARTS,
      capacity: 1,
    });
    const reg = s.signUp(ev.id, person(1));

    expect(s.verifyEmail(reg.cancelToken).emailVerified).toBe(true);
    const firstTime = db
      .prepare("SELECT email_verified_at AS t FROM registrations")
      .get();
    createSeatsService(
      db,
      () => new Date("2027-06-01T00:00:00.000Z"),
    ).verifyEmail(reg.cancelToken);

    expect(
      db.prepare("SELECT email_verified_at AS t FROM registrations").get(),
    ).toEqual(firstTime);
    expect(s.getRegistration(reg.cancelToken).emailVerified).toBe(true);
    expectAppError(() => s.verifyEmail("nope"), "REGISTRATION_NOT_FOUND");
  });

  it("still gives an unconfirmed person the seat, but sends the promotion mail only to a confirmed one", () => {
    const { s, promoted } = withConfirmHooks();
    const ev = s.createEvent({
      title: "Meetup",
      startsAt: STARTS,
      capacity: 1,
    });
    const first = signUpVerified(s, ev.id, person(1));
    const stranger = s.signUp(ev.id, person(2)); // someone typed this address: never confirmed
    signUpVerified(s, ev.id, person(3));

    s.cancel(first.cancelToken);
    expect(s.getRegistration(stranger.cancelToken).status).toBe("confirmed");
    expect(promoted).toEqual([]); // no mail to the unconfirmed address

    s.cancel(stranger.cancelToken); // seat frees again: the confirmed person is told
    expect(promoted.map((p) => p.email)).toEqual(["p3@example.com"]);
  });

  it("repeats the confirmation mail, not the spot link, when an unconfirmed address asks for its link", () => {
    const { s, confirmations, linkRequests } = withConfirmHooks();
    const ev = s.createEvent({
      title: "Meetup",
      startsAt: STARTS,
      capacity: 1,
    });
    s.signUp(ev.id, person(1));
    confirmations.length = 0;

    s.requestLink(ev.id, { email: "p1@example.com" });

    expect(confirmations).toHaveLength(1);
    expect(linkRequests).toEqual([]);
  });

  it("keeps event-deleted notices away from unconfirmed addresses", () => {
    const { s, deleted } = withConfirmHooks();
    const ev = s.createEvent({
      title: "Meetup",
      startsAt: STARTS,
      capacity: 3,
    });
    signUpVerified(s, ev.id, person(1));
    s.signUp(ev.id, person(2));

    s.deleteEvent(ev.manageToken);

    expect(deleted.map((n) => n.email)).toEqual(["p1@example.com"]);
  });
});

describe("organizer: delete", () => {
  it("removes the event, its registrations and every attendee link", () => {
    const ev = newEvent(1);
    const a = svc.signUp(ev.id, person(1));
    svc.signUp(ev.id, person(2));
    const other = newEvent(1);
    svc.signUp(other.id, person(3));

    const result = svc.deleteEvent(ev.manageToken);

    expect(result.removedRegistrations).toBe(2);
    expectAppError(() => svc.getEvent(ev.id), "EVENT_NOT_FOUND");
    expectAppError(
      () => svc.getRegistration(a.cancelToken),
      "REGISTRATION_NOT_FOUND",
    );
    expect(db.prepare("SELECT COUNT(*) AS n FROM registrations").get()).toEqual(
      { n: 1 },
    );
    expect(svc.getEvent(other.id).attendees).toHaveLength(1);
  });

  it("cannot be done with a wrong token, an attendee link, or twice", () => {
    const ev = newEvent(1);
    const a = svc.signUp(ev.id, person(1));
    expectAppError(() => svc.deleteEvent("nope"), "EVENT_NOT_FOUND");
    expectAppError(() => svc.deleteEvent(a.cancelToken), "EVENT_NOT_FOUND");

    svc.deleteEvent(ev.manageToken);
    expectAppError(() => svc.deleteEvent(ev.manageToken), "EVENT_NOT_FOUND");
  });
});

describe("list events", () => {
  it("lists upcoming events soonest first, then past events most recent first", () => {
    const at = (iso: string) =>
      svc.createEvent({ title: iso, startsAt: iso, capacity: 1 }).title;
    at("2027-03-01T00:00:00.000Z");
    at("2027-01-10T00:00:00.000Z");
    at("2027-02-01T00:00:00Z"); // no milliseconds: must still sort by real time
    at("2027-01-02T00:00:00.000Z");

    // Four weeks later, the first two events are in the past.
    const later = createSeatsService(
      db,
      () => new Date("2027-01-20T00:00:00.000Z"),
    );
    expect(later.listEvents().items.map((e) => e.startsAt)).toEqual([
      "2027-02-01T00:00:00.000Z",
      "2027-03-01T00:00:00.000Z",
      "2027-01-10T00:00:00.000Z",
      "2027-01-02T00:00:00.000Z",
    ]);
  });
});

describe("create event", () => {
  it("rejects past dates, zero capacity and empty titles", () => {
    expectAppError(
      () =>
        svc.createEvent({
          title: "x",
          startsAt: "2026-12-31T00:00:00.000Z",
          capacity: 1,
        }),
      "VALIDATION",
    );
    expectAppError(
      () => svc.createEvent({ title: "x", startsAt: STARTS, capacity: 0 }),
      "VALIDATION",
    );
    expectAppError(
      () => svc.createEvent({ title: " ", startsAt: STARTS, capacity: 1 }),
      "VALIDATION",
    );
    expectAppError(
      () => svc.createEvent({ title: "x", startsAt: "tomorrow", capacity: 1 }),
      "VALIDATION",
    );
  });
});
