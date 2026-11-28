import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
export class SignInCookies {
  constructor(protected readonly config: ConfigService) {}
  protected get cookieOptions() {
    return {
      httpOnly: true,
      secure: this.config.get('COOKIE_SECURE') || this.config.get('NODE_ENV') === 'production',
      sameSite: 'lax' as const,
      path: '/',
    };
  }
  protected setCookies(res: Response, access: string, refresh: string) {
    const duration = (key: string) => {
      const value = this.config.getOrThrow<string>(key);
      const units: Record<string, number> = { s: 1000, m: 60_000, h: 3600_000, d: 86_400_000 };
      return Number(value.slice(0, -1)) * units[value.slice(-1)];
    };
    res.cookie('access_token', access, { ...this.cookieOptions, maxAge: duration('INDIVIDUAL_ACCESS_TTL') });
    res.cookie('refresh_token', refresh, { ...this.cookieOptions, maxAge: duration('INDIVIDUAL_REFRESH_TTL') });
  }
}
