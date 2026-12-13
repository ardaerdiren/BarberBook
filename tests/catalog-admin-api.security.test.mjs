import assert from "node:assert/strict";
import "dotenv/config";
import test from "node:test";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/app/lib/auth/dal") {
      return { url: new URL("./stubs/catalog-admin-auth.mjs", import.meta.url).href, shortCircuit: true };
    }
    if (specifier === "@/app/lib/auth/request-security") {
      return { url: new URL("./stubs/catalog-request-security.mjs", import.meta.url).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const [{ POST: createBarber }, { PATCH: updateBarber }, { PUT: assignServices }, { POST: createService }, { PATCH: updateService }] = await Promise.all([
  import("../app/api/admin/barbers/route.ts"),
  import("../app/api/admin/barbers/[barberId]/route.ts"),
  import("../app/api/admin/barbers/[barberId]/services/route.ts"),
  import("../app/api/admin/services/route.ts"),
  import("../app/api/admin/services/[serviceId]/route.ts"),
]);

function request(path, body, { origin = "http://localhost", contentType = "application/json" } = {}) {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { host: "localhost", origin, ...(contentType ? { "content-type": contentType } : {}) },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

test("catalog mutations reject unauthorized callers before writing", async () => {
  process.env.CATALOG_TEST_ADMIN_AUTH = "deny";
  const candidates = [
    createBarber(request("/api/admin/barbers", { name: "Usta Test" })),
    updateBarber(request("/api/admin/barbers/test-id", { name: "Usta Test" }), { params: Promise.resolve({ barberId: "test-id" }) }),
    assignServices(request("/api/admin/barbers/test-id/services", { serviceIds: [] }), { params: Promise.resolve({ barberId: "test-id" }) }),
    createService(request("/api/admin/services", { name: "Kesim", price: 100, durationMinutes: 30 })),
    updateService(request("/api/admin/services/test-id", { price: 200 }), { params: Promise.resolve({ serviceId: "test-id" }) }),
  ];
  const responses = await Promise.all(candidates);
  assert.deepEqual(responses.map((response) => response.status), [401, 401, 401, 401, 401]);
});

test("catalog mutations reject cross-origin, malformed and invalid input", async () => {
  process.env.CATALOG_TEST_ADMIN_AUTH = "allow";
  const originFailure = await createBarber(request("/api/admin/barbers", { name: "Usta Test" }, { origin: "https://attacker.invalid" }));
  assert.equal(originFailure.status, 403);
  const malformedJson = await createBarber(request("/api/admin/barbers", "{", {}));
  assert.equal(malformedJson.status, 400);
  const invalidBarber = await createBarber(request("/api/admin/barbers", { name: " " }));
  assert.equal(invalidBarber.status, 400);
  const invalidAssignment = await assignServices(request("/api/admin/barbers/test-id/services", { serviceIds: ["x", "x"] }), { params: Promise.resolve({ barberId: "test-id" }) });
  assert.equal(invalidAssignment.status, 400);
  const invalidService = await createService(request("/api/admin/services", { name: "Hizmet", price: -2, durationMinutes: 30 }));
  assert.equal(invalidService.status, 400);
  const invalidPatch = await updateService(request("/api/admin/services/test-id", { durationMinutes: "otuz" }), { params: Promise.resolve({ serviceId: "test-id" }) });
  assert.equal(invalidPatch.status, 400);
});
