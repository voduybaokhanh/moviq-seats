import { LocalTime } from "@/components/LocalTime";
import { EmailRequestForm } from "@/components/EmailRequestForm";
import { SignupForm } from "@/components/SignupForm";
import { orNotFound, seats } from "@/lib/seats/instance";

export const dynamic = "force-dynamic";

export default async function EventPage({ params }: PageProps<"/events/[id]">) {
  const { id } = await params;
  const event = orNotFound(() => seats().getEvent(id));
  const isFull = event.seatsLeft === 0;
  const hasStarted = new Date(event.startsAt) <= new Date();

  return (
    <>
      <h1>{event.title}</h1>
      <p className="muted">
        <LocalTime iso={event.startsAt} />
      </p>
      <p>
        <span className={`badge ${isFull ? "badge-warn" : "badge-ok"}`}>
          {isFull
            ? `Full · ${event.waitlistCount} on the waitlist`
            : `${event.seatsLeft} of ${event.capacity} seats left`}
        </span>
      </p>

      <h2>Attendees ({event.attendees.length})</h2>
      {event.attendees.length === 0 ? (
        <p className="muted">Nobody has signed up yet.</p>
      ) : (
        <ul className="list">
          {event.attendees.map((a, i) => (
            <li key={i}>{a.name}</li>
          ))}
        </ul>
      )}

      <h2>Waitlist ({event.waitlist.length})</h2>
      {event.waitlist.length === 0 ? (
        <p className="muted">Nobody is waiting.</p>
      ) : (
        <ol className="list">
          {event.waitlist.map((a) => (
            <li key={a.waitlistPosition}>
              {a.waitlistPosition}. {a.name}
            </li>
          ))}
        </ol>
      )}

      <h2>{isFull ? "Join the waitlist" : "Sign up"}</h2>
      {hasStarted ? (
        <p className="muted">
          Sign-ups are closed: this event has already started.
        </p>
      ) : (
        <SignupForm eventId={event.id} isFull={isFull} />
      )}

      <h2>Lost your link?</h2>
      <EmailRequestForm
        endpoint={`/api/events/${event.id}/resend-link`}
        label="Email you signed up with"
        buttonText="Email me my link"
        sentText="If that email is registered for this event, we sent your link to it. Check your inbox."
      />

      <h2>Organizer? Lost your manage link?</h2>
      <EmailRequestForm
        endpoint={`/api/events/${event.id}/resend-manage-link`}
        label="Organizer email you gave when creating the event"
        buttonText="Email me the manage link"
        sentText="If that is the organizer email for this event, we sent the manage link to it. Check your inbox."
      />
    </>
  );
}
