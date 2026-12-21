import { notFound } from "next/navigation";
import { getDb } from "../db";
import { AppError } from "../errors";
import { createSeatsService } from "./service";

// Single entry point for route handlers and server components.
export function seats() {
  return createSeatsService(getDb());
}

// For server-rendered pages: a missing event/registration becomes the 404 page.
export function orNotFound<T>(load: () => T): T {
  try {
    return load();
  } catch (e) {
    if (
      e instanceof AppError &&
      (e.code === "EVENT_NOT_FOUND" || e.code === "REGISTRATION_NOT_FOUND")
    ) {
      notFound();
    }
    throw e;
  }
}
