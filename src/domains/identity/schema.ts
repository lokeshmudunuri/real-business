import { z } from "zod";
import { BUSINESS_CATEGORIES, cardConfigV1Schema } from "@/domains/card_templates/schema";

export const landingAttributionSchema = z.object({
  utm_source: z.string().trim().max(120).nullable().optional(),
  utm_medium: z.string().trim().max(120).nullable().optional(),
  utm_campaign: z.string().trim().max(120).nullable().optional(),
  utm_content: z.string().trim().max(120).nullable().optional(),
  referral_code: z.string().trim().max(64).nullable().optional(),
  referrer: z.string().trim().max(500).nullable().optional(),
});

export const signupSchema = z.object({
  businessName: z.string().trim().min(2, "Business name must be at least 2 characters").max(80),
  ownerName: z.string().trim().min(2, "Your name must be at least 2 characters").max(80),
  email: z.string().trim().email("Enter a valid email address").max(120),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
  category: z.enum(BUSINESS_CATEGORIES),
  timezone: z.string().trim().min(1).max(80).default("UTC"),
  whatsapp: z
    .string()
    .trim()
    .regex(/^[+\d\s()-]{7,24}$/, "Enter a valid WhatsApp number")
    .optional()
    .or(z.literal("")),
  attributionKey: z.string().trim().max(64).optional(),
  location: z
    .object({
      address: z.string().trim().max(240),
      latitude: z.number().nullable().optional(),
      longitude: z.number().nullable().optional(),
    })
    .optional(),
  nearbyMessage: z.string().trim().max(120).optional(),
  cardConfig: cardConfigV1Schema.optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

export const inviteStaffSchema = z.object({
  businessId: z.string().uuid(),
  email: z.string().trim().email("Enter a valid staff email"),
  displayName: z.string().trim().min(2).max(80),
  role: z.enum(["manager", "staff"]),
});

export type SignupInput = z.infer<typeof signupSchema>;
export type LandingAttributionInput = z.infer<typeof landingAttributionSchema>;
