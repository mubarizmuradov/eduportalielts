import { DeviceType } from '@eduielts/ielts-client';

export class CreateSessionDto {
  userId: string;
  deviceType: DeviceType;
  refreshToken: string;
  userAgent?: string;
  ipAddress?: string;
  expiresAt: Date;
}
