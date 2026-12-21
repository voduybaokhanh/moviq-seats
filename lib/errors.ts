export type ErrorCode =
  | "VALIDATION"
  | "EVENT_NOT_FOUND"
  | "REGISTRATION_NOT_FOUND"
  | "ALREADY_REGISTERED"
  | "EVENT_STARTED"
  | "BUSY"
  | "RATE_LIMITED"
  | "INTERNAL";

const STATUS: Record<ErrorCode, number> = {
  BUSY: 503,
  RATE_LIMITED: 429,
  VALIDATION: 400,
  EVENT_NOT_FOUND: 404,
  REGISTRATION_NOT_FOUND: 404,
  ALREADY_REGISTERED: 409,
  EVENT_STARTED: 409,
  INTERNAL: 500,
};

// Message is safe to show to the client; never put internals in it.
export class AppError extends Error {
  readonly httpStatus: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    /** Only for RATE_LIMITED: becomes the Retry-After header. */
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.httpStatus = STATUS[code];
  }
}
