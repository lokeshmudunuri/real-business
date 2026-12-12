import { z } from "zod";

export const customerEnrollmentSchema = z
  .object({
    token: z.string().min(10, "Invalid enrollment QR token"),
    fullName: z.string().trim().min(2, "Please enter your name").max(80),
    email: z
      .string()
      .trim()
      .email("Enter a valid email address")
      .max(120)
      .optional()
      .or(z.literal("")),
    phone: z
      .string()
      .trim()
      .regex(/^[+\d\s()-]{7,24}$/, "Enter a valid phone number")
      .optional()
      .or(z.literal("")),
    marketingConsent: z.boolean().optional().default(false),
  })
  .refine((data) => Boolean(data.email || data.phone), {
    message: "Provide either an email address or a phone number.",
    path: ["email"],
  });

export type CustomerEnrollmentInput = z.infer<typeof customerEnrollmentSchema>;
