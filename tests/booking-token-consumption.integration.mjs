import { cleanupPostgresTest } from "./postgres-test-guard.mjs";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") {
      return { url: new URL("./stubs/server-only.cjs", import.meta.url).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const [{ prisma }, protection, utils] = await Promise.all([
  import("../app/lib/prisma.ts"),
  import("../app/lib/booking/abuse-protection.ts"),
  import("../app/lib/booking/abuse-utils.ts"),
]);

const sessionId = utils.createBookingFormSession();
const createdAt = Date.now() - 3_000;
const token = utils.createBookingFormToken(sessionId, createdAt);
const marker = `form-token:${utils.hashBookingIdentifier("form-token", token)}`;
let testFailure;

try {
  await prisma.bookingIpAttempt.deleteMany({ where: { ipHash: marker } });
  const results = await Promise.all([
    protection.consumeBookingFormToken(token, sessionId),
    protection.consumeBookingFormToken(token, sessionId),
  ]);

  assert.deepEqual([...results].sort(), ["replayed", "valid"]);
  assert.equal(await protection.consumeBookingFormToken(token, sessionId), "replayed");
  console.log("PASS PostgreSQL advisory-locked challenge token consumption is single-use under concurrency");
} catch (error) {
  testFailure = error;
  throw error;
} finally {
  await cleanupPostgresTest(prisma, [
    () => prisma.bookingIpAttempt.deleteMany({ where: { ipHash: marker } }),
  ], testFailure);
}
