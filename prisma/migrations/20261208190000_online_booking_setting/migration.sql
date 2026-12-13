CREATE TABLE "BookingSetting" (
    "id" TEXT NOT NULL,
    "onlineBookingEnabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookingSetting_pkey" PRIMARY KEY ("id")
);

INSERT INTO "BookingSetting" ("id", "onlineBookingEnabled", "updatedAt")
VALUES ('global', true, CURRENT_TIMESTAMP);
