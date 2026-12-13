CREATE INDEX "Appointment_customerId_status_startAt_idx"
ON "Appointment"("customerId", "status", "startAt");
