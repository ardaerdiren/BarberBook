import { cleanupPostgresTest } from "./postgres-test-guard.mjs";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: new URL("./server-only-stub.cjs", import.meta.url).href, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const { prisma } = await import("../app/lib/prisma.ts");
const { Prisma } = await import("../generated/prisma/client.ts");
const relationName = `BarberBookCompletionTest_${randomBytes(12).toString("hex")}`;
const relation = Prisma.raw(`"${relationName}"`);
const migrationSchema = `BarberBookCompletionMigrationTest_${randomBytes(12).toString("hex")}`;
const migrationSchemaSql = `"${migrationSchema}"`;
let tableCreated = false;
let migrationSchemaCreated = false;
let testFailure;

const insertAppointment = (id, status, startAt, endAt, price, archivedAt = null) => prisma.$executeRaw(Prisma.sql`
  INSERT INTO public.${relation} (id, status, start_at, end_at, completed_at, price, archived_at, phone, normalized_name)
  VALUES (${id}, ${status}, ${startAt}, ${endAt}, NULL, ${price}, ${archivedAt}, '905361234567', 'ayşe yılmaz')
`);

async function completeExpired(id) {
  return prisma.$queryRaw(Prisma.sql`
    UPDATE public.${relation}
    SET status = 'COMPLETED', completed_at = GREATEST(NOW(), end_at)
    WHERE id = ${id} AND status = 'BOOKED' AND end_at <= NOW()
    RETURNING id
  `);
}

async function validateMigrationsInIsolatedSchema() {
  await prisma.$executeRawUnsafe(`CREATE SCHEMA ${migrationSchemaSql}`);
  migrationSchemaCreated = true;
  await prisma.$executeRawUnsafe(`CREATE TYPE ${migrationSchemaSql}."AppointmentStatus" AS ENUM ('BOOKED', 'CANCELLED', 'NO_SHOW')`);
  await prisma.$executeRawUnsafe(`
    CREATE TABLE ${migrationSchemaSql}."Appointment" (
      "id" TEXT PRIMARY KEY,
      "status" ${migrationSchemaSql}."AppointmentStatus" NOT NULL,
      "startAt" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
      "endAt" TIMESTAMPTZ(3) NOT NULL
    )
  `);
  await prisma.$executeRawUnsafe(`
    INSERT INTO ${migrationSchemaSql}."Appointment" ("id", "status", "endAt")
    VALUES ('legacy-booked', 'BOOKED', NOW() - INTERVAL '1 hour')
  `);

  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const migrationPaths = [
    path.join(repoRoot, "prisma/migrations/20261209100000_appointment_completed_status/migration.sql"),
    path.join(repoRoot, "prisma/migrations/20261209101000_appointment_completion_fields/migration.sql"),
  ];
  for (const migrationPath of migrationPaths) {
    const migrationSql = (await readFile(migrationPath, "utf8"))
      .replaceAll('"AppointmentStatus"', `${migrationSchemaSql}."AppointmentStatus"`)
      .replaceAll('"Appointment"', `${migrationSchemaSql}."Appointment"`);
    for (const statement of migrationSql.split(";").map((part) => part.trim()).filter(Boolean)) {
      await prisma.$executeRawUnsafe(statement);
    }
  }

  const preserved = await prisma.$queryRawUnsafe(`
    SELECT "status"::TEXT AS status, "completedAt" AS "completedAt"
    FROM ${migrationSchemaSql}."Appointment" WHERE "id" = 'legacy-booked'
  `);
  assert.equal(preserved[0].status, "BOOKED", "migration should preserve prior appointment status");
  assert.equal(preserved[0].completedAt, null, "existing rows should receive null completion timestamp");
  await assert.rejects(
    prisma.$executeRawUnsafe(`
      INSERT INTO ${migrationSchemaSql}."Appointment" ("id", "status", "endAt", "completedAt")
      VALUES ('bad-completion', 'COMPLETED', NOW(), NULL)
    `),
    "migration constraint should require a consistent completion timestamp",
  );
  await prisma.$executeRawUnsafe(`
    INSERT INTO ${migrationSchemaSql}."Appointment" ("id", "status", "endAt", "completedAt")
    VALUES ('valid-completion', 'COMPLETED', NOW() - INTERVAL '1 hour', NOW())
  `);
}

