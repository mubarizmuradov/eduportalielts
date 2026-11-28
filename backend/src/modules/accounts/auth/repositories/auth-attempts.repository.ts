import type { Prisma } from '@eduielts/ielts-client';

export type AuthAttemptKind = 'login' | 'twoFactor';

type UserExecutor = Pick<Prisma.TransactionClient, 'user'>;

function attemptState(
  kind: AuthAttemptKind,
  failedCount: number,
  lockedUntil: Date | null,
): Prisma.UserUncheckedUpdateInput {
  return kind === 'login'
    ? { loginFailedCount: failedCount, loginLockedUntil: lockedUntil }
    : { twoFactorFailedCount: failedCount, twoFactorLockedUntil: lockedUntil };
}

/** Atomically counts one more failure and returns the new total. */
export async function incrementAuthFailures(
  executor: UserExecutor,
  userId: string,
  kind: AuthAttemptKind,
): Promise<number> {
  if (kind === 'login') {
    const user = await executor.user.update({
      where: { id: userId },
      data: { loginFailedCount: { increment: 1 } },
      select: { loginFailedCount: true },
    });
    return user.loginFailedCount;
  }

  const user = await executor.user.update({
    where: { id: userId },
    data: { twoFactorFailedCount: { increment: 1 } },
    select: { twoFactorFailedCount: true },
  });
  return user.twoFactorFailedCount;
}

export function lockAuthAttempts(executor: UserExecutor, userId: string, kind: AuthAttemptKind, until: Date) {
  return executor.user.update({
    where: { id: userId },
    data: attemptState(kind, 0, until),
  });
}

export function resetAuthFailures(executor: UserExecutor, userId: string, kind: AuthAttemptKind) {
  return executor.user.update({
    where: { id: userId },
    data: attemptState(kind, 0, null),
  });
}
