import type { Prisma } from '@eduielts/ielts-client';

export function findTwoFactorUser(executor: Pick<Prisma.TransactionClient, 'user'>, userId: string) {
  return executor.user.findUnique({
    where: { id: userId },
  });
}

export function findTwoFactorStatus(executor: Pick<Prisma.TransactionClient, 'user'>, userId: string) {
  return executor.user.findUnique({
    where: { id: userId },
    select: {
      isTwoFactorEnabled: true,
    },
  });
}
