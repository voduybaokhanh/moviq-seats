export type RegistrationStatus = "confirmed" | "waitlisted";

export interface EventSummary {
  id: string;
  title: string;
  startsAt: string;
  capacity: number;
  confirmedCount: number;
  waitlistCount: number;
  seatsLeft: number;
}

// Public view of an attendee: no email, no cancel token.
export interface Attendee {
  name: string;
  /** 1-based position on the waitlist; null when confirmed. */
  waitlistPosition: number | null;
}

export interface EventPage {
  items: EventSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export interface EventDetail extends EventSummary {
  attendees: Attendee[];
  waitlist: Attendee[];
}

// What the registrant sees about their own spot, located by the secret cancel token.
export interface MyRegistration {
  eventId: string;
  eventTitle: string;
  eventStartsAt: string;
  name: string;
  status: RegistrationStatus;
  waitlistPosition: number | null;
  /** False until the owner of the address confirms it; mail about the spot is held back until then. */
  emailVerified: boolean;
}

export interface SignUpResult extends MyRegistration {
  cancelToken: string;
}

export interface CancelResult {
  /** Name of the waitlisted person who got the freed seat, if any. */
  promotedName: string | null;
}

// Returned once, when the event is created: the secret that unlocks editing and deleting it.
export interface CreatedEvent extends EventSummary {
  manageToken: string;
}

// Organizer view: unlike the public view it includes each attendee's email.
export interface ManagedAttendee {
  name: string;
  email: string;
  emailVerified: boolean;
  waitlistPosition: number | null;
}

export interface ManagedEvent extends EventSummary {
  attendees: ManagedAttendee[];
  waitlist: ManagedAttendee[];
}

export interface UpdateEventResult extends EventSummary {
  /** How many waitlisted people a capacity increase moved to confirmed. */
  promotedCount: number;
}

export interface DeleteEventResult {
  /** People who were signed up (confirmed or waiting) and lost their spot; nobody is emailed. */
  removedRegistrations: number;
}

// What a notifier needs to write to one registered person; never returned by the HTTP API
// (it contains the person's email and secret link token).
export interface AttendeeContact {
  name: string;
  email: string;
  cancelToken: string;
  eventId: string;
  eventTitle: string;
  eventStartsAt: string;
}

// Someone moved from the waitlist to confirmed.
export type PromotedAttendee = AttendeeContact;

// Someone asked for their private link again; only sent to the email that registered.
export type LinkRequest = PromotedAttendee & { status: RegistrationStatus };

// Everyone signed up (confirmed or waiting) hears about a new start time.
export type RescheduledNotice = PromotedAttendee & { previousStartsAt: string };

// The event is gone, so there is no private link to give: only who and what.
export interface DeletedNotice {
  name: string;
  email: string;
  eventTitle: string;
  eventStartsAt: string;
}

// Sent to the organizer's own email: the secret link that edits and deletes the event.
export interface OrganizerLink {
  email: string;
  eventId: string;
  eventTitle: string;
  eventStartsAt: string;
  manageToken: string;
}

// Side effects the service triggers while a change is being made, inside its transaction.
// Hooks must only write to the same database (the mail outbox does): if one throws, the
// whole change is rolled back, so a change never exists without the mail it promised.
export interface SeatsHooks {
  /** Only for addresses that were confirmed. */
  onPromoted?: (promoted: PromotedAttendee) => void;
  /** Asks the address owner to confirm; the only mail an unconfirmed address ever gets. */
  onVerifyEmail?: (contact: AttendeeContact) => void;
  onLinkRequested?: (request: LinkRequest) => void;
  onOrganizerLink?: (link: OrganizerLink) => void;
  onRescheduled?: (notice: RescheduledNotice) => void;
  onEventDeleted?: (notice: DeletedNotice) => void;
}
