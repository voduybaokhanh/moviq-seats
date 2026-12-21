"use client";

import { useRouter } from "next/navigation";
import { api } from "@/lib/api-client";
import type { SignUpResult } from "@/lib/seats/types";
import { useSubmit } from "./useSubmit";

export function SignupForm({
  eventId,
  isFull,
}: {
  eventId: string;
  isFull: boolean;
}) {
  const router = useRouter();
  const { pending, error, run } = useSubmit();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    return run(async () => {
      const result = await api<SignUpResult>(
        `/api/events/${eventId}/registrations`,
        {
          method: "POST",
          body: { name: form.get("name"), email: form.get("email") },
        },
      );
      // The private spot page shows status and holds the cancel button.
      router.push(`/r/${result.cancelToken}`);
    });
  }

  return (
    <form onSubmit={onSubmit} className="card stack">
      <div className="field">
        <label htmlFor="name">Name</label>
        <input
          id="name"
          name="name"
          required
          maxLength={100}
          autoComplete="name"
        />
      </div>
      <div className="field">
        <label htmlFor="email">Email</label>
        <input
          id="email"
          name="email"
          type="email"
          required
          maxLength={254}
          autoComplete="email"
        />
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <button className="btn" disabled={pending}>
        {pending ? "Signing up…" : isFull ? "Join the waitlist" : "Sign up"}
      </button>
    </form>
  );
}
