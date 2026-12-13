import "../tests/postgres-test-guard.mjs";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hashPassword } from "../app/lib/auth/password.ts";
import { hashBookingIdentifier } from "../app/lib/booking/abuse-utils.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { prisma } = await import("../app/lib/prisma.ts");
const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const generated = randomBytes(12).toString("hex");
const adminUsername = `e2e_${generated}`;
const adminPassword = randomBytes(24).toString("base64url");
const barberName = `E2E Barber ${generated}`;
const serviceName = `E2E Service ${generated}`;
const customerNames = ["Test Customer Alpha", "Test Customer Bravo", "Test Customer Charlie", "Test Customer Delta"];
const testIps = [0, 1, 2, 3].map((index) => `198.18.${Number.parseInt(generated.slice(index * 2, index * 2 + 2), 16)}.${index + 10}`);

const ownedAppointmentIds = new Set();
const ownedCustomerIds = new Set();
const ownedIpHashes = new Set(testIps.map((ip) => hashBookingIdentifier("ip", ip)));
const ownedTokenMarkers = new Set();
const ownedLoginUsernameHash = hashBookingIdentifier("admin-login-username", adminUsername);
let barberId;
let serviceId;
let adminId;
let server;
let serverSpawnFailed = false;
let serverOutput = "";
let safeTestDatabase = false;
let testScopesClaimed = false;
let lastHttpStatus;
let lastApiFailureCategory;
let baseUrl;
let primaryError;
let stage = "test_database_preflight";

function assertTestDatabaseIdentity(identity) {
  const address = identity?.serverAddress;
  const loopback = ["127.0.0.1", "127.0.0.1/32", "::1", "::1/128"].includes(address);
  assert.equal(identity?.databaseName, "barberbook_test", "PostgreSQL identity must be barberbook_test");
  assert.ok(loopback, "PostgreSQL server address must be loopback");
  assert.equal(identity?.serverPort, 5432, "PostgreSQL test server must use port 5432");
}

async function assertDatabaseIdentity(client) {
  const [identity] = await client.$queryRaw`
    SELECT inet_server_addr()::text AS "serverAddress",
      inet_server_port() AS "serverPort",
      current_database() AS "databaseName"
  `;
  assertTestDatabaseIdentity(identity);
}

async function findFreePort() {
  const socket = createServer();
  await new Promise((resolve, reject) => {
    socket.once("error", reject);
    socket.listen(0, "127.0.0.1", resolve);
  });
  const address = socket.address();
  if (!address || typeof address === "string") throw new Error("Could not allocate a local test port.");
  await new Promise((resolve, reject) => socket.close((error) => error ? reject(error) : resolve()));
  return address.port;
}

async function waitForServer(child, url) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (serverSpawnFailed || child.exitCode !== null) {
      const error = new Error("Local E2E server exited before becoming ready.");
      error.code = child.exitCode === null ? "SPAWN_FAILED" : `EXIT_${child.exitCode}`;
      throw error;
    }
    try {
      const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(2_000) });
      if (response.status < 500) return;
    } catch {
      // The local server may still be compiling or binding its port.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("Local E2E server did not become ready within 90 seconds.");
}

function cookiesFrom(response) {
  const lines = typeof response.headers.getSetCookie === "function"
    ? response.headers.getSetCookie()
    : [response.headers.get("set-cookie") ?? ""];
  return lines.map((value) => value.split(";", 1)[0]).filter(Boolean);
}

