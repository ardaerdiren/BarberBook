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
const schemaName = `BarberBookCatalogTest_${randomBytes(12).toString("hex")}`;
const schema = `"${schemaName}"`;
let schemaCreated = false;
let testFailure;

function splitStatements(sql) {
  const statements = [];
  let start = 0;
  let inString = false;
  let dollarTag = null;
  for (let index = 0; index < sql.length; index += 1) {
    if (dollarTag) {
      if (sql.startsWith(dollarTag, index)) {
        index += dollarTag.length - 1;
        dollarTag = null;
      }
      continue;
    }
    if (inString) {
      if (sql[index] === "'" && sql[index + 1] === "'") index += 1;
      else if (sql[index] === "'") inString = false;
      continue;
    }
    if (sql[index] === "'") { inString = true; continue; }
    if (sql[index] === "$" && sql.slice(index).match(/^\$[a-zA-Z0-9_]*\$/)) {
      dollarTag = sql.slice(index).match(/^\$[a-zA-Z0-9_]*\$/)[0];
      index += dollarTag.length - 1;
      continue;
    }
    if (sql[index] === ";") {
      if (sql.slice(start, index).trim()) statements.push(sql.slice(start, index).trim());
      start = index + 1;
    }
  }
  if (sql.slice(start).trim()) statements.push(sql.slice(start).trim());
  return statements;
}

try {
  await prisma.$executeRawUnsafe(`CREATE SCHEMA ${schema}`);
  schemaCreated = true;
  await prisma.$executeRawUnsafe(`CREATE TABLE ${schema}."Barber" ("id" TEXT PRIMARY KEY, "name" TEXT NOT NULL, "isActive" BOOLEAN NOT NULL DEFAULT TRUE)`);
  await prisma.$executeRawUnsafe(`CREATE TABLE ${schema}."Service" ("id" TEXT PRIMARY KEY, "name" TEXT NOT NULL, "durationMinutes" INTEGER NOT NULL, "price" INTEGER NOT NULL, "isActive" BOOLEAN NOT NULL DEFAULT TRUE)`);
  await prisma.$executeRawUnsafe(`
    CREATE TABLE ${schema}."Appointment" (
      "id" TEXT PRIMARY KEY,
      "barberId" TEXT NOT NULL REFERENCES ${schema}."Barber"("id"),
      "serviceId" TEXT NOT NULL REFERENCES ${schema}."Service"("id"),
      "status" TEXT NOT NULL,
      "startAt" TIMESTAMPTZ(3) NOT NULL,
      "endAt" TIMESTAMPTZ(3) NOT NULL,
      "price" INTEGER NOT NULL,
      "durationMinutes" INTEGER NOT NULL
    )
  `);
  await prisma.$executeRawUnsafe(`INSERT INTO ${schema}."Barber" VALUES ('barber-a', 'Usta A', TRUE), ('barber-b', 'Usta B', TRUE), ('barber-off', 'Pasif Usta', FALSE)`);
  await prisma.$executeRawUnsafe(`INSERT INTO ${schema}."Service" VALUES ('service-a', 'Kesim A', 30, 700, TRUE), ('service-b', 'Kesim B', 40, 800, TRUE), ('service-off', 'Eski hizmet', 20, 200, FALSE)`);
  await prisma.$executeRawUnsafe(`
    INSERT INTO ${schema}."Appointment" ("id", "barberId", "serviceId", "status", "startAt", "endAt", "price", "durationMinutes")
    VALUES ('appt-a', 'barber-a', 'service-a', 'BOOKED', NOW(), NOW() + INTERVAL '30 minutes', 650, 25)
  `);

  const migrationPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "../prisma/migrations/20261209110000_barber_service_management/migration.sql");
  const migration = (await readFile(migrationPath, "utf8"))
    .replaceAll('"Appointment"', `${schema}."Appointment"`)
    .replaceAll('"Barber"', `${schema}."Barber"`)
    .replaceAll('"Service"', `${schema}."Service"`)
    .replaceAll('"BarberService"', `${schema}."BarberService"`);
  for (const statement of splitStatements(migration)) {
    await prisma.$executeRawUnsafe(statement);
  }

  const assignments = await prisma.$queryRawUnsafe(`SELECT "barberId", "serviceId" FROM ${schema}."BarberService"`);
  assert.equal(assignments.length, 4, "migration should seed only the active barber/service cross-product");
  assert.equal(assignments.some(({ barberId, serviceId }) => barberId === "barber-off" || serviceId === "service-off"), false);

  const snapshot = await prisma.$queryRawUnsafe(`SELECT "barberName", "serviceName", "price", "durationMinutes" FROM ${schema}."Appointment" WHERE "id" = 'appt-a'`);
  assert.deepEqual(snapshot[0], { barberName: "Usta A", serviceName: "Kesim A", price: 650, durationMinutes: 25 });
  await prisma.$executeRawUnsafe(`UPDATE ${schema}."Barber" SET "name" = 'Usta A Yeni' WHERE "id" = 'barber-a'`);
  await prisma.$executeRawUnsafe(`UPDATE ${schema}."Service" SET "name" = 'Kesim A Yeni', "price" = 950, "durationMinutes" = 60 WHERE "id" = 'service-a'`);
  const unchangedSnapshot = await prisma.$queryRawUnsafe(`SELECT "barberName", "serviceName", "price", "durationMinutes" FROM ${schema}."Appointment" WHERE "id" = 'appt-a'`);
  assert.deepEqual(unchangedSnapshot[0], { barberName: "Usta A", serviceName: "Kesim A", price: 650, durationMinutes: 25 });

  await prisma.$executeRawUnsafe(`
    INSERT INTO ${schema}."BarberService" ("barberId", "serviceId")
    VALUES ('barber-a', 'service-a') ON CONFLICT ("barberId", "serviceId") DO NOTHING
  `);
  const duplicateSafeCount = await prisma.$queryRawUnsafe(`SELECT COUNT(*)::INTEGER AS count FROM ${schema}."BarberService"`);
  assert.equal(duplicateSafeCount[0].count, 4, "composite key and conflict-safe inserts must prevent duplicate assignment");

  await prisma.$executeRawUnsafe(`DELETE FROM ${schema}."BarberService" WHERE "barberId" = 'barber-a' AND "serviceId" = 'service-a'`);
  const appointmentStillExists = await prisma.$queryRawUnsafe(`SELECT COUNT(*)::INTEGER AS count FROM ${schema}."Appointment" WHERE "id" = 'appt-a'`);
  assert.equal(appointmentStillExists[0].count, 1, "unassigning a pair must leave historical appointments intact");
  const assigned = await prisma.$queryRawUnsafe(`
    SELECT COUNT(*)::INTEGER AS count
    FROM ${schema}."BarberService" AS pair
    JOIN ${schema}."Barber" AS barber ON barber."id" = pair."barberId" AND barber."isActive"
    JOIN ${schema}."Service" AS service ON service."id" = pair."serviceId" AND service."isActive"
    WHERE pair."barberId" = 'barber-a' AND pair."serviceId" = 'service-a'
  `);
  assert.equal(assigned[0].count, 0, "an unassigned service must not be bookable for that barber");

  console.log("PASS isolated PostgreSQL catalog migration, active pair backfill, snapshots, assignment uniqueness and history preservation");
} catch (error) {
  testFailure = error;
  throw error;
} finally {
  await cleanupPostgresTest(prisma, [
    async () => {
      if (schemaCreated) await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    },
  ], testFailure);
}
