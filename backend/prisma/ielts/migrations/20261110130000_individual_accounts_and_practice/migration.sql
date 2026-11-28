-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE', 'PREFER_NOT_TO_SAY');

-- CreateEnum
CREATE TYPE "SystemRole" AS ENUM ('USER');

-- CreateEnum
CREATE TYPE "DeviceType" AS ENUM ('DESKTOP', 'MOBILE');

-- CreateEnum
CREATE TYPE "VerificationType" AS ENUM ('PASSWORD_RESET', 'EMAIL_VERIFICATION');

-- AlterTable
ALTER TABLE "ielts_tests" ADD COLUMN     "published_for_practice" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "attempts" ADD COLUMN     "practice_test_id" TEXT,
ALTER COLUMN "assignment_id" DROP NOT NULL;

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(200) NOT NULL,
    "password" TEXT,
    "first_name" VARCHAR(200) NOT NULL,
    "last_name" VARCHAR(200) NOT NULL,
    "phone_number" TEXT NOT NULL,
    "gender" "Gender" NOT NULL,
    "date_of_birth" TIMESTAMP(3) NOT NULL,
    "country" VARCHAR(2),
    "city" VARCHAR(100),
    "avatar_url" TEXT,
    "language" TEXT NOT NULL DEFAULT 'az',
    "role" "SystemRole" NOT NULL DEFAULT 'USER',
    "is_temp" BOOLEAN NOT NULL DEFAULT false,
    "email_verified_at" TIMESTAMP(3),
    "google_subject" TEXT,
    "is_two_factor_enabled" BOOLEAN NOT NULL DEFAULT false,
    "two_factor_secret" TEXT,
    "two_factor_backup_codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "two_factor_last_used_step" INTEGER,
    "two_factor_failed_count" INTEGER NOT NULL DEFAULT 0,
    "two_factor_locked_until" TIMESTAMP(3),
    "login_failed_count" INTEGER NOT NULL DEFAULT 0,
    "login_locked_until" TIMESTAMP(3),
    "terms_accepted" BOOLEAN NOT NULL DEFAULT false,
    "privacy_accepted" BOOLEAN NOT NULL DEFAULT false,
    "terms_version" TEXT,
    "privacy_version" TEXT,
    "terms_document_hash" TEXT,
    "privacy_document_hash" TEXT,
    "terms_accepted_at" TIMESTAMP(3),
    "privacy_accepted_at" TIMESTAMP(3),
    "terms_consent_audit" TEXT,
    "privacy_consent_audit" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "individual_sessions" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "device_type" "DeviceType" NOT NULL,
    "hashed_refresh_token" TEXT NOT NULL,
    "user_agent" TEXT,
    "ip_address" TEXT,
    "last_accessed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "individual_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verifications" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "type" "VerificationType" NOT NULL,
    "code" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "failed_count" INTEGER NOT NULL DEFAULT 0,
    "last_attempt_at" TIMESTAMP(3),
    "blocked_until" TIMESTAMP(3),
    "used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "verifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_google_subject_key" ON "users"("google_subject");

-- CreateIndex
CREATE INDEX "individual_sessions_user_id_idx" ON "individual_sessions"("user_id");

-- CreateIndex
CREATE INDEX "individual_sessions_expires_at_idx" ON "individual_sessions"("expires_at");

-- CreateIndex
CREATE INDEX "verifications_expires_at_idx" ON "verifications"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "verifications_user_id_type_key" ON "verifications"("user_id", "type");

-- AddForeignKey
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_practice_test_id_fkey" FOREIGN KEY ("practice_test_id") REFERENCES "ielts_tests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "individual_sessions" ADD CONSTRAINT "individual_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verifications" ADD CONSTRAINT "verifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Assigned and individual attempts have distinct ownership paths.
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_exactly_one_test_source" CHECK (num_nonnulls("assignment_id", "practice_test_id") = 1);
CREATE UNIQUE INDEX "attempts_active_individual_test_key" ON "attempts" ("user_id", "practice_test_id") WHERE "practice_test_id" IS NOT NULL AND "status" = 'IN_PROGRESS';
