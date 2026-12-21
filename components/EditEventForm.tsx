"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api-client";
import type { UpdateEventResult } from "@/lib/seats/types";
import { useSubmit } from "./useSubmit";

interface Props {
  token: string;
  title: string;
  startsAt: string;
  capacity: number;
}

const noopSubscribe = () => () => {};

// <input type="datetime-local"> wants "YYYY-MM-DDTHH:mm" in the viewer's own time zone.
function toLocalInput(iso: string): string {
  const d = new Date(iso);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

export function EditEventForm({ token, title, startsAt, capacity }: Props) {
  const router = useRouter();
  const { pending, error, run } = useSubmit();
  const [message, setMessage] = useState<string | null>(null);
  // The server cannot know the viewer's time zone: start empty, then remount with the
  // local value once the browser snapshot is available (same trick as LocalTime).
  const localStart = useSyncExternalStore(
    noopSubscribe,
    () => toLocalInput(startsAt),
    () => "",
  );

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const body: Record<string, unknown> = {};
    // Send only what changed, so editing the title of an event that already started
    // does not trip the "start must be in the future" rule.
    if (form.get("title") !== title) body.title = form.get("title");
    if (form.get("startsAt") !== localStart) {
      body.startsAt = new Date(String(form.get("startsAt"))).toISOString();
    }
    if (Number(form.get("capacity")) !== capacity)
      body.capacity = Number(form.get("capacity"));
    if (Object.keys(body).length === 0) {
      setMessage("No changes to save.");
      return;
    }
    return run(async () => {
      const result = await api<UpdateEventResult>(`/api/manage/${token}`, {
        method: "PATCH",
        body,
      });
      setMessage(
        result.promotedCount > 0
          ? `Saved. ${result.promotedCount} ${result.promotedCount === 1 ? "person was" : "people were"} moved off the waitlist (those with a confirmed email were notified).`
          : "Saved.",
      );
      router.refresh();
    });
  }

  return (
    <form key={localStart} onSubmit={onSubmit} className="card stack">
      <div className="field">
        <label htmlFor="title">Title</label>
        <input
          id="title"
          name="title"
          defaultValue={title}
          required
          maxLength={120}
        />
      </div>
      <div className="field">
        <label htmlFor="startsAt">Date and time (your time zone)</label>
        <input
          id="startsAt"
          name="startsAt"
          type="datetime-local"
          defaultValue={localStart}
          required
        />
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
          defaultValue={capacity}
          required
        />
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {message && !error && <p role="status">{message}</p>}
      <button className="btn" disabled={pending}>
        {pending ? "Saving…" : "Save changes"}
      </button>
    </form>
  );
}
