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
}

export interface SignUpResult extends MyRegistration {
  cancelToken: string;
}

export interface CancelResult {
  /** Name of the waitlisted person who got the freed seat, if any. */
  promotedName: string | null;
}
