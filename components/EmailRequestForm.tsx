"use client";

import { useId, useState } from "react";
import { api } from "@/lib/api-client";
import { useSubmit } from "./useSubmit";

interface Props {
  /** POST endpoint that takes { email } and always answers 202. */
  endpoint: string;
  label: string;
  buttonText: string;
  sentText: string;
}

// One email field that asks the server to mail a link. The server answers the same way
// whether or not the address is on file, so the confirmation is deliberately non-committal.
export function EmailRequestForm({
  endpoint,
  label,
  buttonText,
  sentText,
}: Props) {
  const inputId = useId();
  const { pending, error, run } = useSubmit();
  const [sent, setSent] = useState(false);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    return run(async () => {
      await api(endpoint, {
        method: "POST",
        body: { email: form.get("email") },
      });
      setSent(true);
    });
  }

  if (sent) {
    return (
      <p role="status" className="card">
        {sentText}
      </p>
    );
  }

  return (
    <form onSubmit={onSubmit} className="card stack">
      <div className="field">
        <label htmlFor={inputId}>{label}</label>
        <input
          id={inputId}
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
      <button className="btn btn-secondary" disabled={pending}>
        {pending ? "Sending…" : buttonText}
      </button>
    </form>
  );
}
