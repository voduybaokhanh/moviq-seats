import Link from "next/link";
import { DeleteEventButton } from "@/components/DeleteEventButton";
import { EditEventForm } from "@/components/EditEventForm";
import { LocalTime } from "@/components/LocalTime";
import { orNotFound, seats } from "@/lib/seats/instance";

export const dynamic = "force-dynamic";

// Private organizer page, reached only through the secret manage token.
export default async function ManageEventPage({
  params,
}: PageProps<"/manage/[token]">) {
  const { token } = await params;
  const event = orNotFound(() => seats().getManagedEvent(token));

  return (
    <>
      <h1>Manage: {event.title}</h1>
      <p className="muted">
        <LocalTime iso={event.startsAt} />
      </p>

      <div className="card stack">
        <p>
          Share with attendees:{" "}
          <Link href={`/events/${event.id}`}>/events/{event.id}</Link>
        </p>
        <p className="muted">
          Bookmark this page: it is the only way to edit this event. Anyone with
          this link can change it.
        </p>
      </div>

      <h2>Edit</h2>
      <EditEventForm
        token={token}
        title={event.title}
        startsAt={event.startsAt}
        capacity={event.capacity}
      />

      <h2>
        Confirmed ({event.attendees.length} of {event.capacity})
      </h2>
      {event.attendees.length === 0 ? (
        <p className="muted">Nobody has signed up yet.</p>
      ) : (
        <ul className="list">
          {event.attendees.map((a) => (
            <li key={a.email}>
              {a.name} <span className="muted">{a.email}</span>
              {!a.emailVerified && (
                <span className="badge badge-warn"> unconfirmed</span>
              )}
            </li>
          ))}
        </ul>
      )}

      <h2>Waitlist ({event.waitlist.length})</h2>
      {event.waitlist.length === 0 ? (
        <p className="muted">Nobody is waiting.</p>
      ) : (
        <ol className="list">
          {event.waitlist.map((a) => (
            <li key={a.email}>
              {a.waitlistPosition}. {a.name}{" "}
              <span className="muted">{a.email}</span>
              {!a.emailVerified && (
                <span className="badge badge-warn"> unconfirmed</span>
              )}
            </li>
          ))}
        </ol>
      )}

      <h2>Delete</h2>
      <DeleteEventButton
        token={token}
        signedUp={event.attendees.length + event.waitlist.length}
      />
    </>
  );
}
