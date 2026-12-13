import type { Prisma } from "@/generated/prisma/client";

export const ONLINE_BOOKING_LOCK_RESOURCE = "barberbook:online-booking:v1";

export async function acquireOnlineBookingReadLock(
  tx: Prisma.TransactionClient,
  resource = ONLINE_BOOKING_LOCK_RESOURCE,
): Promise<void> {
  await tx.$queryRaw`SELECT 1::int AS locked WHERE pg_advisory_xact_lock_shared(hashtextextended(${resource}, 0)) IS NOT NULL`;
}

export async function acquireOnlineBookingWriteLock(
  tx: Prisma.TransactionClient,
  resource = ONLINE_BOOKING_LOCK_RESOURCE,
): Promise<void> {
  await tx.$queryRaw`SELECT 1::int AS locked WHERE pg_advisory_xact_lock(hashtextextended(${resource}, 0)) IS NOT NULL`;
}
