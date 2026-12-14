/**
 * End-to-end smoke test for the local (SQLite) runtime.
 *
 * Start the server first:
 *   ALLOW_LOCAL_SQLITE=true QR_TOKEN_SECRET=local-e2e-secret-key-0123456789 \
 *   NEXT_PUBLIC_APP_URL=http://localhost:3077 ENROLL_RATE_LIMIT_PER_MINUTE=1000 \
 *   npm run start -- --port 3077
 * Then run:
 *   npm run test:e2e
 */
import { DatabaseSync } from "node:sqlite";
import path from "node:path";

const BASE = process.env.BASE || "http://localhost:3077";
const DATA_DIR = path.resolve(process.env.LOCAL_DATA_DIR?.trim() || ".data");
const DB_FILE = path.join(DATA_DIR, "loyalty.db");
const results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} | ${name}${detail ? " | " + detail : ""}`);
}
function jar() {
  const cookies = new Map();
  return {
    header() {
      return [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
    },
    absorb(res) {
      const set = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
      for (const line of set) {
        const [pair] = line.split(";");
        const idx = pair.indexOf("=");
        if (idx > 0) cookies.set(pair.slice(0, idx), pair.slice(idx + 1));
      }
    },
    clear() {
      cookies.clear();
    },
  };
}
async function call(path, opts = {}, cookies) {
  const headers = { "content-type": "application/json", ...(opts.headers || {}) };
  if (cookies) {
    const cookie = cookies.header();
    if (cookie) headers.cookie = cookie;
  }
  const res = await fetch(BASE + path, { ...opts, headers, redirect: "manual" });
  if (cookies) cookies.absorb(res);
  let body = null;
  const text = await res.text();
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, body, headers: res.headers };
}
async function fetchImage(path, cookies) {
  const headers = {};
  if (cookies) headers.cookie = cookies.header();
  const res = await fetch(BASE + path, { headers });
  const buffer = Buffer.from(await res.arrayBuffer());
  return { status: res.status, type: res.headers.get("content-type"), bytes: buffer.length, sig: buffer.subarray(1, 4).toString("ascii") };
}

const stamp = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const owner = jar();
const email = `owner-${stamp}@example.com`;

// ---------------------------------------------------------------- signup
let r = await call(
  "/api/auth/signup",
  {
    method: "POST",
    body: JSON.stringify({
      businessName: `Test Cafe ${stamp}`,
      ownerName: "Test Owner",
      email,
      password: "password123",
      category: "Café",
      timezone: "Asia/Kolkata",
      cardConfig: {
        schemaVersion: 1,
        title: "Test Rewards",
        description: "Collect stamps",
        businessLogoUrl: null,
        cardType: "stamps",
        stampCount: 4,
        pointsPerVisit: 10,
        pointsRewardThreshold: 100,
        rewardTitle: "Free coffee",
        rewardDescription: "One free coffee",
        welcomeStamp: true,
        backgroundColor: "#141619",
        textColor: "#f8fafc",
        accentColor: "#a3e635",
        pattern: "rings",
        icon: "coffee",
        stampAppearance: "seal",
      },
    }),
  },
  owner
);
record("signup", r.status === 201 && r.body?.businessId, `${r.status} ${JSON.stringify(r.body)?.slice(0, 160)}`);
const businessId = r.body?.businessId;
record(
  "signup returns persisted enrollment QR",
  typeof r.body?.qrDataUrl === "string" && r.body.qrDataUrl.startsWith(`/api/businesses/${businessId}/qr-image?file=`),
  r.body?.qrDataUrl?.slice(0, 80)
);

// ---------------------------------------------------------------- QR images
r = await call(`/api/businesses/${businessId}/enrollment-qr`, {}, owner);
record(
  "enrollment-qr",
  r.status === 200 &&
    typeof r.body?.qrUrl === "string" &&
    r.body.qrUrl.startsWith(`/api/businesses/${businessId}/qr-image?file=`) &&
    r.body?.enrollUrl?.includes("/enroll?token="),
  `${r.status} ${r.body?.qrUrl?.slice(0, 60)}`
);
const enrollUrlBefore = r.body?.enrollUrl;
const enrollQrBefore = r.body?.qrUrl;
let img = await fetchImage(r.body?.qrUrl, owner);
record("enrollment QR PNG served", img.status === 200 && img.type === "image/png" && img.sig === "PNG", `${img.status} ${img.type} ${img.bytes}B`);

r = await call(`/api/businesses/${businessId}/enrollment-qr`, {}, owner);
record(
  "enrollment QR reused on second load",
  r.status === 200 && r.body?.qrUrl === enrollQrBefore && r.body?.enrollUrl === enrollUrlBefore,
  r.body?.qrUrl?.slice(0, 60)
);

r = await call(`/api/businesses/${businessId}/qr-hub`, {}, owner);
record(
  "qr-hub GET",
  r.status === 200 &&
    Boolean(r.body?.publicCode) &&
    r.body?.hubUrl?.includes("/b/") &&
    r.body?.qrUrl?.startsWith(`/api/businesses/${businessId}/qr-image?file=`),
  String(r.status)
);
const oldCode = r.body?.publicCode;
const hubQrBefore = r.body?.qrUrl;
img = await fetchImage(hubQrBefore, owner);
record("hub QR PNG served", img.status === 200 && img.type === "image/png" && img.sig === "PNG", `${img.status} ${img.bytes}B`);

// Concurrent GETs must not create duplicate active QR codes.
const concurrentHub = await Promise.all(
  Array.from({ length: 10 }, () => call(`/api/businesses/${businessId}/qr-hub`, {}, owner))
);
record(
  "concurrent qr-hub GET stable",
  concurrentHub.every((x) => x.status === 200 && x.body?.publicCode === oldCode),
  [...new Set(concurrentHub.map((x) => x.body?.publicCode))].join(",")
);

r = await call("/api/b/" + oldCode);
record("hub public resolve", r.status === 200 && r.body?.program?.id, String(r.status));
const hub = r.body;

// QR image requires auth
img = await fetchImage(hubQrBefore);
record("QR image requires auth", img.status === 401, String(img.status));

// ---------------------------------------------------------------- enrollment
const enrollResults = await Promise.all(
  Array.from({ length: 3 }, (_, i) =>
    call("/api/enroll", {
      method: "POST",
      body: JSON.stringify({
        token: hub.enrollToken,
        fullName: `Customer ${i}`,
        email: `cust-${stamp}-${i}@example.com`,
        marketingConsent: true,
      }),
    })
  )
);
record("enroll x3", enrollResults.every((x) => x.status === 201), enrollResults.map((x) => x.status).join(","));
const cards = enrollResults.map((x) => x.body);
record(
  "card code is 64-bit",
  /^FV-[0-9A-F]{16}$/.test(cards[0]?.cardCode || ""),
  cards[0]?.cardCode
);

r = await call("/api/c/" + cards[0].publicToken);
record("public card fetch", r.status === 200 && r.body?.card?.cardCode && r.body?.staffScanToken, String(r.status));
const card0 = r.body;

// ---------------------------------------------------------------- staff invite
const staffJar = jar();
const staffEmail = `staff-${stamp}@example.com`;
r = await call(
  `/api/businesses/${businessId}/staff`,
  { method: "POST", body: JSON.stringify({ email: staffEmail, displayName: "Counter Staff", role: "staff" }) },
  owner
);
record(
  "staff invite returns local temporary password",
  r.status === 201 && typeof r.body?.temporaryPassword === "string" && r.body.temporaryPassword.length >= 10,
  `${r.status}`
);
const staffTempPassword = r.body?.temporaryPassword;

r = await call(
  "/api/auth/login",
  { method: "POST", body: JSON.stringify({ email: staffEmail, password: staffTempPassword }) },
  staffJar
);
record("staff can log in with temporary password", r.status === 200, String(r.status));

r = await call(
  "/api/staff/verify-card",
  { method: "POST", body: JSON.stringify({ businessId, qrTokenOrCode: card0.card.cardCode }) },
  staffJar
);
record("staff verifies by card code", r.status === 200 && r.body?.card?.id === card0.card.id, String(r.status));

r = await call(`/api/businesses/${businessId}/qr-hub`, { method: "POST" }, staffJar);
record("staff cannot regenerate hub QR", r.status === 403, String(r.status));

// ---------------------------------------------------------------- platform surface
r = await call("/api/health");
record(
  "health check",
  r.status === 200 && r.body?.ok === true && r.body?.database?.connected === true,
  `${r.status} ${r.body?.database?.provider}`
);

r = await call("/api/me/businesses", {}, owner);
record(
  "me businesses",
  r.status === 200 && r.body?.memberships?.some((m) => m.business_id === businessId),
  `${r.status} count=${r.body?.memberships?.length}`
);

r = await call(
  `/api/businesses/${businessId}/profile`,
  {
    method: "PATCH",
    body: JSON.stringify({
      name: `Test Cafe ${stamp}`,
      category: "Café",
      timezone: "Asia/Kolkata",
      whatsapp: "+91 98765 43210",
      description: "Updated through e2e",
    }),
  },
  owner
);
record("profile update", r.status === 200 && r.body?.ok === true, String(r.status));

r = await call(`/api/businesses/${businessId}/dashboard`, {}, owner);
record(
  "profile update visible in dashboard",
  r.status === 200 && r.body?.business?.whatsapp === "+91 98765 43210",
  `whatsapp=${r.body?.business?.whatsapp}`
);

const updatedCardConfig = {
  schemaVersion: 1,
  title: "Updated Rewards",
  description: "Collect stamps",
  businessLogoUrl: null,
  cardType: "stamps",
  stampCount: 4,
  pointsPerVisit: 10,
  pointsRewardThreshold: 100,
  rewardTitle: "Free croissant",
  rewardDescription: "One free croissant",
  welcomeStamp: true,
  backgroundColor: "#141619",
  textColor: "#f8fafc",
  accentColor: "#a3e635",
  pattern: "rings",
  icon: "coffee",
  stampAppearance: "seal",
};
r = await call(
  "/api/cards/template",
  { method: "PUT", body: JSON.stringify({ businessId, config: updatedCardConfig }) },
  owner
);
record(
  "card template update",
  r.status === 200 && Boolean(r.body?.programId) && r.body?.config?.rewardTitle === "Free croissant",
  String(r.status)
);
r = await call(`/api/businesses/${businessId}/dashboard`, {}, owner);
record(
  "card template update visible in dashboard",
  r.status === 200 && r.body?.template?.config?.rewardTitle === "Free croissant",
  r.body?.template?.config?.rewardTitle
);

const card1Public = await call("/api/c/" + cards[1].publicToken);
const unsubDb = new DatabaseSync(DB_FILE);
const unsubRow = unsubDb
  .prepare("SELECT unsubscribe_token FROM customers WHERE email = ?")
  .get(`cust-${stamp}-1@example.com`);
unsubDb.close();
r = await call(`/api/unsubscribe?token=${encodeURIComponent(unsubRow?.unsubscribe_token || "")}`);
record("unsubscribe", r.status === 200 && r.body?.unsubscribed === true, String(r.status));
r = await call(
  `/api/businesses/${businessId}/notifications`,
  {
    method: "POST",
    body: JSON.stringify({
      customerId: card1Public.body?.customer?.id,
      channel: "email",
      subject: "Post-unsubscribe",
      dedupeKey: `notify-${stamp}-after-unsub`,
    }),
  },
  owner
);
record(
  "notification skips unsubscribed customer",
  r.status === 201 && r.body?.status === "skipped_unsubscribed",
  `${r.status} ${r.body?.status}`
);

const customer0Id = card0.customer.id;
const dedupe = `notify-${stamp}`;
r = await call(
  `/api/businesses/${businessId}/notifications`,
  {
    method: "POST",
    body: JSON.stringify({
      customerId: customer0Id,
      channel: "email",
      subject: "Thanks for visiting",
      dedupeKey: dedupe,
    }),
  },
  owner
);
record("notification queued", r.status === 201 && r.body?.status === "queued", `${r.status} ${r.body?.status}`);

r = await call(
  `/api/businesses/${businessId}/notifications`,
  {
    method: "POST",
    body: JSON.stringify({
      customerId: customer0Id,
      channel: "email",
      subject: "Thanks for visiting",
      dedupeKey: dedupe,
    }),
  },
  owner
);
record("notification deduplicated", r.status === 200 && r.body?.duplicate === true, `${r.status}`);

r = await call(
  `/api/businesses/${businessId}/notifications`,
  {
    method: "POST",
    body: JSON.stringify({
      customerId: customer0Id,
      channel: "sms",
      subject: "Thanks",
      dedupeKey: `${dedupe}-sms`,
    }),
  },
  owner
);
record("sms notification reports unconfigured", r.status === 501, String(r.status));

const png1x1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);
let form = new FormData();
form.append("file", new Blob([png1x1], { type: "image/png" }), "logo.png");
let res = await fetch(`${BASE}/api/businesses/${businessId}/logo`, {
  method: "POST",
  headers: { cookie: owner.header() },
  body: form,
});
owner.absorb(res);
let logoJson = await res.json().catch(() => null);
record("logo upload", res.status === 201 && typeof logoJson?.logoUrl === "string", String(res.status));
if (logoJson?.logoUrl) {
  img = await fetchImage(logoJson.logoUrl);
  record("logo served", img.status === 200 && img.type === "image/png" && img.sig === "PNG", `${img.status} ${img.bytes}B`);
}

form = new FormData();
form.append("file", new Blob([Buffer.from("not an image")], { type: "image/png" }), "bad.png");
res = await fetch(`${BASE}/api/businesses/${businessId}/logo`, {
  method: "POST",
  headers: { cookie: owner.header() },
  body: form,
});
owner.absorb(res);
record("logo rejects spoofed image", res.status === 400, String(res.status));

r = await call("/api/places", { method: "POST", body: JSON.stringify({ query: "x" }) });
record("places validates query", r.status === 400 && Array.isArray(r.body?.places), String(r.status));

r = await call("/api/auth/resend", {
  method: "POST",
  body: JSON.stringify({ email: "nobody@example.com" }),
});
record("resend rejects in local mode", r.status === 400, String(r.status));

r = await call("/api/landing", {
  method: "POST",
  body: JSON.stringify({ utm_source: "e2e", utm_campaign: "hardening" }),
});
record(
  "landing attribution",
  r.status === 200 && typeof r.body?.key === "string" && r.body?.tagged === true,
  `${r.status}`
);

r = await call("/api/enroll", {
  method: "POST",
  body: JSON.stringify({
    token: `${hub.enrollToken.slice(0, -2)}xx`,
    fullName: "Tampered",
    email: `tampered-${stamp}@example.com`,
  }),
});
record("enroll rejects tampered token", r.status === 403, String(r.status));

r = await call(`/api/c/${cards[0].publicToken}/wallet/apple`, { method: "POST" });
record("apple wallet disabled", r.status === 501, String(r.status));
r = await call(`/api/c/${cards[0].publicToken}/wallet/google`, { method: "POST" });
record("google wallet reports unconfigured", r.status === 501, String(r.status));

r = await call("/api/admin/overview", {}, owner);
record(
  "admin overview",
  r.status === 200 && r.body?.stats?.totalBusinesses >= 1 && r.body?.stats?.totalCustomers >= 3,
  `businesses=${r.body?.stats?.totalBusinesses} customers=${r.body?.stats?.totalCustomers}`
);

r = await call(
  "/api/staff/verify-card",
  { method: "POST", body: JSON.stringify({ businessId, qrTokenOrCode: card0.staffScanToken }) },
  owner
);
record("staff verify QR", r.status === 200 && r.body?.card?.id === card0.card.id, String(r.status));

r = await call(
  "/api/staff/verify-card",
  {
    method: "POST",
    body: JSON.stringify({ businessId, qrTokenOrCode: card0.staffScanToken.slice(0, -2) + "xx" }),
  },
  owner
);
record("staff reject tampered QR", r.status === 403, String(r.status));

let tx = await call(
  "/api/staff/transactions",
  { method: "POST", body: JSON.stringify({ businessId, customerCardId: card0.card.id, amount: 1, idempotencyKey: `tx-${stamp}-a` }) },
  owner
);
record("stamp award", tx.status === 201 && tx.body?.stampBalance === 2, `${tx.status} balance=${tx.body?.stampBalance}`);

const tx2 = await call(
  "/api/staff/transactions",
  { method: "POST", body: JSON.stringify({ businessId, customerCardId: card0.card.id, amount: 1, idempotencyKey: `tx-${stamp}-a` }) },
  owner
);
record(
  "idempotent replay",
  tx2.status === 200 && tx2.body?.duplicate === true && tx2.body?.stampBalance === 2,
  `${tx2.status} balance=${tx2.body?.stampBalance}`
);

tx = await call(
  "/api/staff/transactions",
  { method: "POST", body: JSON.stringify({ businessId, customerCardId: card0.card.id, amount: 2, idempotencyKey: `tx-${stamp}-b` }) },
  owner
);
record("reward unlock", tx.status === 201 && Boolean(tx.body?.unlockedRewardId), `${tx.status} balance=${tx.body?.stampBalance}`);
const rewardId = tx.body?.unlockedRewardId;

r = await call(
  "/api/staff/redeem",
  { method: "POST", body: JSON.stringify({ businessId, rewardId, idempotencyKey: `rd-${stamp}-a` }) },
  owner
);
record("reward redeem", r.status === 201 && r.body?.stampBalance === 0, `${r.status} balance=${r.body?.stampBalance}`);

r = await call(
  "/api/staff/redeem",
  { method: "POST", body: JSON.stringify({ businessId, rewardId, idempotencyKey: `rd-${stamp}-a` }) },
  owner
);
record("reward redeem idempotent", r.status === 200 && r.body?.duplicate === true, `${r.status}`);

// ---------------------------------------------------------------- dashboard
r = await call(`/api/businesses/${businessId}/dashboard`, {}, owner);
record(
  "dashboard",
  r.status === 200 &&
    r.body?.business?.id === businessId &&
    r.body?.metrics?.totalCustomers >= 3 &&
    r.body?.metrics?.totalStampsAwarded >= 5 &&
    r.body?.metrics?.totalRewardsRedeemed === 1,
  `${r.status} customers=${r.body?.metrics?.totalCustomers} stamps=${r.body?.metrics?.totalStampsAwarded} redeemed=${r.body?.metrics?.totalRewardsRedeemed}`
);

// ---------------------------------------------------------------- regenerate
r = await call(`/api/businesses/${businessId}/qr-hub`, { method: "POST" }, owner);
record(
  "qr-hub regenerate",
  r.status === 201 && r.body?.publicCode && r.body.publicCode !== oldCode && r.body?.qrUrl?.startsWith(`/api/businesses/${businessId}/qr-image?file=`) && r.body?.revokedCount >= 1,
  `${r.status} revoked=${r.body?.revokedCount}`
);
const newCode = r.body?.publicCode;
r = await call("/api/b/" + oldCode);
record("old hub revoked", r.status === 410, String(r.status));
r = await call("/api/b/" + newCode);
record("new hub active", r.status === 200, String(r.status));

// ---------------------------------------------------------------- tenant isolation
const owner2 = jar();
const email2 = `owner2-${stamp}@example.com`;
r = await call(
  "/api/auth/signup",
  {
    method: "POST",
    body: JSON.stringify({
      businessName: `Second Cafe ${stamp}`,
      ownerName: "Owner Two",
      email: email2,
      password: "password123",
      category: "Café",
      timezone: "UTC",
    }),
  },
  owner2
);
const business2 = r.body?.businessId;
r = await call(`/api/businesses/${businessId}/dashboard`, {}, owner2);
record("cross-tenant dashboard blocked", r.status === 403, String(r.status));
r = await call(
  "/api/staff/transactions",
  { method: "POST", body: JSON.stringify({ businessId, customerCardId: card0.card.id, amount: 1, idempotencyKey: `tx-cross-${stamp}` }) },
  owner2
);
record("cross-tenant stamp blocked", r.status === 403, String(r.status));
r = await call(`/api/businesses/${businessId}/enrollment-qr`, {}, owner2);
record("cross-tenant QR blocked", r.status === 403, String(r.status));
r = await call(`/api/businesses/${businessId}/qr-hub`, { method: "POST" }, owner2);
record("cross-tenant QR regenerate blocked", r.status === 403, String(r.status));

r = await call(
  `/api/businesses/${businessId}/profile`,
  {
    method: "PATCH",
    body: JSON.stringify({ name: "Hijacked Cafe", category: "Café", timezone: "UTC" }),
  },
  owner2
);
record("cross-tenant profile update blocked", r.status === 403, String(r.status));

const owner3 = jar();
r = await call(
  "/api/auth/signup",
  {
    method: "POST",
    body: JSON.stringify({
      businessName: `Duplicate Cafe ${stamp}`,
      ownerName: "Duplicate Owner",
      email: email2,
      password: "password123",
      category: "Café",
      timezone: "UTC",
    }),
  },
  owner3
);
record("duplicate signup email rejected", r.status === 409, String(r.status));

r = await call("/api/admin/overview", {}, owner2);
record(
  "admin overview counts all businesses",
  r.status === 200 && r.body?.stats?.totalBusinesses >= 2,
  `businesses=${r.body?.stats?.totalBusinesses}`
);

// Suspension must revoke the public hub and block new enrollments.
const hub2 = await call(`/api/businesses/${business2}/qr-hub`, {}, owner2);
const code2 = hub2.body?.publicCode;
const public2 = await call(`/api/b/${code2}`);
const enrollToken2 = public2.body?.enrollToken;
let adminDb = new DatabaseSync(DB_FILE);
adminDb.prepare("UPDATE businesses SET status = 'suspended' WHERE id = ?").run(business2);
adminDb.close();
r = await call(`/api/b/${code2}`);
record("suspended business hub 410", r.status === 410, String(r.status));
r = await call("/api/enroll", {
  method: "POST",
  body: JSON.stringify({
    token: enrollToken2,
    fullName: "Suspended Customer",
    email: `suspended-${stamp}@example.com`,
  }),
});
record("suspended business enrollment blocked", r.status === 404 || r.status === 410, String(r.status));
adminDb = new DatabaseSync(DB_FILE);
adminDb.prepare("UPDATE businesses SET status = 'active' WHERE id = ?").run(business2);
adminDb.close();
r = await call(`/api/b/${code2}`);
record("reactivated business hub active", r.status === 200, String(r.status));

// ---------------------------------------------------------------- concurrency
const dupEmail = `dup-${stamp}@example.com`;
const dupResults = await Promise.all(
  Array.from({ length: 12 }, () =>
    call("/api/enroll", {
      method: "POST",
      body: JSON.stringify({ token: hub.enrollToken, fullName: "Dup Customer", email: dupEmail }),
    })
  )
);
const tokens = new Set(dupResults.map((x) => x.body?.publicToken).filter(Boolean));
record(
  "concurrent duplicate enrollment -> one card",
  dupResults.every((x) => x.status === 200 || x.status === 201) && tokens.size === 1,
  `statuses=${[...new Set(dupResults.map((x) => x.status))]} tokens=${tokens.size}`
);

const card1 = await call("/api/c/" + cards[1].publicToken);
const conc = await Promise.all(
  Array.from({ length: 15 }, (_, i) =>
    call(
      "/api/staff/transactions",
      {
        method: "POST",
        body: JSON.stringify({ businessId, customerCardId: card1.body.card.id, amount: 1, idempotencyKey: `conc-${stamp}-${i}` }),
      },
      owner
    )
  )
);
record("concurrent stamping 15x", conc.every((x) => x.status === 201), conc.map((x) => x.status).join(","));
r = await call("/api/c/" + cards[1].publicToken);
record("concurrent stamp balances exact", r.body?.card?.stampBalance === 16, `balance=${r.body?.card?.stampBalance}`);

// ---------------------------------------------------------------- scale batch
const BATCH = 120;
const batch = [];
for (let i = 0; i < BATCH; i += 12) {
  const chunk = await Promise.all(
    Array.from({ length: 12 }, (_, j) => {
      const n = i + j;
      return call("/api/enroll", {
        method: "POST",
        body: JSON.stringify({
          token: hub.enrollToken,
          fullName: `Scale Customer ${n}`,
          email: `scale-${stamp}-${n}@example.com`,
        }),
      });
    })
  );
  batch.push(...chunk);
}
const batchOk = batch.filter((x) => x.status === 201).length;
const batchCodes = new Set(batch.map((x) => x.body?.cardCode).filter(Boolean));
record(
  `enroll ${BATCH} customers in batches`,
  batchOk === BATCH && batchCodes.size === BATCH,
  `created=${batchOk} uniqueCodes=${batchCodes.size} statuses=${[...new Set(batch.map((x) => x.status))]}`
);

r = await call(`/api/businesses/${businessId}/dashboard`, {}, owner);
record(
  "dashboard counters after batch",
  r.status === 200 && r.body?.metrics?.totalCustomers === 3 + 1 + BATCH,
  `customers=${r.body?.metrics?.totalCustomers}`
);

// ---------------------------------------------------------------- auth
r = await call("/api/auth/logout", { method: "POST" }, staffJar);
record("logout", r.status === 200, String(r.status));
staffJar.clear();
r = await call(`/api/businesses/${businessId}/dashboard`, {}, staffJar);
record("session cleared after logout", r.status === 401, String(r.status));

r = await call(`/api/businesses/${businessId}/dashboard`);
record("unauth dashboard 401", r.status === 401, String(r.status));

// ---------------------------------------------------------------- summary
console.log("\nSUMMARY", results.filter((x) => x.ok).length, "/", results.length);
const failed = results.filter((x) => !x.ok);
if (failed.length) {
  console.log("FAILED:", failed.map((x) => x.name).join(" | "));
  process.exitCode = 1;
}
