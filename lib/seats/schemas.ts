import { z } from "zod";

export const createEventSchema = z.object({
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

// Any subset of the creation fields, but at least one.
export const updateEventSchema = createEventSchema
  .partial()
  .refine((o) => Object.values(o).some((v) => v !== undefined), "Nothing to update");

// Lower-cased so the (event, email) uniqueness is case-insensitive.
const emailSchema = z
  .email()
  .max(254)
  .transform((v) => v.toLowerCase());

export const signUpSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  email: emailSchema,
});

export const resendLinkSchema = z.object({ email: emailSchema });

export type UpdateEventInput = z.infer<typeof updateEventSchema>;
export type CreateEventInput = z.infer<typeof createEventSchema>;
export type SignUpInput = z.infer<typeof signUpSchema>;
