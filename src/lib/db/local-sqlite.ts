import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "fs";
import path from "path";
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from "crypto";

let dbInstance: DatabaseSync | null = null;

export function getLocalDb(): DatabaseSync {
  if (dbInstance) return dbInstance;

  const dataDir = path.join(process.cwd(), ".data");
  mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, "loyalty.db");
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");

  db.exec(`
    CREATE TABLE IF NOT EXISTS local_users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS businesses (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      timezone TEXT NOT NULL DEFAULT 'UTC',
      whatsapp TEXT,
      logo_url TEXT,
      google_reviews_url TEXT,
      website_url TEXT,
      menu_url TEXT,
      contact_phone TEXT,
      contact_email TEXT,
      description TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS business_qr_codes (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      public_code TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'active',
      created_by TEXT,
      revoked_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS business_users (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES local_users(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      display_name TEXT NOT NULL,
      email TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (business_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS business_locations (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      address TEXT,
      latitude REAL,
      longitude REAL,
      is_primary INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      full_name TEXT NOT NULL,
      email TEXT,
      phone TEXT,
      marketing_consent INTEGER NOT NULL DEFAULT 0,
      consent_updated_at TEXT,
      notification_preferences TEXT NOT NULL DEFAULT '{"email":true,"sms":false,"whatsapp":false}',
      unsubscribe_token TEXT UNIQUE,
      unsubscribed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notification_logs (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      channel TEXT NOT NULL,
      dedupe_key TEXT NOT NULL,
      subject TEXT,
      status TEXT NOT NULL DEFAULT 'queued',
      error_message TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (business_id, dedupe_key)
    );

    CREATE TABLE IF NOT EXISTS wallet_passes (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      customer_card_id TEXT NOT NULL REFERENCES customer_cards(id) ON DELETE CASCADE,
      platform TEXT NOT NULL,
      serial_number TEXT NOT NULL,
      auth_token TEXT NOT NULL,
      push_token TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      last_synced_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (platform, serial_number)
    );

    CREATE TABLE IF NOT EXISTS loyalty_programs (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      program_type TEXT NOT NULL,
      stamps_required INTEGER NOT NULL DEFAULT 8,
      points_per_visit INTEGER NOT NULL DEFAULT 10,
      points_reward_threshold INTEGER NOT NULL DEFAULT 100,
      reward_title TEXT NOT NULL,
      reward_description TEXT,
      welcome_stamp INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS card_templates (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      program_id TEXT NOT NULL REFERENCES loyalty_programs(id) ON DELETE CASCADE,
      schema_version INTEGER NOT NULL DEFAULT 1,
      config TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS customer_cards (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      program_id TEXT NOT NULL REFERENCES loyalty_programs(id) ON DELETE CASCADE,
      card_code TEXT NOT NULL UNIQUE,
      public_token TEXT NOT NULL UNIQUE,
      stamp_balance INTEGER NOT NULL DEFAULT 0,
      points_balance INTEGER NOT NULL DEFAULT 0,
      lifetime_stamps INTEGER NOT NULL DEFAULT 0,
      lifetime_points INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS loyalty_transactions (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      customer_card_id TEXT NOT NULL REFERENCES customer_cards(id) ON DELETE CASCADE,
      staff_user_id TEXT,
      transaction_type TEXT NOT NULL,
      stamps_delta INTEGER NOT NULL DEFAULT 0,
      points_delta INTEGER NOT NULL DEFAULT 0,
      idempotency_key TEXT NOT NULL,
      note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (business_id, idempotency_key)
    );

    CREATE TABLE IF NOT EXISTS rewards (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      customer_card_id TEXT NOT NULL REFERENCES customer_cards(id) ON DELETE CASCADE,
      program_id TEXT NOT NULL REFERENCES loyalty_programs(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'unlocked',
      unlocked_at TEXT NOT NULL DEFAULT (datetime('now')),
      redeemed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS redemptions (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      reward_id TEXT NOT NULL UNIQUE REFERENCES rewards(id) ON DELETE CASCADE,
      customer_card_id TEXT NOT NULL REFERENCES customer_cards(id) ON DELETE CASCADE,
      staff_user_id TEXT NOT NULL,
      transaction_id TEXT,
      redeemed_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS subscriptions (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL UNIQUE REFERENCES businesses(id) ON DELETE CASCADE,
      plan_code TEXT NOT NULL DEFAULT 'starter_free',
      status TEXT NOT NULL DEFAULT 'trialing',
      free_stamps_limit INTEGER NOT NULL DEFAULT 100,
      currency TEXT NOT NULL DEFAULT 'USD',
      amount_cents INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS attribution_events (
      id TEXT PRIMARY KEY,
      business_id TEXT,
      attribution_key TEXT NOT NULL UNIQUE,
      utm_source TEXT,
      utm_medium TEXT,
      utm_campaign TEXT,
      utm_content TEXT,
      referral_code TEXT,
      referrer TEXT,
      converted_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      business_id TEXT,
      actor_user_id TEXT,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT,
      metadata TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Safe additive column migrations for pre-existing local SQLite files
  const safeAlters = [
    "ALTER TABLE businesses ADD COLUMN google_reviews_url TEXT",
    "ALTER TABLE businesses ADD COLUMN website_url TEXT",
    "ALTER TABLE businesses ADD COLUMN menu_url TEXT",
    "ALTER TABLE businesses ADD COLUMN contact_phone TEXT",
    "ALTER TABLE businesses ADD COLUMN contact_email TEXT",
    "ALTER TABLE businesses ADD COLUMN description TEXT",
    "ALTER TABLE business_locations ADD COLUMN address TEXT",
    "ALTER TABLE business_locations ADD COLUMN latitude REAL",
    "ALTER TABLE business_locations ADD COLUMN longitude REAL",
    "ALTER TABLE customers ADD COLUMN marketing_consent INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE customers ADD COLUMN consent_updated_at TEXT",
    "ALTER TABLE customers ADD COLUMN notification_preferences TEXT NOT NULL DEFAULT '{\"email\":true,\"sms\":false,\"whatsapp\":false}'",
    "ALTER TABLE customers ADD COLUMN unsubscribe_token TEXT",
    "ALTER TABLE customers ADD COLUMN unsubscribed_at TEXT",
  ];
  for (const sql of safeAlters) {
    try {
      db.exec(sql);
    } catch {
      // Column already exists
    }
  }

  dbInstance = db;
  return db;
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const derived = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

export function newUuid(): string {
  return randomUUID();
}
