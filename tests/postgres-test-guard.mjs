import { randomBytes } from "node:crypto";
import dotenv from "dotenv";

dotenv.config({ path: ".env.test", quiet: true });

const testConnectionString = process.env.TEST_DATABASE_URL?.trim();
if (!testConnectionString) {
  throw new Error("PostgreSQL integration tests require TEST_DATABASE_URL in the environment or .env.test.");
}

let databaseName;
try {
  const testUrl = new URL(testConnectionString);
  if (testUrl.protocol !== "postgres:" && testUrl.protocol !== "postgresql:") {
    throw new Error("Unsupported protocol.");
  }
  databaseName = decodeURIComponent(testUrl.pathname.replace(/^\/+/, ""));
  const allowedHosts = new Set(["localhost", "127.0.0.1", "::1"]);
  const normalizeHost = (value) => value.trim().toLowerCase().replace(/^\[|\]$/g, "");
  const urlHost = normalizeHost(testUrl.hostname);
  const configuredHosts = testUrl.searchParams.getAll("host").map(normalizeHost);
  const effectiveHost = configuredHosts.at(-1) ?? urlHost;
  const configuredHostAddresses = testUrl.searchParams.getAll("hostaddr").map(normalizeHost);

  if (
    !allowedHosts.has(urlHost)
    || !allowedHosts.has(effectiveHost)
    || configuredHosts.some((host) => !allowedHosts.has(host))
    || configuredHostAddresses.some((host) => !allowedHosts.has(host))
  ) {
    throw new Error("Unsupported test database host.");
  }
} catch {
  throw new Error("TEST_DATABASE_URL must target a local PostgreSQL server and the barberbook_test database.");
}

if (databaseName !== "barberbook_test") {
  throw new Error("PostgreSQL integration tests may connect only to the barberbook_test database.");
}

process.env.NODE_ENV = "test";
process.env.BOOKING_SECURITY_SECRET ||= randomBytes(32).toString("hex");

export async function cleanupPostgresTest(prisma, cleanupSteps = [], primaryError) {
  const cleanupErrors = [];

  for (const [index, cleanupStep] of cleanupSteps.entries()) {
    try {
      await cleanupStep();
    } catch (error) {
      const errorType = error instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(error.name)
        ? error.name
        : "UnknownError";
      cleanupErrors.push(new Error(`Cleanup step ${index + 1} failed (${errorType}).`));
    }
  }

  try {
    await prisma.$disconnect();
  } catch (error) {
    const errorType = error instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(error.name)
      ? error.name
      : "UnknownError";
    cleanupErrors.push(new Error(`Prisma disconnect failed (${errorType}).`));
  }

  if (cleanupErrors.length > 0) {
    const cleanupFailure = new AggregateError(
      cleanupErrors,
      `${cleanupErrors.length} PostgreSQL integration-test cleanup operation(s) failed.`,
    );
    if (primaryError !== undefined) {
      throw new AggregateError(
        [primaryError, cleanupFailure],
        "The PostgreSQL integration test and its cleanup both failed.",
      );
    }
    throw cleanupFailure;
  }
}
