ALTER TYPE "AppointmentStatus" ADD VALUE IF NOT EXISTS 'NO_SHOW';

ALTER TABLE "Appointment"
ADD COLUMN "archivedAt" TIMESTAMPTZ(3);

CREATE INDEX "Appointment_archivedAt_idx"
ON "Appointment"("archivedAt");
