ALTER TABLE "ielts_tests"
  ADD COLUMN "storage_provider" TEXT NOT NULL DEFAULT 'LOCAL',
  ADD COLUMN "storage_state" TEXT NOT NULL DEFAULT 'READY',
  ADD CONSTRAINT "ielts_storage_provider_check" CHECK ("storage_provider" IN ('LOCAL','EDUPORTAL')),
  ADD CONSTRAINT "ielts_storage_state_check" CHECK ("storage_state" IN ('PENDING','READY','FAILED'));
