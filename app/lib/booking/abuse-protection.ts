import "server-only";

import { prisma } from "@/app/lib/prisma";
import {
  canRegisterBookingIpAttempt,
  hashBookingIdentifier,
  validateBookingFormToken,
} from "./abuse-utils";

export {
  hashBookingIdentifier,
  resolveBookingClientIp,
  validateBookingFormToken,
} from "./abuse-utils";

const bookingIpWindowMs = 60 * 60 * 1000;

export async function recordBookingIpAttempt(ip: string, now = new Date()): Promise<boolean> {
  const ipHash = hashBookingIdentifier("ip", ip);
  const windowStart = new Date(now.getTime() - bookingIpWindowMs);
  const lockKey = hashBookingIdentifier("ip-lock", ip);

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1::int AS locked WHERE pg_advisory_xact_lock(hashtextextended(${`booking-ip:${lockKey}`}, 0)) IS NOT NULL`;
    await tx.bookingIpAttempt.deleteMany({ where: { attemptedAt: { lt: windowStart } } });

    const recentAttempts = await tx.bookingIpAttempt.count({
      where: { ipHash, attemptedAt: { gte: windowStart } },
    });
    if (!canRegisterBookingIpAttempt(recentAttempts)) return false;

    await tx.bookingIpAttempt.create({ data: { ipHash, attemptedAt: now } });
    return true;
  });
}

export async function consumeBookingFormToken(
  token: unknown,
  sessionId: unknown,
  now = new Date(),
): Promise<"valid" | "invalid" | "too_fast" | "expired" | "replayed"> {
  const tokenStatus = validateBookingFormToken(token, sessionId, now.getTime());
  if (tokenStatus !== "valid" || typeof token !== "string") return tokenStatus;

  const tokenHash = hashBookingIdentifier("form-token", token);
  const marker = `form-token:${tokenHash}`;

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1::int AS locked WHERE pg_advisory_xact_lock(hashtextextended(${`booking-form-token:${tokenHash}`}, 0)) IS NOT NULL`;
    const usedToken = await tx.bookingIpAttempt.findFirst({
      where: { ipHash: marker },
      select: { id: true },
    });

    if (usedToken) return "replayed";

    await tx.bookingIpAttempt.create({ data: { ipHash: marker, attemptedAt: now } });
    return "valid";
  });
}
