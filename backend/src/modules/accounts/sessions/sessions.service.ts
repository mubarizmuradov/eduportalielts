import { Injectable } from '@nestjs/common';
import { DeviceType, type Session } from '@eduielts/ielts-client';
import * as bcrypt from 'bcrypt';
import { createHash } from 'node:crypto';
import { UAParser } from 'ua-parser-js';
import { PrismaService } from '../prisma/prisma.service';
import { CreateSessionDto } from './dto/create-session.dto';

@Injectable()
export class SessionsService {
  constructor(private readonly prisma: PrismaService) {}
  private async hashToken(token: string) {
    return bcrypt.hash(createHash('sha256').update(token).digest('hex'), 10);
  }
  verifyRefreshToken(token: string, hash: string) {
    return bcrypt.compare(createHash('sha256').update(token).digest('hex'), hash);
  }
  parseDeviceType(userAgent?: string): Promise<DeviceType> {
    const device = new UAParser(userAgent).getResult().device.type;
    const mobile =
      ['mobile', 'tablet', 'wearable'].includes(device ?? '') ||
      (!!userAgent?.includes('Macintosh') && userAgent.includes('Touch'));
    return Promise.resolve(mobile ? DeviceType.MOBILE : DeviceType.DESKTOP);
  }
  async createSession(dto: CreateSessionDto) {
    const { refreshToken, ...data } = dto;
    // Each login creates its own row. Device type is descriptive only.
    return this.prisma.session.create({
      data: {
        ...data,
        hashedRefreshToken: await this.hashToken(refreshToken),
        userAgent: dto.userAgent?.slice(0, 300),
      },
    });
  }
  async updateSessionToken(id: string, token: string) {
    await this.prisma.session.update({ where: { id }, data: { hashedRefreshToken: await this.hashToken(token) } });
  }
  async rotateSession(session: Session, token: string, expiresAt: Date) {
    const hash = await this.hashToken(token);
    const { count } = await this.prisma.session.updateMany({
      where: {
        id: session.id,
        userId: session.userId,
        hashedRefreshToken: session.hashedRefreshToken,
        expiresAt: { gt: new Date() },
      },
      data: { hashedRefreshToken: hash, expiresAt, lastAccessedAt: new Date() },
    });
    return count === 1 ? hash : null;
  }
  findSessionById(id: string) {
    return this.prisma.session.findUnique({ where: { id } });
  }
  findAllUserSessions(userId: string) {
    return this.prisma.session.findMany({
      where: { userId, expiresAt: { gt: new Date() } },
      orderBy: { lastAccessedAt: 'desc' },
    });
  }
  async removeSession(id: string) {
    await this.prisma.session.deleteMany({ where: { id } });
  }
  async removeUserSession(userId: string, id: string) {
    await this.prisma.session.deleteMany({ where: { userId, id } });
  }
  async removeAllUserSessions(userId: string) {
    await this.prisma.session.deleteMany({ where: { userId } });
  }
  async updateLastAccessed(id: string) {
    await this.prisma.session.updateMany({ where: { id }, data: { lastAccessedAt: new Date() } });
  }
}
