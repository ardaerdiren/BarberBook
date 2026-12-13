import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/app/lib/prisma";
import { hashBookingIdentifier } from "@/app/lib/booking/abuse-utils";

export type SecurityEventType =
  | "BOOKING_IP_LIMIT_EXCEEDED"
  | "BOOKING_HONEYPOT_TRIGGERED"
  | "BOOKING_FORM_TOO_FAST"
  | "BOOKING_REPEAT_PHONE_BLOCKED"
  | "BOOKING_INVALID_REQUEST"
  | "ADMIN_LOGIN_FAILED"
  | "ADMIN_LOGIN_RATE_LIMIT_EXCEEDED"
  | "ADMIN_LOGIN_INVALID_REQUEST";

export type SecurityEventSeverity = "INFO" | "WARNING" | "CRITICAL";

export type SecurityEventAction =
  | "ip_rate_limit"
  | "honeypot"
  | "form_too_fast"
  | "form_token_rejected"
  | "request_body_rejected"
  | "booking_fields_rejected"
  | "phone_hourly_limit"
  | "phone_active_limit"
  | "phone_name_cooldown"
  | "credentials_rejected"
  | "login_rate_limit"
  | "origin_rejected";

type SecurityEventInput = {
  eventType: SecurityEventType;
  ip?: string | null;
  action?: SecurityEventAction;
};

type SecurityEventWriter = Pick<Prisma.TransactionClient, "$executeRaw">;

const dedupeWindowMs = 15 * 60 * 1000;
const eventDescriptions: Record<SecurityEventType, string> = {
  BOOKING_IP_LIMIT_EXCEEDED: "Randevu IP deneme sınırı aşıldı.",
  BOOKING_HONEYPOT_TRIGGERED: "Randevu formunun honeypot kontrolü tetiklendi.",
  BOOKING_FORM_TOO_FAST: "Randevu formu izin verilen süreden hızlı gönderildi.",
  BOOKING_REPEAT_PHONE_BLOCKED: "Telefon tabanlı randevu kuralı isteği engelledi.",
  BOOKING_INVALID_REQUEST: "Randevu endpoint’ine geçersiz veya doğrulanamayan istek geldi.",
  ADMIN_LOGIN_FAILED: "Admin giriş bilgileri doğrulanamadı.",
  ADMIN_LOGIN_RATE_LIMIT_EXCEEDED: "Admin giriş deneme sınırı aşıldı.",
  ADMIN_LOGIN_INVALID_REQUEST: "Admin giriş endpoint’ine geçersiz istek geldi.",
};

let lastPersistenceWarningAt = 0;

export function createSecurityEventDedupeKey(input: {
  eventType: SecurityEventType;
  ipHash: string | null;
  action?: SecurityEventAction;
  occurredAt: Date;
}): string {
  const timeBucket = Math.floor(input.occurredAt.getTime() / dedupeWindowMs);
  return createHash("sha256")
    .update(["barberbook:security-event:v1", input.eventType, input.ipHash ?? "unknown", input.action ?? "none", timeBucket].join("\0"))
    .digest("hex");
}

export async function recordSecurityEvent(
  input: SecurityEventInput,
  writer: SecurityEventWriter = prisma,
  tableName = "SecurityEvent",
): Promise<void> {
  const occurredAt = new Date();

  try {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(tableName)) return;
    const ipHash = input.ip ? hashBookingIdentifier("ip", input.ip) : null;
    const dedupeKey = createSecurityEventDedupeKey({
      eventType: input.eventType,
      ipHash,
      action: input.action,
      occurredAt,
    });

    const severity: SecurityEventSeverity =
      input.eventType === "BOOKING_IP_LIMIT_EXCEEDED" || input.eventType === "ADMIN_LOGIN_RATE_LIMIT_EXCEEDED"
        ? "CRITICAL"
        : "WARNING";
    const relation = Prisma.raw(`"${tableName}"`);

    await writer.$executeRaw(Prisma.sql`
      INSERT INTO ${relation} AS security_event (
        "id", "eventType", "severity", "occurredAt", "lastOccurredAt",
        "occurrenceCount", "ipHash", "description", "action", "dedupeKey"
      ) VALUES (
        ${randomUUID()}, ${input.eventType}, ${severity}, ${occurredAt}, ${occurredAt},
        1, ${ipHash}, ${eventDescriptions[input.eventType]}, ${input.action ?? null}, ${dedupeKey}
      )
      ON CONFLICT ("dedupeKey") DO UPDATE SET
        "lastOccurredAt" = EXCLUDED."lastOccurredAt",
        "occurrenceCount" = security_event."occurrenceCount" + 1,
        "severity" = CASE
          WHEN EXCLUDED."eventType" IN ('ADMIN_LOGIN_FAILED', 'ADMIN_LOGIN_INVALID_REQUEST')
            AND security_event."occurrenceCount" + 1 >= 5 THEN 'CRITICAL'
          ELSE security_event."severity"
        END
    `);
  } catch {
    const now = Date.now();
    if (now - lastPersistenceWarningAt >= 60_000) {
      lastPersistenceWarningAt = now;
      console.error("Security event persistence failed.");
    }
  }
}
