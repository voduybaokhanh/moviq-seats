"use client";

import { useRouter } from "next/navigation";
import { api } from "@/lib/api-client";
import type { EventSummary } from "@/lib/seats/types";
import { useSubmit } from "./useSubmit";

export function CreateEventForm() {
  const router = useRouter();
  const { pending, error, run } = useSubmit();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    return run(async () => {
      const event = await api<EventSummary>("/api/events", {
        method: "POST",
        body: {
          title: form.get("title"),
          // datetime-local has no zone; the browser interprets it as local time.
          startsAt: new Date(String(form.get("startsAt"))).toISOString(),
          capacity: Number(form.get("capacity")),
        },
      });
      router.push(`/events/${event.id}`);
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
