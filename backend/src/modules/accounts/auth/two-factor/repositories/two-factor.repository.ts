import type { Prisma } from '@eduielts/ielts-client';

export function writeTwoFactorSetupSecret(
  executor: Pick<Prisma.TransactionClient, 'user'>,
  userId: string,
  data: Prisma.UserUncheckedUpdateInput,
) {
  return executor.user.update({
    where: { id: userId },
    data,
  });
}

export function writeTwoFactorBackupCodes(
  executor: Pick<Prisma.TransactionClient, 'user'>,
  userId: string,
  data: Prisma.UserUncheckedUpdateInput,
) {
  return executor.user.update({
    where: { id: userId },
    data,
  });
}

export function enableTwoFactorAuthentication(
  executor: Pick<Prisma.TransactionClient, 'user'>,
  userId: string,
  data: Prisma.UserUncheckedUpdateInput,
) {
  return executor.user.update({
    where: { id: userId },
    data,
  });
}

export function disableTwoFactorAuthentication(
  executor: Pick<Prisma.TransactionClient, 'user'>,
  userId: string,
  data: Prisma.UserUncheckedUpdateInput,
) {
  return executor.user.update({
    where: { id: userId },
    data,
  });
}

export function consumeTwoFactorBackupCode(
  executor: Pick<Prisma.TransactionClient, '$executeRaw'>,
  userId: string,
  matchedHash: string,
) {
  return executor.$executeRaw`
      UPDATE "users"
      SET "two_factor_backup_codes" = array_remove("two_factor_backup_codes", ${matchedHash}),
          "updated_at" = CURRENT_TIMESTAMP
      WHERE "id" = ${userId}::uuid
        AND "is_two_factor_enabled" = true
        AND "deleted_at" IS NULL
        AND ${matchedHash} = ANY("two_factor_backup_codes")
    `;
}

/**
 * Records the TOTP time step that was just accepted. count 0 means this step (or
 * a later one) was already used, so the same code cannot be replayed.
 */
export function claimTwoFactorStep(executor: Pick<Prisma.TransactionClient, 'user'>, userId: string, step: number) {
  return executor.user.updateMany({
    where: {
      id: userId,
      OR: [{ twoFactorLastUsedStep: null }, { twoFactorLastUsedStep: { lt: step } }],
    },
    data: { twoFactorLastUsedStep: step },
  });
}
