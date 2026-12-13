import "../tests/postgres-test-guard.mjs";
import { spawnSync } from "node:child_process";

const integrationTests = [
  "tests/admin-login-attempts.integration.mjs",
  "tests/appointment-completion.integration.mjs",
  "tests/booking-token-consumption.integration.mjs",
  "tests/catalog-lock.integration.mjs",
  "tests/catalog-management.integration.mjs",
  "tests/online-booking-lock.integration.mjs",
  "tests/security-events.integration.mjs",
];

let serverIdentityVerified = false;
let prisma;
try {
  ({ prisma } = await import("../app/lib/prisma.ts"));
  const [identity] = await prisma.$queryRaw`
    SELECT
      inet_server_addr()::text AS "serverAddress",
      inet_server_port() AS "serverPort",
      current_database() AS "databaseName"
  `;

  const serverAddress = identity?.serverAddress;
  const isLoopbackAddress = [
    "127.0.0.1",
    "127.0.0.1/32",
    "::1",
    "::1/128",
  ].includes(serverAddress);

  serverIdentityVerified =
    isLoopbackAddress
    && Number.isInteger(identity?.serverPort)
    && identity.serverPort > 0
    && identity.serverPort <= 65535
    && identity?.databaseName === "barberbook_test";
} catch {
  serverIdentityVerified = false;
} finally {
  if (prisma) {
    try {
      await prisma.$disconnect();
    } catch {
      serverIdentityVerified = false;
    }
  }
}

if (!serverIdentityVerified) {
  console.error("PostgreSQL test preflight failed; no integration tests were started.");
  process.exitCode = 1;
} else {
  const result = spawnSync(
    process.execPath,
    ["--import", "tsx", "--test", ...integrationTests],
    {
      cwd: process.cwd(),
      env: { ...process.env, NODE_ENV: "test" },
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    },
  );

  if (result.error) {
    console.error("PostgreSQL integration test runner could not start.");
    process.exitCode = 1;
  } else {
    let output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
    const secretParts = [process.env.TEST_DATABASE_URL];
    try {
      const testUrl = new URL(process.env.TEST_DATABASE_URL);
      secretParts.push(testUrl.username, testUrl.password, testUrl.host);
      secretParts.push(decodeURIComponent(testUrl.username), decodeURIComponent(testUrl.password));
    } catch {
      // The preflight guard has already rejected malformed URLs.
    }
    for (const secretPart of secretParts) {
      if (secretPart) output = output.replaceAll(secretPart, "[REDACTED_TEST_DATABASE_CONNECTION]");
    }
    if (output) process.stdout.write(output);
    process.exitCode = result.status ?? 1;
  }
}
