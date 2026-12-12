import { z } from "zod";

export const issueLoyaltySchema = z.object({
  businessId: z.string().uuid("Valid businessId is required"),
  customerCardId: z.string().uuid("Valid customerCardId is required"),
  amount: z.number().int().min(1).max(12).default(1),
  idempotencyKey: z.string().trim().min(8, "Idempotency key is required").max(128),
  note: z.string().trim().max(160).optional(),
});

export const redeemRewardSchema = z.object({
  businessId: z.string().uuid("Valid businessId is required"),
  rewardId: z.string().uuid("Valid rewardId is required"),
  idempotencyKey: z.string().trim().min(8, "Idempotency key is required").max(128),
});

export const verifyCardTokenSchema = z.object({
  businessId: z.string().uuid(),
  qrTokenOrCode: z.string().trim().min(4).max(512),
});

export type IssueLoyaltyInput = z.infer<typeof issueLoyaltySchema>;
export type RedeemRewardInput = z.infer<typeof redeemRewardSchema>;
