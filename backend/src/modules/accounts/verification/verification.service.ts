import { BadRequestException, Injectable } from '@nestjs/common';
import { VerificationType, type Verification } from '@eduielts/ielts-client';
import * as bcrypt from 'bcrypt';
import { randomInt } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class VerificationService {
  constructor(private readonly prisma: PrismaService) {}
  async createVerification(userId: string, type: VerificationType) {
    const code = randomInt(100000, 1000000).toString();
    const hash = await bcrypt.hash(code, 10);
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const issued = await this.prisma.$transaction(
          async (tx) => {
            const now = new Date();
            const key = { userId_type: { userId, type } };
            const current = await tx.verification.findUnique({ where: key });
            if (current?.blockedUntil && current.blockedUntil > now)
              throw new BadRequestException('Too many code requests. Please try again later');
            const withinWindow =
              current?.lastAttemptAt && now.getTime() - current.lastAttemptAt.getTime() < 24 * 3600_000;
            const count = withinWindow && !current?.blockedUntil ? current!.attemptCount : 0;
            if (count + 1 >= 3) {
              await tx.verification.update({
                where: key,
                data: { blockedUntil: new Date(now.getTime() + 3 * 3600_000) },
              });
              return false;
            }
            const data = {
              code: hash,
              expiresAt: new Date(now.getTime() + 5 * 60_000),
              attemptCount: count + 1,
              failedCount: 0,
              lastAttemptAt: now,
              blockedUntil: null,
              usedAt: null,
            };
            await tx.verification.upsert({ where: key, create: { userId, type, ...data }, update: data });
            return true;
          },
          { isolationLevel: 'Serializable' },
        );
        if (!issued) throw new BadRequestException('Too many code requests. Please try again in 3 hours');
        return code;
      } catch (error) {
        if ((error as { code?: string }).code !== 'P2034' || attempt === 2) throw error;
      }
    }
    throw new BadRequestException('Please retry requesting the code');
  }
  private async check(userId: string, type: VerificationType, code: string): Promise<Verification> {
    const row = await this.prisma.verification.findUnique({ where: { userId_type: { userId, type } } });
    if (!row || row.usedAt || row.expiresAt <= new Date())
      throw new BadRequestException('Invalid or expired verification code');
    const { count } = await this.prisma.verification.updateMany({
      where: { id: row.id, code: row.code, usedAt: null, failedCount: { lt: 5 }, expiresAt: { gt: new Date() } },
      data: { failedCount: { increment: 1 } },
    });
    if (!count) throw new BadRequestException('Too many invalid verification attempts');
    if (!(await bcrypt.compare(code, row.code))) throw new BadRequestException('Invalid verification code');
    await this.prisma.verification.updateMany({
      where: { id: row.id, code: row.code, failedCount: { gt: 0 } },
      data: { failedCount: { decrement: 1 } },
    });
    return row;
  }
  async verifyCode(userId: string, type: VerificationType, code: string) {
    await this.check(userId, type, code);
    return true;
  }
  async consumeCode(userId: string, type: VerificationType, code: string, _target: Record<string, never> = {}) {
    const row = await this.check(userId, type, code);
    const { count } = await this.prisma.verification.updateMany({
      where: { id: row.id, code: row.code, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    if (!count) throw new BadRequestException('Invalid or expired verification code');
  }
  async deleteByUserAndType(userId: string, type: VerificationType) {
    await this.prisma.verification.deleteMany({ where: { userId, type, usedAt: { not: null } } });
  }
}
