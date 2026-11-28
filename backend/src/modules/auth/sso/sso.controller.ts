import { Controller, Get, Query, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type { Env } from '../../../config/env';
import { SESSION_COOKIE } from '../auth.cookies';
import { Public } from '../auth.guard';
import { AuthService } from '../auth.service';
import { SSO_STATE_COOKIE, SSO_STATE_TTL_SEC, SsoFlowError, SsoService } from './sso.service';

@Controller('auth/sso')
export class SsoController {
  constructor(
    private readonly sso: SsoService,
    private readonly auth: AuthService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  private get secure() {
    return this.config.get('COOKIE_SECURE', { infer: true }) || this.config.get('NODE_ENV', { infer: true }) === 'production';
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('start')
  async start(@Query('next') next: unknown, @Res() res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const { location, stateCookie } = await this.sso.start(next);
      res.cookie(SSO_STATE_COOKIE, stateCookie, {
        httpOnly: true,
        secure: this.secure,
        sameSite: 'lax',
        maxAge: SSO_STATE_TTL_SEC * 1000,
        path: '/',
      });
      res.redirect(302, location);
    } catch (error) {
      this.fail(res, error);
    }
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('callback')
  async callback(@Req() req: Request, @Res() res: Response) {
    res.clearCookie(SSO_STATE_COOKIE, { path: '/', secure: this.secure, sameSite: 'lax' });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      const { sessionToken, next } = await this.sso.complete({
        stateCookie: req.cookies?.[SSO_STATE_COOKIE] as string | undefined,
        requestUrl: req.originalUrl,
        userAgent: req.headers['user-agent'],
      });
      res.cookie(SESSION_COOKIE, sessionToken, {
        httpOnly: true,
        secure: this.secure,
        sameSite: 'lax',
        maxAge: this.auth.sessionTtlMs,
        path: '/',
      });
      res.clearCookie('access_token', { path: '/', secure: this.secure, sameSite: 'lax' });
      res.clearCookie('refresh_token', { path: '/', secure: this.secure, sameSite: 'lax' });
      res.clearCookie('ei_auth_handoff', { path: '/', secure: this.secure, sameSite: 'lax' });
      res.clearCookie('ei_google_state', { path: '/', secure: this.secure, sameSite: 'lax' });
      res.redirect(303, next);
    } catch (error) {
      this.fail(res, error);
    }
  }

  private fail(res: Response, error: unknown) {
    if (!(error instanceof SsoFlowError)) throw error;
    const query = new URLSearchParams({ error: error.code });
    if (error.next !== '/dashboard') query.set('next', error.next);
    res.redirect(303, `/login?${query}`);
  }
}
