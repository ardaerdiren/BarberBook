CREATE TABLE "BarberService" (
    "barberId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BarberService_pkey" PRIMARY KEY ("barberId", "serviceId")
);

CREATE INDEX "BarberService_serviceId_barberId_idx"
ON "BarberService"("serviceId", "barberId");

ALTER TABLE "BarberService"
ADD CONSTRAINT "BarberService_barberId_fkey"
FOREIGN KEY ("barberId") REFERENCES "Barber"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "BarberService"
ADD CONSTRAINT "BarberService_serviceId_fkey"
FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "BarberService" ("barberId", "serviceId")
SELECT barber."id", service."id"
FROM "Barber" AS barber
CROSS JOIN "Service" AS service
WHERE barber."isActive" = TRUE
  AND service."isActive" = TRUE
ON CONFLICT ("barberId", "serviceId") DO NOTHING;

ALTER TABLE "Appointment"
ADD COLUMN "barberName" TEXT,
ADD COLUMN "serviceName" TEXT;

UPDATE "Appointment" AS appointment
SET "barberName" = barber."name",
    "serviceName" = service."name"
FROM "Barber" AS barber,
     "Service" AS service
WHERE appointment."barberId" = barber."id"
  AND appointment."serviceId" = service."id";

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM "Appointment"
        WHERE "barberName" IS NULL OR "serviceName" IS NULL
    ) THEN
        RAISE EXCEPTION 'Appointment name snapshot backfill failed; no rows were removed.';
    END IF;
END $$;

ALTER TABLE "Appointment"
ALTER COLUMN "barberName" SET NOT NULL,
ALTER COLUMN "serviceName" SET NOT NULL;