try {
  await prisma.$executeRaw(Prisma.sql`
    CREATE TABLE public.${relation} (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL CHECK (status IN ('BOOKED', 'COMPLETED', 'CANCELLED', 'NO_SHOW')),
      start_at TIMESTAMPTZ(3) NOT NULL,
      end_at TIMESTAMPTZ(3) NOT NULL,
      completed_at TIMESTAMPTZ(3),
      price INTEGER NOT NULL,
      archived_at TIMESTAMPTZ(3),
      phone TEXT NOT NULL,
      normalized_name TEXT NOT NULL,
      CHECK (
        (status = 'COMPLETED' AND completed_at IS NOT NULL AND completed_at >= end_at)
        OR (status <> 'COMPLETED' AND completed_at IS NULL)
      )
    )
  `);
  tableCreated = true;

  const databaseClock = await prisma.$queryRaw(Prisma.sql`SELECT NOW() AS now`);
  const now = databaseClock[0].now;
  const pastStart = new Date(now.getTime() - 90 * 60_000);
  const pastEnd = new Date(now.getTime() - 60 * 60_000);
  const futureStart = new Date(now.getTime() + 60 * 60_000);
  const futureEnd = new Date(now.getTime() + 90 * 60_000);
  await insertAppointment("past", "BOOKED", pastStart, pastEnd, 700, now);
  await insertAppointment("future", "BOOKED", futureStart, futureEnd, 900);
  await insertAppointment("cancelled", "CANCELLED", pastStart, pastEnd, 200);
  await insertAppointment("no-show", "NO_SHOW", pastStart, pastEnd, 300);

  assert.equal((await completeExpired("past")).length, 1, "an expired BOOKED record should be completed");
  assert.equal((await completeExpired("future")).length, 0, "a future BOOKED record must not be completed");
  assert.equal((await completeExpired("cancelled")).length, 0, "CANCELLED must not be completed");
  assert.equal((await completeExpired("no-show")).length, 0, "NO_SHOW must not be completed");
  const completed = await prisma.$queryRaw(Prisma.sql`SELECT status, completed_at FROM public.${relation} WHERE id = 'past'`);
  assert.equal(completed[0].status, "COMPLETED");
  assert.ok(completed[0].completed_at >= pastEnd);

  await insertAppointment("concurrent", "BOOKED", pastStart, pastEnd, 800);
  const outcomes = await Promise.all([completeExpired("concurrent"), completeExpired("concurrent")]);
  assert.equal(outcomes.reduce((count, rows) => count + rows.length, 0), 1, "conditional update should allow only one concurrent completion");

  await assert.rejects(
    prisma.$executeRaw(Prisma.sql`
      UPDATE public.${relation}
      SET status = 'COMPLETED', completed_at = ${new Date(now.getTime() - 120 * 60_000)}
      WHERE id = 'future'
    `),
    "completion constraint should reject completedAt earlier than appointment end",
  );

  const revenue = await prisma.$queryRaw(Prisma.sql`
    SELECT COALESCE(SUM(price), 0)::INTEGER AS total, COUNT(*)::INTEGER AS count
    FROM public.${relation}
    WHERE status = 'COMPLETED'
  `);
  assert.equal(revenue[0].total, 1500, "revenue must use price snapshots and include archived completed records");
  assert.equal(revenue[0].count, 2);

  const cooldownStatuses = await prisma.$queryRaw(Prisma.sql`
    SELECT status FROM public.${relation}
    WHERE phone = '905361234567' AND normalized_name = 'ayşe yılmaz'
      AND status IN ('BOOKED', 'COMPLETED')
  `);
  assert.ok(cooldownStatuses.some((row) => row.status === "COMPLETED"), "completed appointment remains in the customer cooldown set");
  assert.ok(cooldownStatuses.some((row) => row.status === "BOOKED"), "BOOKED appointment remains in the customer cooldown set");
  assert.equal(cooldownStatuses.some((row) => row.status === "CANCELLED" || row.status === "NO_SHOW"), false);

  await validateMigrationsInIsolatedSchema();

  console.log("PASS isolated PostgreSQL completion, concurrency, constraints, snapshot revenue, archive, cooldown and migration checks");
} catch (error) {
  testFailure = error;
  throw error;
} finally {
  await cleanupPostgresTest(prisma, [
    async () => {
      if (tableCreated) await prisma.$executeRaw(Prisma.sql`DROP TABLE IF EXISTS public.${relation}`);
    },
    async () => {
      if (migrationSchemaCreated) await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS ${migrationSchemaSql} CASCADE`);
    },
  ], testFailure);
}
