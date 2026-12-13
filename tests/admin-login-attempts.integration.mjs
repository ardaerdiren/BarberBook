import { cleanupPostgresTest } from "./postgres-test-guard.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") {
      return { url: new URL("./server-only-stub.cjs", import.meta.url).href, shortCircuit: true };
    }
    if (specifier === "next/headers") {
      return { url: new URL("./stubs/admin-login-next-headers.mjs", import.meta.url).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

process.env.BOOKING_TRUSTED_CLIENT_IP_HEADER = "x-barberbook-test-client-ip";

const [{ prisma }, attempts, abuseUtils, route] = await Promise.all([
  import("../app/lib/prisma.ts"),
  import("../app/lib/auth/login-attempts.ts"),
  import("../app/lib/booking/abuse-utils.ts"),
  import("../app/api/admin/login/route.ts"),
]);

const uniqueSuffix = randomUUID().replaceAll("-", "");
const testIpOffset = Number.parseInt(uniqueSuffix.slice(0, 8), 16) % 131072;
const generatedTestIps = new Set();
function testIpAt(index) {
  const addressIndex = (testIpOffset + index) % 131072;
  const secondOctet = 18 + Math.floor(addressIndex / 65536);
  const thirdOctet = Math.floor((addressIndex % 65536) / 256);
  const fourthOctet = addressIndex % 256;
  const ip = `198.${secondOctet}.${thirdOctet}.${fourthOctet}`;
  if (generatedTestIps.has(ip)) throw new Error("Test IP generator produced a duplicate address.");
  generatedTestIps.add(ip);
  return ip;
}

const testIp = testIpAt(0);
const testUsername = `test-${uniqueSuffix.slice(0, 20)}`;
const cleanupIpHashes = new Set();
const cleanupUsernameHashes = new Set();
const cleanupSecurityIpHashes = new Set();
const claimedIpHashes = new Set();
const claimedUsernameHashes = new Set();
const claimedSecurityIpHashes = new Set();

async function rememberScope(ip, username) {
  const ipHash = abuseUtils.hashBookingIdentifier("admin-login-ip", ip);
  const usernameHash = abuseUtils.hashBookingIdentifier("admin-login-username", username);
  const securityIpHash = abuseUtils.hashBookingIdentifier("ip", ip);

  if (!claimedIpHashes.has(ipHash)) {
    const existing = await prisma.adminLoginAttempt.count({ where: { ipHash } });
    assert.equal(existing, 0, "generated test IP scope must be unused before the test writes");
    claimedIpHashes.add(ipHash);
  }
  if (!claimedUsernameHashes.has(usernameHash)) {
    const existing = await prisma.adminLoginAttempt.count({ where: { usernameHash } });
    assert.equal(existing, 0, "generated test username scope must be unused before the test writes");
    claimedUsernameHashes.add(usernameHash);
  }
  if (!claimedSecurityIpHashes.has(securityIpHash)) {
    const existing = await prisma.securityEvent.count({
      where: {
        ipHash: securityIpHash,
        eventType: { in: ["ADMIN_LOGIN_FAILED", "ADMIN_LOGIN_RATE_LIMIT_EXCEEDED"] },
      },
    });
    assert.equal(existing, 0, "generated test IP must have no prior admin login security events");
    claimedSecurityIpHashes.add(securityIpHash);
  }

  cleanupIpHashes.add(ipHash);
  cleanupUsernameHashes.add(usernameHash);
  cleanupSecurityIpHashes.add(securityIpHash);
}

async function reserveAttempt(ip, username) {
  await rememberScope(ip, username);
  return attempts.reserveAdminLoginAttempt(ip, username);
}

async function reserveFailure(ip, username) {
  const reservation = await reserveAttempt(ip, username);
  if (reservation.status === "reserved") {
    await attempts.markAdminLoginAttemptFailed(reservation);
  }
  return reservation;
}

function createLoginRequest(ip, username) {
  return new Request("http://localhost:3000/api/admin/login", {
    method: "POST",
    headers: {
      host: "localhost:3000",
      origin: "http://localhost:3000",
      "content-type": "application/json",
      "x-barberbook-test-client-ip": ip,
    },
    body: JSON.stringify({ username, password: "synthetic-test-password-only" }),
  });
}

test("PostgreSQL admin login attempt storage, quotas, reset, concurrency, HTTP 429 and Retry-After", async () => {
  const ipHash = abuseUtils.hashBookingIdentifier("admin-login-ip", testIp);
  const usernameHash = abuseUtils.hashBookingIdentifier("admin-login-username", testUsername);

  let testFailure;
  try {
    const firstFailure = await reserveAttempt(testIp, testUsername);
    assert.equal(firstFailure.status, "reserved");
    await attempts.markAdminLoginAttemptFailed(firstFailure);

    const storedFailure = await prisma.adminLoginAttempt.findUnique({
      where: { id: firstFailure.attemptId },
      select: { ipHash: true, usernameHash: true, status: true },
    });
    assert.deepEqual(storedFailure, { ipHash, usernameHash, status: "FAILED" });
    assert.notEqual(storedFailure.ipHash, testIp);
    assert.notEqual(storedFailure.usernameHash, testUsername);

    for (let index = 1; index < attempts.ADMIN_LOGIN_IP_LIMIT; index += 1) {
      const result = await reserveFailure(testIp, `${testUsername}-${index}`);
      assert.equal(result.status, "reserved");
    }
    const ipLimit = await reserveAttempt(testIp, `${testUsername}-blocked`);
    assert.equal(ipLimit.status, "rate_limited");
    if (ipLimit.status === "rate_limited") {
      assert.equal(ipLimit.scope, "ip");
      assert.ok(ipLimit.retryAfterSeconds > 0 && ipLimit.retryAfterSeconds <= 900);
    }

    const usernames = `${testUsername}-account`;
    for (let index = 0; index < attempts.ADMIN_LOGIN_USERNAME_LIMIT; index += 1) {
      const result = await reserveFailure(testIpAt(index + 1), usernames);
      assert.equal(result.status, "reserved");
    }
    const usernameLimit = await reserveAttempt(testIpAt(32), usernames);
    assert.equal(usernameLimit.status, "rate_limited");
    if (usernameLimit.status === "rate_limited") {
      assert.equal(usernameLimit.scope, "username");
      assert.ok(usernameLimit.retryAfterSeconds > 0 && usernameLimit.retryAfterSeconds <= 900);
    }

    const resetIp = testIpAt(11);
    const resetUsername = `${testUsername}-reset`;
    const failedBeforeSuccess = await reserveFailure(resetIp, resetUsername);
    assert.equal(failedBeforeSuccess.status, "reserved");
    const successfulReservation = await reserveAttempt(resetIp, resetUsername);
    assert.equal(successfulReservation.status, "reserved");
    if (successfulReservation.status === "reserved") {
      await attempts.completeAdminLoginAttempt(successfulReservation);
    }
    const remainingCounters = await prisma.adminLoginAttempt.count({
      where: {
        status: "FAILED",
        OR: [
          { ipHash: abuseUtils.hashBookingIdentifier("admin-login-ip", resetIp) },
          { usernameHash: abuseUtils.hashBookingIdentifier("admin-login-username", resetUsername) },
        ],
      },
    });
    assert.equal(remainingCounters, 0);

    const concurrentIp = testIpAt(12);
    const concurrentUsernames = Array.from({ length: 20 }, (_, index) => `${testUsername}-parallel-${index}`);
    for (const username of concurrentUsernames) await rememberScope(concurrentIp, username);
    const concurrentResults = await Promise.all(concurrentUsernames.map((username) =>
      reserveAttempt(concurrentIp, username),
    ));
    const accepted = concurrentResults.filter((result) => result.status === "reserved");
    assert.equal(accepted.length, attempts.ADMIN_LOGIN_IP_LIMIT);
    assert.equal(concurrentResults.filter((result) => result.status === "rate_limited").length, 20 - attempts.ADMIN_LOGIN_IP_LIMIT);
    for (const reservation of accepted) {
      await attempts.markAdminLoginAttemptFailed(reservation);
    }

    const routeIp = testIpAt(13);
    const routeIpUsername = `test-${uniqueSuffix.slice(0, 12)}-ip`;
    for (let index = 0; index < attempts.ADMIN_LOGIN_IP_LIMIT; index += 1) {
      const result = await reserveFailure(routeIp, `${routeIpUsername}${index}`);
      assert.equal(result.status, "reserved");
    }

    const ipLimitedUsername = `${routeIpUsername}blocked`;
    await rememberScope(routeIp, ipLimitedUsername);
    const ipLimitedResponse = await route.POST(createLoginRequest(routeIp, ipLimitedUsername));
    assert.equal(ipLimitedResponse.status, 429);
    const ipRetryAfter = Number(ipLimitedResponse.headers.get("Retry-After"));
    assert.ok(Number.isInteger(ipRetryAfter) && ipRetryAfter > 0 && ipRetryAfter <= 900);

    const routeUsername = `test-${uniqueSuffix.slice(0, 12)}-user`;
    for (let index = 0; index < attempts.ADMIN_LOGIN_USERNAME_LIMIT; index += 1) {
      const ip = testIpAt(index + 20);
      const result = await reserveFailure(ip, routeUsername);
      assert.equal(result.status, "reserved");
    }

    const usernameLimitedIp = testIpAt(31);
    await rememberScope(usernameLimitedIp, routeUsername);
    const usernameLimitedResponse = await route.POST(createLoginRequest(usernameLimitedIp, routeUsername));
    assert.equal(usernameLimitedResponse.status, 429);
    const usernameRetryAfter = Number(usernameLimitedResponse.headers.get("Retry-After"));
    assert.ok(Number.isInteger(usernameRetryAfter) && usernameRetryAfter > 0 && usernameRetryAfter <= 900);
  } catch (error) {
    testFailure = error;
    throw error;
  } finally {
    await cleanupPostgresTest(prisma, [
      async () => {
        if (cleanupIpHashes.size === 0 && cleanupUsernameHashes.size === 0) return;
        await prisma.adminLoginAttempt.deleteMany({
          where: {
            OR: [
              ...(cleanupIpHashes.size > 0 ? [{ ipHash: { in: [...cleanupIpHashes] } }] : []),
              ...(cleanupUsernameHashes.size > 0 ? [{ usernameHash: { in: [...cleanupUsernameHashes] } }] : []),
            ],
          },
        });
      },
      async () => {
        if (cleanupSecurityIpHashes.size === 0) return;
        await prisma.securityEvent.deleteMany({
          where: {
            ipHash: { in: [...cleanupSecurityIpHashes] },
            eventType: { in: ["ADMIN_LOGIN_FAILED", "ADMIN_LOGIN_RATE_LIMIT_EXCEEDED"] },
          },
        });
      },
    ], testFailure);
  }
});
