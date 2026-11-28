import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  type AuthAttemptKind,
  incrementAuthFailures,
  lockAuthAttempts,
  resetAuthFailures,
} from '../repositories/auth-attempts.repository';

const MAX_FAILURES: Record<AuthAttemptKind, number> = {
  login: 10,
  twoFactor: 5,
};
const LOCK_MINUTES = 15;

const LOCKED_ERROR: Record<AuthAttemptKind, string> = {
  login: 'LOGIN_TEMPORARILY_LOCKED',
  twoFactor: 'TWO_FACTOR_TEMPORARILY_LOCKED',
};

/**
 * Per-account limits on wrong passwords and wrong 2FA codes. The per-IP
 * throttle alone does not stop guesses spread over many addresses.
 */
@Injectable()
export class AuthAttemptsService {
  constructor(private readonly prisma: PrismaService) {}

  assertNotLocked(lockedUntil: Date | null, kind: AuthAttemptKind): void {
    const now = Date.now();
    if (!lockedUntil || lockedUntil.getTime() <= now) return;

    throw new HttpException(
      {
        message: 'Too many failed attempts. Please try again later',
        error: LOCKED_ERROR[kind],
        retryAfterSeconds: Math.ceil((lockedUntil.getTime() - now) / 1000),
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  async recordFailure(userId: string, kind: AuthAttemptKind): Promise<void> {
    const failures = await incrementAuthFailures(this.prisma, userId, kind);
    if (failures >= MAX_FAILURES[kind]) {
      const until = new Date(Date.now() + LOCK_MINUTES * 60 * 1000);
      await lockAuthAttempts(this.prisma, userId, kind, until);
    }
  }

  async recordSuccess(
    user: { id: string; failedCount: number; lockedUntil: Date | null },
    kind: AuthAttemptKind,
  ): Promise<void> {
    if (user.failedCount === 0 && user.lockedUntil === null) return;
    await resetAuthFailures(this.prisma, user.id, kind);
  }
}
