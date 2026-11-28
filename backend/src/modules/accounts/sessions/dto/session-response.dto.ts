import type { Session } from '@eduielts/ielts-client';
import { DeviceType } from '@eduielts/ielts-client';

export class SessionResponseDto {
  id: string;
  deviceType: DeviceType;
  //userAgent?: string;
  //ipAddress?: string;
  lastAccessedAt: Date;
  isCurrent?: boolean;

  constructor(session: Pick<Session, 'id' | 'deviceType' | 'lastAccessedAt'>, currentSessionId?: string) {
    this.id = session.id;
    this.deviceType = session.deviceType;
    this.lastAccessedAt = session.lastAccessedAt;
    this.isCurrent = currentSessionId ? session.id === currentSessionId : undefined;
  }
}
