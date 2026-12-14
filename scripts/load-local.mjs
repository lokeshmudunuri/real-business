/**
 * Local load test: enrolls customers and fires concurrent stamps.
 *
 * Start the server first (see scripts/smoke-e2e.mjs) and run:
 *   npm run test:load
 * Override the customer count with LOAD_CUSTOMERS=1000.
 */
const BASE = process.env.BASE || "http://localhost:3077";
const results = [];
function record(name, ok, detail) {
  results.push({ name, ok });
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
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, body, headers: res.headers };
}

const stamp = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const owner = jar();
let r = await call(
  "/api/auth/signup",
  {
    method: "POST",
    body: JSON.stringify({
      businessName: `Load Cafe ${stamp}`,
      ownerName: "Load Owner",
      email: `load-${stamp}@example.com`,
      password: "password123",
      category: "Café",
      timezone: "Asia/Kolkata",
    }),
  },
  owner
);
record("load signup", r.status === 201, String(r.status));
const businessId = r.body?.businessId;

r = await call(`/api/businesses/${businessId}/qr-hub`, {}, owner);
const publicCode = r.body?.publicCode;
r = await call(`/api/b/${publicCode}`);
const enrollToken = r.body?.enrollToken;
record("load hub", Boolean(publicCode && enrollToken), String(r.status));

const N = Number(process.env.LOAD_CUSTOMERS || 300);
const BATCH = 25;
const loadHeaders = { "x-real-ip": "198.51.100.42" };
const started = Date.now();
const responses = [];
for (let i = 0; i < N; i += BATCH) {
  const chunk = await Promise.all(
    Array.from({ length: Math.min(BATCH, N - i) }, (_, j) => {
      const n = i + j;
      return call(
        "/api/enroll",
        {
          method: "POST",
          headers: loadHeaders,
          body: JSON.stringify({
            token: enrollToken,
            fullName: `Load Customer ${n}`,
            email: `load-${stamp}-${n}@example.com`,
            marketingConsent: true,
          }),
        }
      );
    })
  );
  responses.push(...chunk);
}
const enrollMs = Date.now() - started;
const created = responses.filter((x) => x.status === 201).length;
const failures = responses.filter((x) => x.status !== 201);
const codes = new Set(responses.map((x) => x.body?.cardCode).filter(Boolean));
record(
  `enroll ${N} customers`,
  created === N && codes.size === N,
  `${created}/${N} in ${enrollMs}ms (${Math.round((N / enrollMs) * 1000)}/s), statuses=${[
    ...new Set(responses.map((x) => x.status)),
  ].join(",")}`
);
if (failures.length) console.log("first failure:", JSON.stringify(failures[0]?.body).slice(0, 300));

r = await call(`/api/businesses/${businessId}/dashboard`, {}, owner);
record(
  "dashboard total after load",
  r.status === 200 && r.body?.metrics?.totalCustomers === N,
  `customers=${r.body?.metrics?.totalCustomers}`
);

const firstToken = responses.find((x) => x.status === 201)?.body?.publicToken;
r = await call(`/api/c/${firstToken}`);
const cardId = r.body?.card?.id;
const stampStart = Date.now();
const stampResponses = await Promise.all(
  Array.from({ length: 100 }, (_, i) =>
    call(
      "/api/staff/transactions",
      {
        method: "POST",
        body: JSON.stringify({
          businessId,
          customerCardId: cardId,
          amount: 1,
          idempotencyKey: `load-tx-${stamp}-${i}`,
        }),
      },
      owner
    )
  )
);
const stampMs = Date.now() - stampStart;
const stamped = stampResponses.filter((x) => x.status === 201).length;
const stampFailures = stampResponses.filter((x) => x.status !== 201);
record(
  "100 concurrent stamps",
  stamped === 100,
  `${stamped}/100 in ${stampMs}ms, statuses=${[
    ...new Set(stampResponses.map((x) => x.status)),
  ].join(",")}`
);
if (stampFailures.length) console.log("first stamp failure:", JSON.stringify(stampFailures[0]?.body).slice(0, 300));

r = await call(`/api/c/${firstToken}`);
record(
  "final stamp balance exact",
  r.body?.card?.stampBalance === 101,
  `balance=${r.body?.card?.stampBalance}`
);

r = await call(`/api/businesses/${businessId}/dashboard`, {}, owner);
record(
  "dashboard stamps total",
  r.status === 200 && r.body?.metrics?.totalStampsAwarded === N + 100,
  `stamps=${r.body?.metrics?.totalStampsAwarded}`
);

console.log("\nSUMMARY", results.filter((x) => x.ok).length, "/", results.length);
if (results.some((x) => !x.ok)) process.exitCode = 1;
