import { z } from "zod";

export const BUSINESS_CATEGORIES = [
  "Barber",
  "Hair salon",
  "Nails",
  "Beauty",
  "Café",
  "Bakery",
  "Restaurant",
  "Gym",
  "Pet grooming",
  "Florist",
  "Retail",
  "Other",
] as const;

export const CARD_TYPES = ["stamps", "points"] as const;

export const CARD_PATTERNS = [
  "plain",
  "rings",
  "grid",
  "dots",
  "lines",
  "waves",
] as const;

export const CARD_ICONS = [
  "coffee",
  "scissors",
  "paw",
  "heart",
  "star",
  "leaf",
  "sparkle",
  "dumbbell",
  "croissant",
  "drop",
  "flower",
  "bolt",
] as const;

export const STAMP_STYLES = ["seal", "icon", "ring"] as const;

const hexColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "Must be a 6-digit hex color (e.g. #111827)");

export const cardConfigV1Schema = z.object({
  schemaVersion: z.literal(1),
  cardType: z.enum(CARD_TYPES),
  title: z.string().trim().min(2, "Card title must be at least 2 characters").max(60),
  description: z.string().trim().max(140).optional().default(""),
  businessLogoUrl: z
    .string()
    .trim()
    .max(150000)
    .refine(
      (val) =>
        val.startsWith("https://") ||
        val.startsWith("http://") ||
        val.startsWith("/api/businesses/") ||
        val.startsWith("data:image/"),
      "Logo must be an image URL or uploaded PNG/JPG"
    )
    .nullable()
    .optional()
    .default(null),
  backgroundColor: hexColorSchema,
  textColor: hexColorSchema,
  accentColor: hexColorSchema.optional().default("#84cc16"),
  pattern: z.enum(CARD_PATTERNS),
  icon: z.enum(CARD_ICONS),
  stampCount: z.number().int().min(4).max(12),
  stampAppearance: z.enum(STAMP_STYLES),
  rewardTitle: z.string().trim().min(2, "Reward description is required").max(60),
  rewardDescription: z.string().trim().max(160).optional().default(""),
  halfwayRewardTitle: z.string().trim().max(60).optional().default(""),
  customerMessage: z.string().trim().max(160).optional().default(""),
  welcomeStamp: z.boolean().default(false),
  pointsPerVisit: z.number().int().min(1).max(1000).optional().default(10),
  pointsRewardThreshold: z.number().int().min(10).max(100000).optional().default(100),
});

export type CardConfigV1 = z.infer<typeof cardConfigV1Schema>;
export type BusinessCategory = (typeof BUSINESS_CATEGORIES)[number];

export const DEFAULT_CARD_CONFIG: CardConfigV1 = {
  schemaVersion: 1,
  cardType: "stamps",
  title: "Loyalty Club",
  description: "Collect stamps on every visit and unlock your reward.",
  businessLogoUrl: null,
  backgroundColor: "#141619",
  textColor: "#f8fafc",
  accentColor: "#a3e635",
  pattern: "rings",
  icon: "coffee",
  stampCount: 8,
  stampAppearance: "seal",
  rewardTitle: "Free signature item",
  rewardDescription: "Redeemable on your next visit.",
  halfwayRewardTitle: "",
  customerMessage: "Show this card on every visit to earn stamps.",
  welcomeStamp: true,
  pointsPerVisit: 10,
  pointsRewardThreshold: 100,
};

export function categoryDefaultIcon(category: string): CardConfigV1["icon"] {
  switch (category) {
    case "Barber":
    case "Hair salon":
      return "scissors";
    case "Café":
      return "coffee";
    case "Bakery":
    case "Restaurant":
      return "croissant";
    case "Gym":
      return "dumbbell";
    case "Pet grooming":
      return "paw";
    case "Florist":
      return "flower";
    case "Nails":
    case "Beauty":
      return "sparkle";
    default:
      return "star";
  }
}
