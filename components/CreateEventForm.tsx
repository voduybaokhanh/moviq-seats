"use client";

import { useRouter } from "next/navigation";
import { api } from "@/lib/api-client";
import type { CreatedEvent } from "@/lib/seats/types";
import { useSubmit } from "./useSubmit";

export function CreateEventForm() {
  const router = useRouter();
  const { pending, error, run } = useSubmit();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const organizerEmail = String(form.get("organizerEmail") ?? "").trim();
    return run(async () => {
      const event = await api<CreatedEvent>("/api/events", {
        method: "POST",
        body: {
          title: form.get("title"),
          // datetime-local has no zone; the browser interprets it as local time.
          startsAt: new Date(String(form.get("startsAt"))).toISOString(),
          capacity: Number(form.get("capacity")),
          // Optional: only sent when filled in, so the server never sees an empty string.
          ...(organizerEmail ? { organizerEmail } : {}),
        },
      });
      // The manage URL is the organizer's only key, so send them straight to it.
      router.push(`/manage/${event.manageToken}`);
    });
  }

  return (
    <form onSubmit={onSubmit} className="card stack">
      <div className="field">
        <label htmlFor="title">Title</label>
        <input id="title" name="title" required maxLength={120} />
      </div>
      <div className="field">
        <label htmlFor="startsAt">Date and time (your time zone)</label>
        <input id="startsAt" name="startsAt" type="datetime-local" required />
      </div>
      <div className="field">
        <label htmlFor="capacity">Capacity</label>
        <input
          id="capacity"
          name="capacity"
          type="number"
          min={1}
          max={10000}
          step={1}
          required
        />
      </div>
      <div className="field">
        <label htmlFor="organizerEmail">Your email (optional)</label>
        <input
          id="organizerEmail"
          name="organizerEmail"
          type="email"
          maxLength={254}
          autoComplete="email"
          aria-describedby="organizerEmailHelp"
        />
        <small id="organizerEmailHelp" className="muted">
          We email you the manage link, and can send it again if you lose it.
          Without it, a lost link cannot be recovered.
        </small>
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <button className="btn" disabled={pending}>
        {pending ? "Creating…" : "Create event"}
      </button>
    </form>
  );
}
