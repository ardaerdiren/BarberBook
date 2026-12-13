import { cleanupPostgresTest } from "./postgres-test-guard.mjs";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: new URL("./server-only-stub.cjs", import.meta.url).href, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

process.env.BOOKING_SECURITY_SECRET = randomBytes(32).toString("hex");

const { prisma } = await import("../app/lib/prisma.ts");
const { Prisma } = await import("../generated/prisma/client.ts");
const { recordSecurityEvent } = await import("../app/lib/admin/security-event-writer.ts");
const { loadSecurityEventPage, parseSecurityEventFilters } = await import("../app/lib/admin/security-events.ts");
const { hashBookingIdentifier } = await import("../app/lib/booking/abuse-utils.ts");

const testIp = "203.0.113.42";
const tableName = `SecurityEventTest_${randomBytes(12).toString("hex")}`;
const relation = Prisma.raw(`"${tableName}"`);
let tableCreated = false;
let testFailure;

const tableDdl = Prisma.sql`
  CREATE TABLE public.${relation} (
    "id" TEXT PRIMARY KEY,
    "eventType" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "lastOccurredAt" TIMESTAMPTZ(3) NOT NULL,
    "occurrenceCount" INTEGER NOT NULL DEFAULT 1 CHECK ("occurrenceCount" > 0),
    "ipHash" TEXT,
    "description" VARCHAR(240) NOT NULL,
    "action" VARCHAR(60),
    "dedupeKey" TEXT NOT NULL UNIQUE
  )
`;

try {
  await prisma.$executeRaw(tableDdl);
  tableCreated = true;

  const repeatedEvent = {
    eventType: "ADMIN_LOGIN_FAILED",
    ip: testIp,
    action: "credentials_rejected",
  };
  await Promise.all(Array.from({ length: 25 }, () => recordSecurityEvent(repeatedEvent, prisma, tableName)));

  const grouped = await prisma.$queryRaw(Prisma.sql`
      SELECT "id", "eventType", "severity", "occurredAt", "lastOccurredAt",
        "occurrenceCount", "ipHash", "description", "action", "dedupeKey"
      FROM public.${relation}
    `);
  assert.equal(grouped.length, 1, "same event/IP/action in the window should be grouped into one row");
  assert.equal(grouped[0].occurrenceCount, 25, "atomic upserts must preserve concurrent occurrences from separate connections");
  assert.equal(grouped[0].ipHash, hashBookingIdentifier("ip", testIp));
  assert.notEqual(grouped[0].ipHash, testIp, "raw IP must never be stored");
  assert.equal(grouped[0].severity, "CRITICAL", "repeated admin failures must be promoted to critical severity");

  const types = [
      "BOOKING_IP_LIMIT_EXCEEDED",
      "BOOKING_HONEYPOT_TRIGGERED",
      "BOOKING_FORM_TOO_FAST",
      "BOOKING_REPEAT_PHONE_BLOCKED",
      "BOOKING_INVALID_REQUEST",
      "ADMIN_LOGIN_RATE_LIMIT_EXCEEDED",
      "ADMIN_LOGIN_INVALID_REQUEST",
    ];
  const generatedEvents = [];
  for (const type of types) {
    for (let ipIndex = 0; ipIndex < 4 && generatedEvents.length < 23; ipIndex += 1) {
      generatedEvents.push({ eventType: type, ip: `203.0.113.${ipIndex + 50}` });
    }
  }
  await Promise.all(generatedEvents.map((event) => recordSecurityEvent(event, prisma, tableName)));

  const all = await loadSecurityEventPage(
    { eventType: null, severity: null, sort: "desc", page: 1 },
    prisma,
    tableName,
  );
  assert.equal(all.totalCount, 24);
  assert.equal(all.events.length, 20);
  assert.equal(all.pageCount, 2);
  assert.ok(all.events[0].lastOccurredAt >= all.events[1].lastOccurredAt, "default ordering should place newest events first");
  const secondPage = await loadSecurityEventPage(
    { eventType: null, severity: null, sort: "asc", page: 2 },
    prisma,
    tableName,
  );
  assert.equal(secondPage.events.length, 4);

  const loginOnly = await loadSecurityEventPage(
    { eventType: "ADMIN_LOGIN_FAILED", severity: "CRITICAL", sort: "desc", page: 1 },
    prisma,
    tableName,
  );
  assert.equal(loginOnly.totalCount, 1);
  assert.equal(loginOnly.events[0].occurrenceCount, 25);
  const honeypotEvents = await loadSecurityEventPage(
    { eventType: "BOOKING_HONEYPOT_TRIGGERED", severity: "WARNING", sort: "desc", page: 1 },
    prisma,
    tableName,
  );
  assert.equal(honeypotEvents.totalCount, 4);
  const rapidFormEvents = await loadSecurityEventPage(
    { eventType: "BOOKING_FORM_TOO_FAST", severity: "WARNING", sort: "desc", page: 1 },
    prisma,
    tableName,
  );
  assert.equal(rapidFormEvents.totalCount, 4);
  const bookingRepeatEvents = await loadSecurityEventPage(
    { eventType: "BOOKING_REPEAT_PHONE_BLOCKED", severity: "WARNING", sort: "desc", page: 1 },
    prisma,
    tableName,
  );
  assert.equal(bookingRepeatEvents.totalCount, 4);
  const loginRateLimitEvents = await loadSecurityEventPage(
    { eventType: "ADMIN_LOGIN_RATE_LIMIT_EXCEEDED", severity: "CRITICAL", sort: "desc", page: 1 },
    prisma,
    tableName,
  );
  assert.equal(loginRateLimitEvents.totalCount, 3);

  const rendered = JSON.stringify(grouped[0]);
  assert.doesNotMatch(rendered, /Ayşe|05361234567|5361234567/);
  assert.doesNotMatch(rendered, new RegExp(testIp.replaceAll(".", "\\.")));

  assert.deepEqual(
    parseSecurityEventFilters({ eventType: "ADMIN_LOGIN_FAILED", severity: "WARNING", sort: "desc", page: "2" }),
    { eventType: "ADMIN_LOGIN_FAILED", severity: "WARNING", sort: "desc", page: 2 },
  );
  assert.equal(parseSecurityEventFilters({ eventType: "NOT_A_REAL_EVENT" }), null);
  assert.equal(parseSecurityEventFilters({ severity: "TRACE" }), null);
  assert.equal(parseSecurityEventFilters({ page: "0" }), null);
  console.log("PASS real PostgreSQL security-event upsert, privacy, deduplication, filtering and pagination checks");
} catch (error) {
  testFailure = error;
  throw error;
} finally {
  await cleanupPostgresTest(prisma, [
    async () => {
      if (tableCreated) await prisma.$executeRaw(Prisma.sql`DROP TABLE IF EXISTS public.${relation}`);
    },
  ], testFailure);
}
