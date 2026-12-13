ALTER TABLE "Appointment"
ADD COLUMN "completedAt" TIMESTAMPTZ(3);

ALTER TABLE "Appointment"
ADD CONSTRAINT "Appointment_completedAt_status_check"
CHECK (
    ("status" = 'COMPLETED' AND "completedAt" IS NOT NULL AND "completedAt" >= "endAt")
    OR ("status" <> 'COMPLETED' AND "completedAt" IS NULL)
);

CREATE INDEX "Appointment_status_startAt_idx"
ON "Appointment"("status", "startAt");
