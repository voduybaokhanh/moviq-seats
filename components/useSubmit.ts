"use client";

import { useState } from "react";
import { ApiClientError } from "@/lib/api-client";

// Shared pending/error handling for every form and button that calls the API.
export function useSubmit() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    setPending(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(
        e instanceof ApiClientError
          ? e.message
          : "Something went wrong. Please try again.",
      );
    } finally {
      setPending(false);
    }
  }

  return { pending, error, run };
}