async function responseJson(response) {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Expected JSON response, received HTTP ${response.status}.`);
  }
}

function safeErrorMetadata(error) {
  const type = error instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(error.name)
    ? error.name
    : "UnknownError";
  const code = typeof error === "object" && error !== null && "code" in error
    && typeof error.code === "string" && /^[A-Z][A-Z0-9_]{0,39}$/.test(error.code)
    ? error.code
    : undefined;
  return {
    errorType: type,
    ...(code ? { errorCode: code } : {}),
    ...(stage === "local_http_server_startup" ? { serverExitCode: server?.exitCode ?? null, serverSignal: server?.signalCode ?? null } : {}),
    ...(Number.isInteger(lastHttpStatus) ? { lastHttpStatus } : {}),
    ...(lastApiFailureCategory ? { lastApiFailureCategory } : {}),
  };
}

function safeServerOutput() {
  const secrets = [testDatabaseUrl, adminPassword, adminUsername, process.env.BOOKING_SECURITY_SECRET]
    .filter((value) => typeof value === "string" && value.length > 0);
  let output = serverOutput;
  for (const secret of secrets) output = output.replaceAll(secret, "[REDACTED]");
  try {
    const parsedUrl = new URL(testDatabaseUrl);
    for (const secret of [parsedUrl.username, parsedUrl.password, decodeURIComponent(parsedUrl.username), decodeURIComponent(parsedUrl.password)]) {
      if (secret) output = output.replaceAll(secret, "[REDACTED]");
    }
  } catch {
    output = "";
  }
  return output.split(/\r?\n/u).filter(Boolean).slice(-8).join("\n");
}

function standardHeaders(ip, cookie) {
  return {
    origin: baseUrl,
    "sec-fetch-site": "same-origin",
    "x-barberbook-e2e-client-ip": ip,
    ...(cookie ? { cookie } : {}),
  };
}

async function createBooking({ index, startTime, phone }) {
  assert.match(phone, /^\+905\d{9}$/u, "synthetic phone fixture must match Turkish mobile format");
  const ip = testIps[index];
  const challengeResponse = await fetch(`${baseUrl}/api/booking-challenge`, {
    headers: standardHeaders(ip),
    cache: "no-store",
  });
  lastHttpStatus = challengeResponse.status;
  assert.equal(challengeResponse.status, 200, "booking challenge should be issued");
  const challenge = await responseJson(challengeResponse);
  const sessionCookie = cookiesFrom(challengeResponse).find((cookie) => cookie.startsWith("barberbook_booking_session="));
  assert.ok(sessionCookie, "booking session cookie should be set");
  assert.equal(typeof challenge.token, "string");
  ownedTokenMarkers.add(`form-token:${hashBookingIdentifier("form-token", challenge.token)}`);

  await new Promise((resolve) => setTimeout(resolve, 2_650));
  const response = await fetch(`${baseUrl}/api/appointments`, {
    method: "POST",
    headers: {
      ...standardHeaders(ip, sessionCookie),
      "content-type": "application/json",
    },
    body: JSON.stringify({
      barberId,
      serviceId,
      date: appointmentDate,
      startTime,
      customerName: customerNames[index],
      customerPhone: phone,
      bookingFormToken: challenge.token,
      company_website: "",
    }),
  });
  lastHttpStatus = response.status;
  const body = await responseJson(response);
  if (response.status >= 400) {
    const message = typeof body.error === "string" ? body.error.toLocaleLowerCase("tr-TR") : "";
    lastApiFailureCategory = message.startsWith("barberid,") ? "required-fields"
      : message.includes("telefon") ? "phone-validation"
      : message.includes("form") || message.includes("doğrulama") ? "form-validation"
        : message.includes("ad-soyad") ? "customer-name-validation"
          : message.includes("çalışma") || message.includes("başlangıç") ? "schedule-validation"
            : message.includes("müsait") ? "availability-conflict"
              : message.includes("randevu") ? "booking-rule-validation"
                : "request-validation";
  }
  return { response, body, ip };
}

async function adminPost(endpoint, appointmentId) {
  return fetch(`${baseUrl}/api/admin/appointments/${encodeURIComponent(appointmentId)}/${endpoint}`, {
    method: "POST",
    headers: standardHeaders(testIps[3], adminCookie),
  });
}

const appointmentDate = (() => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
  return new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) + 1)).toISOString().slice(0, 10);
})();

let adminCookie;

try {
  await assertDatabaseIdentity(prisma);
  safeTestDatabase = true;

  const setting = await prisma.bookingSetting.findUnique({
    where: { id: "global" },
    select: { onlineBookingEnabled: true },
  });
  stage = "online_booking_precondition";
  assert.equal(setting?.onlineBookingEnabled, true, "online booking must already be enabled; E2E does not modify this setting");

  const ipHashes = [...ownedIpHashes];
  const [priorIpAttempts, priorSecurityEvents, priorLoginAttempts, duplicateAdmin] = await Promise.all([
    prisma.bookingIpAttempt.count({ where: { ipHash: { in: ipHashes } } }),
    prisma.securityEvent.count({ where: { ipHash: { in: ipHashes } } }),
    prisma.adminLoginAttempt.count({ where: { OR: [
      { ipHash: { in: testIps.map((ip) => hashBookingIdentifier("admin-login-ip", ip)) } },
      { usernameHash: ownedLoginUsernameHash },
    ] } }),
    prisma.admin.findUnique({ where: { username: adminUsername }, select: { id: true } }),
  ]);
  stage = "isolated_fixture_preflight";
  assert.equal(priorIpAttempts, 0, "generated IP scopes must be unused before the test");
  assert.equal(priorSecurityEvents, 0, "generated IP scopes must not contain prior security events");
  assert.equal(priorLoginAttempts, 0, "generated login scopes must be unused before the test");
  assert.equal(duplicateAdmin, null, "generated admin username must be unused before the test");
  testScopesClaimed = true;

  const barber = await prisma.barber.create({ data: { name: barberName, isActive: true }, select: { id: true } });
  barberId = barber.id;
  const service = await prisma.service.create({ data: { name: serviceName, durationMinutes: 30, price: 1000, isActive: true }, select: { id: true } });
  serviceId = service.id;
  await prisma.barberService.create({ data: { barberId, serviceId } });

  const passwordHash = await hashPassword(adminPassword);
  const admin = await prisma.admin.create({ data: { username: adminUsername, passwordHash }, select: { id: true } });
  adminId = admin.id;

  stage = "local_http_server_startup";
  const port = await findFreePort();
  baseUrl = `http://127.0.0.1:${port}`;
  const nextCli = path.join(root, "node_modules", "next", "dist", "bin", "next");
  server = spawn(process.execPath, [nextCli, "dev", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: root,
    env: {
      ...process.env,
      NODE_ENV: "development",
      BARBERBOOK_E2E: "1",
      DATABASE_URL: testDatabaseUrl,
      TEST_DATABASE_URL: testDatabaseUrl,
      BOOKING_TRUSTED_CLIENT_IP_HEADER: "x-barberbook-e2e-client-ip",
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  server.once("error", () => { serverSpawnFailed = true; });
  for (const stream of [server.stdout, server.stderr]) {
    stream?.on("data", (chunk) => {
      serverOutput = `${serverOutput}${chunk.toString("utf8")}`.slice(-32_768);
    });
  }
  await waitForServer(server, `${baseUrl}/`);

  stage = "synthetic_admin_http_login";
  const loginResponse = await fetch(`${baseUrl}/api/admin/login`, {
    method: "POST",
    headers: {
      ...standardHeaders(testIps[3]),
      "content-type": "application/json",
    },
    body: JSON.stringify({ username: adminUsername, password: adminPassword }),
  });
  assert.equal(loginResponse.status, 200, "synthetic admin should log in through HTTP");
  const loginBody = await responseJson(loginResponse);
  assert.equal(loginBody.admin?.username, adminUsername);
  adminCookie = cookiesFrom(loginResponse).find((cookie) => cookie.startsWith("barberbook_admin_session="));
  assert.ok(adminCookie, "admin session should be returned as an HttpOnly cookie");

  const basePhoneDigits = Number.parseInt(generated.slice(0, 8), 16) % 10_000_000;
  const phones = [0, 1, 2].map((index) => `+90555${String((basePhoneDigits + index) % 10_000_000).padStart(7, "0")}`);

  stage = "customer_booking_http_flow";
  const firstBooking = await createBooking({ index: 0, startTime: "10:00", phone: phones[0] });
  assert.equal(firstBooking.response.status, 201, "valid customer booking should be created");
  const firstId = firstBooking.body.appointment?.id;
  assert.ok(firstId);
  ownedAppointmentIds.add(firstId);
  const firstDbRecord = await prisma.appointment.findUnique({ where: { id: firstId }, select: { customerId: true, customerName: true, barberName: true, serviceName: true, price: true, durationMinutes: true, status: true } });
  assert.ok(firstDbRecord);
  ownedCustomerIds.add(firstDbRecord.customerId);
  assert.deepEqual(
    { customerName: firstDbRecord.customerName, barberName: firstDbRecord.barberName, serviceName: firstDbRecord.serviceName, price: firstDbRecord.price, durationMinutes: firstDbRecord.durationMinutes, status: firstDbRecord.status },
    { customerName: customerNames[0], barberName, serviceName, price: 1000, durationMinutes: 30, status: "BOOKED" },
  );
  console.log("PASS HTTP müşteri randevusu oluşturma ve PostgreSQL snapshot doğrulaması");

  stage = "overlapping_booking_http_flow";
  const conflictingBooking = await createBooking({ index: 1, startTime: "10:00", phone: phones[1] });
  assert.equal(conflictingBooking.response.status, 409, "same barber/time overlap must return HTTP 409");
  console.log("PASS aynı berber ve saat çakışması HTTP 409 ile engellendi");

  stage = "admin_appointments_http_page";
  const adminPageResponse = await fetch(`${baseUrl}/admin/randevular`, {
    headers: { cookie: adminCookie },
    cache: "no-store",
  });
  const adminPage = await adminPageResponse.text();
  assert.equal(adminPageResponse.status, 200, "authenticated admin should open appointments page");
  assert.ok(adminPage.includes(customerNames[0]), "admin appointments page should display the new test appointment");
  console.log("PASS admin randevu listesi gerçek HTTP sayfasında kaydı gösterdi");

  stage = "admin_cancel_http_flow";
  const cancelResponse = await adminPost("cancel", firstId);
  assert.equal(cancelResponse.status, 200, "admin cancellation should succeed");
  const cancelled = await prisma.appointment.findUnique({ where: { id: firstId }, select: { status: true } });
  assert.equal(cancelled?.status, "CANCELLED");
  const availabilityAfterCancel = await fetch(`${baseUrl}/api/availability?barberId=${barberId}&serviceId=${serviceId}&date=${appointmentDate}`);
  const slotsAfterCancel = await responseJson(availabilityAfterCancel);
  assert.ok(slotsAfterCancel.slots?.some((slot) => slot.start === "10:00"), "cancelled appointment slot should be available again");
  console.log("PASS iptal HTTP işlemi PostgreSQL durumunu ve saat müsaitliğini güncelledi");

  stage = "admin_completion_http_flow";
  const completedBooking = await createBooking({ index: 2, startTime: "11:00", phone: phones[2] });
  assert.equal(completedBooking.response.status, 201);
  const completedId = completedBooking.body.appointment?.id;
  assert.ok(completedId);
  ownedAppointmentIds.add(completedId);
  const completedDb = await prisma.appointment.findUnique({ where: { id: completedId }, select: { customerId: true } });
  assert.ok(completedDb);
  ownedCustomerIds.add(completedDb.customerId);
  const expiredStart = new Date(Date.now() - 40 * 60_000);
  const expiredEnd = new Date(Date.now() - 10 * 60_000);
  await prisma.appointment.update({ where: { id: completedId }, data: { startAt: expiredStart, endAt: expiredEnd } });
  const completeResponse = await adminPost("complete", completedId);
  assert.equal(completeResponse.status, 200, "expired booking should complete through admin HTTP API");
  const completedState = await prisma.appointment.findUnique({ where: { id: completedId }, select: { status: true, completedAt: true } });
  assert.equal(completedState?.status, "COMPLETED");
  assert.ok(completedState.completedAt);
  console.log("PASS admin tamamlama işlemi HTTP ve PostgreSQL üzerinde doğrulandı");

  stage = "admin_no_show_http_flow";
  const noShowBooking = await createBooking({ index: 3, startTime: "12:00", phone: `+90555${String((basePhoneDigits + 3) % 10_000_000).padStart(7, "0")}` });
  assert.equal(noShowBooking.response.status, 201);
  const noShowId = noShowBooking.body.appointment?.id;
  assert.ok(noShowId);
  ownedAppointmentIds.add(noShowId);
  const noShowDb = await prisma.appointment.findUnique({ where: { id: noShowId }, select: { customerId: true } });
  assert.ok(noShowDb);
  ownedCustomerIds.add(noShowDb.customerId);
  await prisma.appointment.update({ where: { id: noShowId }, data: { startAt: expiredStart, endAt: expiredEnd } });
  const noShowResponse = await adminPost("no-show", noShowId);
  assert.equal(noShowResponse.status, 200, "expired booking should be markable as no-show");
  const noShowState = await prisma.appointment.findUnique({ where: { id: noShowId }, select: { status: true } });
  assert.equal(noShowState?.status, "NO_SHOW");
  console.log("PASS admin 'Gelmedi' işlemi HTTP ve PostgreSQL üzerinde doğrulandı");
} catch (error) {
  primaryError = new Error("E2E flow failed; sensitive runtime details are withheld.");
  console.error("E2E flow failed.", { stage, ...safeErrorMetadata(error) });
  if (stage === "local_http_server_startup" && serverOutput) {
    console.error("Sanitized local server startup output:\n" + safeServerOutput());
  }
  throw primaryError;
} finally {
  if (server && !serverSpawnFailed && server.exitCode === null) {
    server.kill();
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 5_000);
      server.once("exit", () => { clearTimeout(timer); resolve(); });
    });
  }

  let cleanupSteps = safeTestDatabase && testScopesClaimed ? [
    async () => {
      if (!barberId) return;
      const rows = await prisma.appointment.findMany({ where: { barberId }, select: { id: true, customerId: true } });
      for (const row of rows) {
        ownedAppointmentIds.add(row.id);
        ownedCustomerIds.add(row.customerId);
      }
    },
    async () => {
      if (ownedAppointmentIds.size) await prisma.appointment.deleteMany({ where: { id: { in: [...ownedAppointmentIds] } } });
    },
    async () => {
      for (const customerId of ownedCustomerIds) {
        const remainingAppointments = await prisma.appointment.count({ where: { customerId } });
        if (remainingAppointments !== 0) throw new Error("Owned test customer still has appointments; refusing cleanup.");
      }
      if (ownedCustomerIds.size) await prisma.customer.deleteMany({ where: { id: { in: [...ownedCustomerIds] } } });
    },
    async () => {
      if (adminId) await prisma.adminSession.deleteMany({ where: { adminId } });
    },
    async () => {
      if (adminId) await prisma.adminLoginAttempt.deleteMany({ where: { usernameHash: ownedLoginUsernameHash } });
    },
    async () => {
      const loginIpHashes = testIps.map((ip) => hashBookingIdentifier("admin-login-ip", ip));
      await prisma.adminLoginAttempt.deleteMany({ where: { OR: [
        { ipHash: { in: loginIpHashes } },
        { usernameHash: ownedLoginUsernameHash },
      ] } });
      await prisma.securityEvent.deleteMany({ where: { ipHash: { in: [...ownedIpHashes] } } });
    },
    async () => {
      const markers = [...ownedIpHashes, ...ownedTokenMarkers];
      if (markers.length) await prisma.bookingIpAttempt.deleteMany({ where: { ipHash: { in: markers } } });
    },
    async () => {
      if (barberId && serviceId) await prisma.barberService.deleteMany({ where: { barberId, serviceId } });
    },
    async () => {
      if (serviceId) await prisma.service.deleteMany({ where: { id: serviceId } });
    },
    async () => {
      if (barberId) await prisma.barber.deleteMany({ where: { id: barberId } });
    },
    async () => {
      if (adminId) await prisma.admin.deleteMany({ where: { id: adminId, username: adminUsername } });
    },
    async () => {
      const [remainingAppointments, remainingCustomers, remainingAdmin, remainingBarber, remainingService, remainingSessions, remainingAttempts, remainingBookingAttempts, setting] = await Promise.all([
        barberId ? prisma.appointment.count({ where: { barberId } }) : 0,
        ownedCustomerIds.size ? prisma.customer.count({ where: { id: { in: [...ownedCustomerIds] } } }) : 0,
        prisma.admin.count({ where: { username: adminUsername } }),
        barberId ? prisma.barber.count({ where: { id: barberId } }) : 0,
        serviceId ? prisma.service.count({ where: { id: serviceId } }) : 0,
        adminId ? prisma.adminSession.count({ where: { adminId } }) : 0,
        prisma.adminLoginAttempt.count({ where: { usernameHash: ownedLoginUsernameHash } }),
        prisma.bookingIpAttempt.count({ where: { ipHash: { in: [...ownedIpHashes, ...ownedTokenMarkers] } } }),
        prisma.bookingSetting.findUnique({ where: { id: "global" }, select: { onlineBookingEnabled: true } }),
      ]);
      if (remainingAppointments || remainingCustomers || remainingAdmin || remainingBarber || remainingService || remainingSessions || remainingAttempts || remainingBookingAttempts || setting?.onlineBookingEnabled !== true) {
        throw new Error("Scoped E2E fixtures remain after cleanup.");
      }
    },
  ] : [];

  const cleanupErrors = [];
  if (safeTestDatabase) {
    try {
      await assertDatabaseIdentity(prisma);
    } catch {
      cleanupSteps = [];
      cleanupErrors.push(new Error("Refused E2E cleanup because PostgreSQL identity could not be revalidated."));
    }
  }
  for (const cleanup of cleanupSteps) {
    try { await cleanup(); } catch (error) { cleanupErrors.push(error); }
  }
  try {
    if (safeTestDatabase && cleanupErrors.length === 0) await assertDatabaseIdentity(prisma);
  } catch {
    cleanupErrors.push(new Error("Post-cleanup PostgreSQL identity check failed."));
  }
  try { await prisma.$disconnect(); } catch { cleanupErrors.push(new Error("Prisma disconnect failed.")); }
  if (cleanupErrors.length) {
    const cleanupError = new AggregateError(cleanupErrors.map(() => new Error("A scoped E2E cleanup operation failed.")), "E2E cleanup failed.");
    throw primaryError
      ? new AggregateError([primaryError, cleanupError], "E2E assertion and cleanup both failed.")
      : cleanupError;
  }
}
