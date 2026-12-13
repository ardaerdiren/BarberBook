CREATE TABLE "SecurityEvent" (
    "id" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastOccurredAt" TIMESTAMPTZ(3) NOT NULL,
    "occurrenceCount" INTEGER NOT NULL DEFAULT 1,
    "ipHash" TEXT,
    "description" VARCHAR(240) NOT NULL,
    "action" VARCHAR(60),
    "dedupeKey" TEXT NOT NULL,

    CONSTRAINT "SecurityEvent_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SecurityEvent_occurrenceCount_check" CHECK ("occurrenceCount" > 0),
    CONSTRAINT "SecurityEvent_severity_check" CHECK ("severity" IN ('INFO', 'WARNING', 'CRITICAL')),
    CONSTRAINT "SecurityEvent_eventType_check" CHECK ("eventType" IN (
        'BOOKING_IP_LIMIT_EXCEEDED',
        'BOOKING_HONEYPOT_TRIGGERED',
        'BOOKING_FORM_TOO_FAST',
        'BOOKING_REPEAT_PHONE_BLOCKED',
        'BOOKING_INVALID_REQUEST',
        'ADMIN_LOGIN_FAILED',
        'ADMIN_LOGIN_RATE_LIMIT_EXCEEDED',
        'ADMIN_LOGIN_INVALID_REQUEST'
    ))
);

CREATE UNIQUE INDEX "SecurityEvent_dedupeKey_key" ON "SecurityEvent"("dedupeKey");
CREATE INDEX "SecurityEvent_eventType_lastOccurredAt_idx" ON "SecurityEvent"("eventType", "lastOccurredAt");
CREATE INDEX "SecurityEvent_severity_lastOccurredAt_idx" ON "SecurityEvent"("severity", "lastOccurredAt");
CREATE INDEX "SecurityEvent_lastOccurredAt_idx" ON "SecurityEvent"("lastOccurredAt");
