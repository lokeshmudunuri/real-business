import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";

const testDir = path.join(process.cwd(), ".data-test");
fs.mkdirSync(testDir, { recursive: true });
const dbPath = path.join(testDir, "loyalty.db");
if (fs.existsSync(dbPath)) {
  fs.unlinkSync(dbPath);
}

const db = new DatabaseSync(dbPath);
db.exec(`
  CREATE TABLE businesses (id TEXT PRIMARY KEY, slug TEXT UNIQUE, name TEXT, category TEXT, status TEXT DEFAULT 'active');
  CREATE TABLE customers (id TEXT PRIMARY KEY, business_id TEXT, full_name TEXT, email TEXT);
  CREATE TABLE customer_cards (id TEXT PRIMARY KEY, business_id TEXT, customer_id TEXT, card_code TEXT UNIQUE, public_token TEXT UNIQUE, stamp_balance INTEGER DEFAULT 0);
`);

const bizId = crypto.randomUUID();
db.prepare("INSERT INTO businesses (id, slug, name, category) VALUES (?, ?, ?, ?)").run(
  bizId,
  "test-bistro-01",
  "Test Bistro",
  "Restaurant"
);

for (let i = 1; i <= 5; i++) {
  const custId = crypto.randomUUID();
  db.prepare("INSERT INTO customers (id, business_id, full_name, email) VALUES (?, ?, ?, ?)").run(
    custId,
    bizId,
    `Test Customer ${i}`,
    `customer${i}@test.local`
  );
  db.prepare(
    "INSERT INTO customer_cards (id, business_id, customer_id, card_code, public_token, stamp_balance) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(
    crypto.randomUUID(),
    bizId,
    custId,
    `FV-${crypto.randomBytes(8).toString("hex").toUpperCase()}`,
    crypto.randomBytes(16).toString("hex"),
    i
  );
}

console.log(`Isolated test database created at ${dbPath} (1 business, 5 customers).`);
