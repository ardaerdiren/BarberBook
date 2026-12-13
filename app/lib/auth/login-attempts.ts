import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/app/lib/prisma";
import { hashBookingIdentifier } from "@/app/lib/booking/abuse-utils";

export const ADMIN_LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const ADMIN_LOGIN_IP_LIMIT = 5;
export const ADMIN_LOGIN_USERNAME_LIMIT = 10;

const retainedAttemptMs = 24 * 60 * 60 * 1000;
const activeStatuses = ["PENDING", "FAILED"] as const;
type LoginTransaction = Prisma.TransactionClient;

type LoginReservation =
  | { status: "reserved"; attemptId: string; ipHash: string; usernameHash: string }
  | { status: "rate_limited"; retryAfterSeconds: number; scope: "ip" | "username" };

async function lockLoginScopes(
  tx: LoginTransaction,
  ipHash: string,
  usernameHash: string,
): Promise<void> {
  const lockKeys = [
    `admin-login:ip:${ipHash}`,
    `admin-login:username:${usernameHash}`,
  ].sort();

  for (const lockKey of lockKeys) {
    await tx.$queryRaw`SELECT 1::int AS locked WHERE pg_advisory_xact_lock(hashtextextended(${lockKey}, 0)) IS NOT NULL`;
  }
}

async function countRecentAttempts(
  tx: LoginTransaction,
  field: "ipHash" | "usernameHash",
  value: string,
  windowStart: Date,
): Promise<number> {
  return tx.adminLoginAttempt.count({
    where: {
      [field]: value,
      status: { in: [...activeStatuses] },
      attemptedAt: { gte: windowStart },
    },
  });
}

async function retryAfterForScope(
  tx: LoginTransaction,
  field: "ipHash" | "usernameHash",
  value: string,
  windowStart: Date,
  now: Date,
): Promise<number> {
  const oldest = await tx.adminLoginAttempt.findFirst({
    where: {
      [field]: value,
      status: { in: [...activeStatuses] },
      attemptedAt: { gte: windowStart },
    },
    orderBy: { attemptedAt: "asc" },
    select: { attemptedAt: true },
  });

  if (!oldest) return Math.ceil(ADMIN_LOGIN_WINDOW_MS / 1000);
  return Math.max(1, Math.ceil((oldest.attemptedAt.getTime() + ADMIN_LOGIN_WINDOW_MS - now.getTime()) / 1000));
}

export async function reserveAdminLoginAttempt(ip: string, normalizedUsername: string): Promise<LoginReservation> {
  const ipHash = hashBookingIdentifier("admin-login-ip", ip);
  const usernameHash = hashBookingIdentifier("admin-login-username", normalizedUsername);

  return prisma.$transaction(async (tx) => {
    await lockLoginScopes(tx, ipHash, usernameHash);

    const now = new Date();
    const windowStart = new Date(now.getTime() - ADMIN_LOGIN_WINDOW_MS);
    await tx.adminLoginAttempt.deleteMany({ where: { attemptedAt: { lt: new Date(now.getTime() - retainedAttemptMs) } } });

    const [ipAttempts, usernameAttempts] = await Promise.all([
      countRecentAttempts(tx, "ipHash", ipHash, windowStart),
      countRecentAttempts(tx, "usernameHash", usernameHash, windowStart),
    ]);

    if (ipAttempts >= ADMIN_LOGIN_IP_LIMIT) {
      return {
        status: "rate_limited",
        retryAfterSeconds: await retryAfterForScope(tx, "ipHash", ipHash, windowStart, now),
        scope: "ip",
      };
    }
    if (usernameAttempts >= ADMIN_LOGIN_USERNAME_LIMIT) {
      return {
        status: "rate_limited",
        retryAfterSeconds: await retryAfterForScope(tx, "usernameHash", usernameHash, windowStart, now),
        scope: "username",
      };
    }

    const reservation = await tx.adminLoginAttempt.create({
      data: { ipHash, usernameHash, status: "PENDING" },
      select: { id: true },
    });
    return { status: "reserved", attemptId: reservation.id, ipHash, usernameHash };
  });
}

export async function markAdminLoginAttemptFailed(reservation: Extract<LoginReservation, { status: "reserved" }>): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await lockLoginScopes(tx, reservation.ipHash, reservation.usernameHash);
    const result = await tx.adminLoginAttempt.updateMany({
      where: { id: reservation.attemptId, status: "PENDING" },
      data: { status: "FAILED" },
    });
    if (result.count !== 1) throw new Error("Admin login attempt reservation could not be finalized.");
  });
}

export async function completeAdminLoginAttempt(reservation: Extract<LoginReservation, { status: "reserved" }>): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await lockLoginScopes(tx, reservation.ipHash, reservation.usernameHash);
    await tx.adminLoginAttempt.deleteMany({
      where: { id: reservation.attemptId, status: "PENDING" },
    });
    await tx.adminLoginAttempt.deleteMany({
      where: {
        status: "FAILED",
        OR: [{ ipHash: reservation.ipHash }, { usernameHash: reservation.usernameHash }],
      },
    });
  });
}

export async function releaseAdminLoginAttempt(reservation: Extract<LoginReservation, { status: "reserved" }>): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await lockLoginScopes(tx, reservation.ipHash, reservation.usernameHash);
    await tx.adminLoginAttempt.deleteMany({
      where: { id: reservation.attemptId, status: "PENDING" },
    });
  });
}
