"use client";

import { useSyncExternalStore } from "react";

const noopSubscribe = () => () => {};

// The server cannot know the viewer's time zone, so it renders a labelled UTC time.
// After hydration React switches to the browser snapshot (no hydration mismatch).
const serverText = (iso: string) =>
  `${new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC`;

const browserText = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

export function LocalTime({ iso }: { iso: string }) {
  const text = useSyncExternalStore(
    noopSubscribe,
    () => browserText(iso),
    () => serverText(iso),
  );
  return <time dateTime={iso}>{text}</time>;
}
