import path from "path";

/**
 * Directory used by the local (non-Supabase) runtime for the SQLite database,
 * generated QR images, and uploaded logos.
 *
 * `LOCAL_DATA_DIR` lets a self-hosted deployment point this at a persistent
 * volume. Vercel/serverless deployments must use Supabase instead, because
 * the local filesystem is ephemeral.
 */
export function getLocalDataDir(): string {
  const configured = process.env.LOCAL_DATA_DIR?.trim();
  return configured ? path.resolve(configured) : path.join(process.cwd(), ".data");
}
