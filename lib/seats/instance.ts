import { getDb } from "../db";
import { createSeatsService } from "./service";

// Single entry point for route handlers and server components.
export function seats() {
  return createSeatsService(getDb());
}
