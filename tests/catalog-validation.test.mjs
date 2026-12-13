import assert from "node:assert/strict";
import test from "node:test";
import {
  parseBarberInput,
  parseBarberPatch,
  parseServiceIds,
  parseServiceInput,
  parseServicePatch,
} from "../app/lib/admin/catalog-validation.ts";
import { barbers, seedBarberServiceAssignments, seedCatalog, services } from "../prisma/seed-catalog.ts";

test("barber and service catalog input is normalized and bounded", () => {
  assert.deepEqual(parseBarberInput({ name: "  Berber   İki  " }), { name: "Berber İki", isActive: true });
  assert.deepEqual(parseBarberPatch({ name: " Berber 1 ", isActive: false }), { name: "Berber 1", isActive: false });
  assert.equal(parseBarberPatch({ isActive: "false" }), null);
  assert.equal(parseBarberInput({ name: "<script>".repeat(20) }), null);
  assert.deepEqual(parseServiceInput({ name: "Saç Kesimi", price: 700, durationMinutes: 30 }), {
    name: "Saç Kesimi", price: 700, durationMinutes: 30, isActive: true,
  });
  assert.equal(parseServiceInput({ name: "Bakım", price: -1, durationMinutes: 10 }), null);
  assert.equal(parseServicePatch({ durationMinutes: 0 }), null);
  assert.equal(parseServicePatch({ price: 100, extra: true }), null);
});

test("assignment API input rejects duplicate or malformed IDs", () => {
  assert.deepEqual(parseServiceIds({ serviceIds: ["service-a", "service-b"] }), ["service-a", "service-b"]);
  assert.deepEqual(parseServiceIds({ serviceIds: [] }), []);
  assert.equal(parseServiceIds({ serviceIds: ["service-a", "service-a"] }), null);
  assert.equal(parseServiceIds({ serviceIds: ["service-a", 2] }), null);
  assert.equal(parseServiceIds({ serviceIds: [], extra: true }), null);
});

test("seed creates every initial combination with duplicate skipping", async () => {
  let captured;
  const tx = { barberService: { createMany: async (input) => { captured = input; return { count: input.data.length }; } } };
  const result = await seedBarberServiceAssignments(tx);
  assert.equal(result.count, 15);
  assert.equal(captured.data.length, barbers.length * services.length);
  assert.equal(captured.skipDuplicates, true);
  assert.equal(new Set(captured.data.map(({ barberId, serviceId }) => `${barberId}:${serviceId}`)).size, 15);
});

test("re-running seed does not overwrite catalog edits", async () => {
  const barberUpserts = [];
  const serviceUpserts = [];
  let assignmentInput;
  const tx = {
    barber: { upsert: async (input) => barberUpserts.push(input) },
    service: { upsert: async (input) => serviceUpserts.push(input) },
    barberService: { createMany: async (input) => { assignmentInput = input; return { count: 0 }; } },
  };
  await seedCatalog(tx);
  assert.equal(barberUpserts.length, barbers.length);
  assert.equal(serviceUpserts.length, services.length);
  assert.ok([...barberUpserts, ...serviceUpserts].every(({ update }) => Object.keys(update).length === 0));
  assert.equal(assignmentInput.skipDuplicates, true);
});
