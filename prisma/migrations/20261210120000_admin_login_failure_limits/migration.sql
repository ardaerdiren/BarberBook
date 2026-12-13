CREATE TYPE "AdminLoginAttemptStatus" AS ENUM ('PENDING', 'FAILED');

CREATE TABLE "AdminLoginAttempt" (
    "id" TEXT NOT NULL,
    "ipHash" TEXT NOT NULL,
    "usernameHash" TEXT NOT NULL,
    "status" "AdminLoginAttemptStatus" NOT NULL DEFAULT 'PENDING',
    "attemptedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminLoginAttempt_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AdminLoginAttempt_ipHash_attemptedAt_idx"
    ON "AdminLoginAttempt"("ipHash", "attemptedAt");

CREATE INDEX "AdminLoginAttempt_usernameHash_attemptedAt_idx"
    ON "AdminLoginAttempt"("usernameHash", "attemptedAt");

CREATE INDEX "AdminLoginAttempt_attemptedAt_idx"
    ON "AdminLoginAttempt"("attemptedAt");
