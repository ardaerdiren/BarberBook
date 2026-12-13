CREATE TABLE "BookingIpAttempt" (
    "id" TEXT NOT NULL,
    "ipHash" TEXT NOT NULL,
    "attemptedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookingIpAttempt_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "BookingIpAttempt_ipHash_attemptedAt_idx"
ON "BookingIpAttempt"("ipHash", "attemptedAt");

CREATE INDEX "BookingIpAttempt_attemptedAt_idx"
ON "BookingIpAttempt"("attemptedAt");
