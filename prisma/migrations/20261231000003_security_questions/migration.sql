ALTER TABLE "users"
  ADD COLUMN "securityQuestion1" TEXT,
  ADD COLUMN "securityAnswer1Hash" TEXT,
  ADD COLUMN "securityQuestion2" TEXT,
  ADD COLUMN "securityAnswer2Hash" TEXT,
  ADD COLUMN "recoveryAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "recoveredAt" TIMESTAMP(3);
