BEGIN;

ALTER TABLE "Appointment"
ADD COLUMN "customerName" TEXT;

UPDATE "Appointment" AS appointment
SET "customerName" = customer."fullName"
FROM "Customer" AS customer
WHERE customer."id" = appointment."customerId";

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "Appointment"
    WHERE "customerName" IS NULL
  ) THEN
    RAISE EXCEPTION
      'Cannot make Appointment.customerName NOT NULL: one or more appointments have no customer name.';
  END IF;
END;
$$;

ALTER TABLE "Appointment"
ALTER COLUMN "customerName" SET NOT NULL;

COMMIT;
