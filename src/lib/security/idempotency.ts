/**
 * Idempotency keys are unique per business in the database. Namespacing the
 * caller's key by operation and target keeps two different operations (or the
 * same client key reused on another card/reward) from silently cancelling each
 * other. Retries of the exact same operation still dedupe correctly.
 */
export type IdempotentOperation = "stamp" | "redeem";

export function scopedIdempotencyKey(
  operation: IdempotentOperation,
  targetId: string,
  clientKey: string
): string {
  return `${operation}:${targetId}:${clientKey}`;
}
