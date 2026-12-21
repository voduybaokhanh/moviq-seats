import { z } from "zod";

// Lower-cased so the (event, email) uniqueness is case-insensitive.
const emailSchema = z
  .email()
  .max(254)
  .transform((v) => v.toLowerCase());

const eventFields = z.object({
  title: z.string().trim().min(1, "Title is required").max(120),
  // ISO-8601 instant, e.g. 2027-01-15T18:30:00.000Z
  startsAt: z.iso.datetime({
    message: "startsAt must be an ISO-8601 UTC date-time",
  }),
  capacity: z
    .number()
    .int("Capacity must be a whole number")
    .min(1)
    .max(10_000),
});

// The organizer email is optional and only settable at creation: it receives the manage link.
export const createEventSchema = eventFields.extend({
  organizerEmail: emailSchema.optional(),
});

// Any subset of title, time and capacity, but at least one.
export const updateEventSchema = eventFields
  .partial()
  .refine(
    (o) => Object.values(o).some((v) => v !== undefined),
    "Nothing to update",
  );

export const signUpSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  email: emailSchema,
});

export const resendLinkSchema = z.object({ email: emailSchema });

// Query-string values arrive as strings, hence coerce.
export const listEventsSchema = z.object({
  page: z.coerce
    .number()
    .int("page must be a whole number")
    .min(1, "page starts at 1")
    .default(1),
  pageSize: z.coerce
    .number()
    .int("pageSize must be a whole number")
    .min(1, "pageSize must be at least 1")
    .max(50, "pageSize must be at most 50")
    .default(10),
});

export type UpdateEventInput = z.infer<typeof updateEventSchema>;
export type CreateEventInput = z.infer<typeof createEventSchema>;
export type SignUpInput = z.infer<typeof signUpSchema>;
