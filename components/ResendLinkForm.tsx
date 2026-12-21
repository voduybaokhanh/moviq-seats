"use client";

import { useState } from "react";
import { api } from "@/lib/api-client";
import { useSubmit } from "./useSubmit";

export function ResendLinkForm({ eventId }: { eventId: string }) {
  const { pending, error, run } = useSubmit();
  const [sent, setSent] = useState(false);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    return run(async () => {
      await api(`/api/events/${eventId}/resend-link`, {
        method: "POST",
        body: { email: form.get("email") },
      });
      setSent(true);
    });
  }

  if (sent) {
    return (
      <p role="status" className="card">
        If that email is registered for this event, we sent your link to it. Check your inbox.
      </p>
    );
  }

  return (
    <form onSubmit={onSubmit} className="card stack">
      <div className="field">
        <label htmlFor="resend-email">Email you signed up with</label>
        <input id="resend-email" name="email" type="email" required maxLength={254} autoComplete="email" />
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <button className="btn btn-secondary" disabled={pending}>
        {pending ? "Sending…" : "Email me my link"}
      </button>
    </form>
  );
}
