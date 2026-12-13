import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

function getDatabaseConnectionString(): string | undefined {
  if (process.env.NODE_ENV === "test") {
    const testConnectionString = process.env.TEST_DATABASE_URL?.trim();
    if (!testConnectionString) {
      throw new Error("TEST_DATABASE_URL is required for PostgreSQL tests.");
    }

    let databaseName: string;
    try {
      const testUrl = new URL(testConnectionString);
      if (testUrl.protocol !== "postgres:" && testUrl.protocol !== "postgresql:") {
        throw new Error("Unsupported protocol.");
      }
      databaseName = decodeURIComponent(testUrl.pathname.replace(/^\/+/, ""));

      const allowedHosts = new Set(["localhost", "127.0.0.1", "::1"]);
      const normalizeHost = (value: string) => value.trim().toLowerCase().replace(/^\[|\]$/g, "");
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
      throw new Error("PostgreSQL tests may connect only to the barberbook_test database.");
    }

    return testConnectionString;
  }

  return process.env.DATABASE_URL;
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaTestConnectionString?: string;
};

// Validate the test-only destination before even considering a cached client.
const isTestRuntime = process.env.NODE_ENV === "test";
const validatedTestConnectionString = isTestRuntime
  ? getDatabaseConnectionString()
  : undefined;

function createPrismaClient(connectionString = getDatabaseConnectionString()) {
  if (!connectionString) {
    throw new Error("DATABASE_URL is required to connect to PostgreSQL.");
  }

  return new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });
}

const cachedTestClientMatches = isTestRuntime
  && globalForPrisma.prisma
  && globalForPrisma.prismaTestConnectionString === validatedTestConnectionString;

export const prisma = isTestRuntime
  ? (cachedTestClientMatches ? globalForPrisma.prisma! : createPrismaClient(validatedTestConnectionString))
  : (globalForPrisma.prisma ?? createPrismaClient());

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
  if (isTestRuntime) {
    globalForPrisma.prismaTestConnectionString = validatedTestConnectionString!;
  }
}
