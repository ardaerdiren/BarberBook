import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/app/lib/prisma";
import type { SecurityEventSeverity, SecurityEventType } from "./security-event-writer";

export const securityEventTypes: SecurityEventType[] = [
  "BOOKING_IP_LIMIT_EXCEEDED",
  "BOOKING_HONEYPOT_TRIGGERED",
  "BOOKING_FORM_TOO_FAST",
  "BOOKING_REPEAT_PHONE_BLOCKED",
  "BOOKING_INVALID_REQUEST",
  "ADMIN_LOGIN_FAILED",
  "ADMIN_LOGIN_RATE_LIMIT_EXCEEDED",
  "ADMIN_LOGIN_INVALID_REQUEST",
];

export const securityEventSeverities: SecurityEventSeverity[] = ["INFO", "WARNING", "CRITICAL"];
export const securityEventsPerPage = 20;

export type SecurityEventFilters = {
  eventType: SecurityEventType | null;
  severity: SecurityEventSeverity | null;
  sort: "desc" | "asc";
  page: number;
};

export function parseSecurityEventFilters(values: {
  eventType?: string | null;
  severity?: string | null;
  sort?: string | null;
  page?: string | null;
}): SecurityEventFilters | null {
  const eventType = values.eventType || null;
  const severity = values.severity || null;
  const sort = values.sort || "desc";
  const pageValue = values.page || "1";

  if (eventType && !securityEventTypes.includes(eventType as SecurityEventType)) return null;
  if (severity && !securityEventSeverities.includes(severity as SecurityEventSeverity)) return null;
  if (sort !== "desc" && sort !== "asc") return null;
  if (!/^\d{1,9}$/.test(pageValue)) return null;

  const page = Number(pageValue);
  if (!Number.isSafeInteger(page) || page < 1) return null;

  return {
    eventType: eventType as SecurityEventType | null,
    severity: severity as SecurityEventSeverity | null,
    sort,
    page,
  };
}

export async function loadSecurityEventPage(
  filters: SecurityEventFilters,
  reader: Pick<Prisma.TransactionClient, "$queryRaw"> = prisma,
  tableName = "SecurityEvent",
) {
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(tableName)) {
    throw new Error("Security event table identifier is invalid.");
  }
  const relation = Prisma.raw(`"${tableName}"`);
  const filterSql = Prisma.sql`
    WHERE (${filters.eventType}::text IS NULL OR "eventType" = ${filters.eventType})
      AND (${filters.severity}::text IS NULL OR "severity" = ${filters.severity})
  `;
  const countRows = await reader.$queryRaw<Array<{ totalCount: number }>>(Prisma.sql`
    SELECT COUNT(*)::int AS "totalCount" FROM ${relation} ${filterSql}
  `);
  const totalCount = countRows[0]?.totalCount ?? 0;
  const pageCount = Math.max(1, Math.ceil(totalCount / securityEventsPerPage));
  const currentPage = Math.min(filters.page, pageCount);
  const sort = Prisma.raw(filters.sort === "asc" ? "ASC" : "DESC");
  const offset = (currentPage - 1) * securityEventsPerPage;
  const events = await reader.$queryRaw<Array<{
    id: string;
    eventType: string;
    severity: string;
    occurredAt: Date;
    lastOccurredAt: Date;
    occurrenceCount: number;
    description: string;
    action: string | null;
    isNew: boolean;
  }>>(Prisma.sql`
    SELECT "id", "eventType", "severity", "occurredAt", "lastOccurredAt",
      "occurrenceCount", "description", "action",
      "lastOccurredAt" >= CURRENT_TIMESTAMP - INTERVAL '15 minutes' AS "isNew"
    FROM ${relation}
    ${filterSql}
    ORDER BY "lastOccurredAt" ${sort}, "id" ${sort}
    LIMIT ${securityEventsPerPage} OFFSET ${offset}
  `);

  return { events, totalCount, pageCount, currentPage };
}
