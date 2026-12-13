import assert from "node:assert/strict";
import "dotenv/config";
import test from "node:test";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    const aliases = {
      "@/app/lib/prisma": "./stubs/admin-login-prisma.mjs",
      "@/app/lib/booking/abuse-utils": "../app/lib/booking/abuse-utils.ts",
      "@/app/lib/auth/login-attempts": "../app/lib/auth/login-attempts.ts",
      "@/app/lib/auth/password": "./stubs/admin-login-password.mjs",
      "@/app/lib/auth/session": "./stubs/admin-login-session.mjs",
      "@/app/lib/auth/request-security": "../app/lib/auth/request-security.ts",
      "@/app/lib/admin/security-event-writer": "./stubs/admin-login-events.mjs",
    };
    if (specifier === "server-only") {
      return { url: new URL("./stubs/server-only.cjs", import.meta.url).href, shortCircuit: true };
    }
    if (specifier === "next/headers") {
      return { url: new URL("./stubs/admin-login-next-headers.mjs", import.meta.url).href, shortCircuit: true };
    }
    if (specifier in aliases) {
      return { url: new URL(aliases[specifier], import.meta.url).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const [attempts, mockPrisma, mockSessions, mockEvents, route, actualPassword] = await Promise.all([
  import("../app/lib/auth/login-attempts.ts"),
  import("./stubs/admin-login-prisma.mjs"),
  import("./stubs/admin-login-session.mjs"),
  import("./stubs/admin-login-events.mjs"),
  import("../app/api/admin/login/route.ts"),
  import("../app/lib/auth/password.ts"),
]);

process.env.NODE_ENV = "test";
globalThis.__adminLoginCookieStore = {
  get: () => undefined,
  set() {},
};

function request(username = "adminarda", password = "incorrect-test-password") {
  return new Request("http://localhost/api/admin/login", {
    method: "POST",
    headers: {
      host: "localhost",
      origin: "http://localhost",
      "content-type": "application/json",
    },
    body: JSON.stringify({ username, password }),
  });
}

test("admin persistent login limits, concurrency, generic errors, and success reset", async () => {
  const passwordHash = await actualPassword.hashPassword("Safe-test-passphrase-2026");
  assert.equal(await actualPassword.verifyPassword("Safe-test-passphrase-2026", passwordHash), true);
  assert.equal(await actualPassword.verifyPassword("Different-test-passphrase", passwordHash), false);

  mockPrisma.resetAdminLoginPrisma();
  for (let index = 0; index < attempts.ADMIN_LOGIN_IP_LIMIT; index += 1) {
    const reservation = await attempts.reserveAdminLoginAttempt("198.51.100.20", `candidate${index}`);
    assert.equal(reservation.status, "reserved");
    await attempts.markAdminLoginAttemptFailed(reservation);
  }

  const blocked = await attempts.reserveAdminLoginAttempt("198.51.100.20", "anothercandidate");
  assert.equal(blocked.status, "rate_limited");
  assert.equal(blocked.scope, "ip");
  assert.ok(blocked.retryAfterSeconds > 0);

  const rows = mockPrisma.getAdminLoginAttemptRows();
  assert.equal(rows.length, attempts.ADMIN_LOGIN_IP_LIMIT);
  assert.ok(rows.every((row) => row.status === "FAILED"));
  assert.ok(!JSON.stringify(rows).includes("198.51.100.20"));
  assert.ok(!JSON.stringify(rows).includes("candidate0"));

  mockPrisma.resetAdminLoginPrisma();
  for (let index = 0; index < attempts.ADMIN_LOGIN_USERNAME_LIMIT; index += 1) {
    const reservation = await attempts.reserveAdminLoginAttempt(`198.51.100.${index + 1}`, "adminarda");
    assert.equal(reservation.status, "reserved");
    await attempts.markAdminLoginAttemptFailed(reservation);
  }

  const blockedUsername = await attempts.reserveAdminLoginAttempt("203.0.113.70", "adminarda");
  assert.equal(blockedUsername.status, "rate_limited");
  assert.equal(blockedUsername.scope, "username");

  mockPrisma.resetAdminLoginPrisma();
  for (let index = 0; index < 3; index += 1) {
    const reservation = await attempts.reserveAdminLoginAttempt("198.51.100.30", "adminarda");
    assert.equal(reservation.status, "reserved");
    await attempts.markAdminLoginAttemptFailed(reservation);
  }
  const successfulReservation = await attempts.reserveAdminLoginAttempt("198.51.100.30", "adminarda");
  assert.equal(successfulReservation.status, "reserved");
  await attempts.completeAdminLoginAttempt(successfulReservation);
  assert.equal(mockPrisma.getAdminLoginAttemptRows().length, 0);

  mockPrisma.resetAdminLoginPrisma();
  const results = await Promise.all(Array.from({ length: 25 }, (_, index) =>
    attempts.reserveAdminLoginAttempt("203.0.113.90", `guess${index}`),
  ));

  assert.equal(results.filter((result) => result.status === "reserved").length, attempts.ADMIN_LOGIN_IP_LIMIT);
  assert.equal(results.filter((result) => result.status === "rate_limited").length, 25 - attempts.ADMIN_LOGIN_IP_LIMIT);

  mockPrisma.resetAdminLoginPrisma();
  mockEvents.resetSecurityEvents();
  const wrongPassword = await route.POST(request("adminarda", "incorrect-test-password"));
  const wrongPasswordBody = await wrongPassword.json();
  assert.equal(wrongPassword.status, 401);
  assert.deepEqual(mockPrisma.getAdminLoginAttemptRows().map(({ status }) => status), ["FAILED"]);

  mockPrisma.resetAdminLoginPrisma();
  const unknownUsername = await route.POST(request("otheradmin", "incorrect-test-password"));
  const unknownUsernameBody = await unknownUsername.json();
  assert.equal(unknownUsername.status, 401);
  assert.deepEqual(unknownUsernameBody, wrongPasswordBody);

  mockPrisma.resetAdminLoginPrisma();
  const success = await route.POST(request("adminarda", "correct-test-password"));
  assert.equal(success.status, 200);
  assert.deepEqual(await success.json(), { admin: { id: "test-admin-id", username: "adminarda" } });
  assert.equal(mockSessions.getMockAdminSessionCookie(), "test-session-token");
  assert.equal(mockPrisma.getAdminLoginAttemptRows().length, 0);

  mockPrisma.resetAdminLoginPrisma();
  for (let index = 0; index < attempts.ADMIN_LOGIN_IP_LIMIT; index += 1) {
    const reservation = await attempts.reserveAdminLoginAttempt("127.0.0.1", `route-guess${index}`);
    assert.equal(reservation.status, "reserved");
    await attempts.markAdminLoginAttemptFailed(reservation);
  }

  const response = await route.POST(request());
  assert.equal(response.status, 429);
  assert.ok(Number(response.headers.get("retry-after")) > 0);
  assert.deepEqual(await response.json(), { error: "Çok fazla giriş denemesi yapıldı. Lütfen daha sonra tekrar deneyin." });
});
