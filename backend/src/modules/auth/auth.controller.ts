import { Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import type { Env } from '../../config/env';
import { staffAcademyIds } from '../identity/access.policy';
import { EduportalIdentityReader } from '../identity/eduportal-identity.reader';
import type { EduUser } from '../identity/identity.types';
import { SESSION_COOKIE } from './auth.cookies';
import { CurrentAuth, CurrentUser, Public } from './auth.guard';
import { AuthService } from './auth.service';
import type { AuthContext } from './auth.types';

/** Shared identity response and logout for EduPortal and individual sessions. */
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly identity: EduportalIdentityReader,
    private readonly config: ConfigService<Env, true>,
  ) {}

  @Public()
  @Post('logout')
  @HttpCode(200)
  async logout(@CurrentAuth() ctx: AuthContext | undefined, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(ctx, req.cookies?.refresh_token);
    const secure =
      this.config.get('COOKIE_SECURE', { infer: true }) || this.config.get('NODE_ENV', { infer: true }) === 'production';
    res.clearCookie(SESSION_COOKIE, { path: '/', httpOnly: true, secure, sameSite: 'lax' });
    res.clearCookie('access_token', { path: '/', httpOnly: true, secure, sameSite: 'lax' });
    res.clearCookie('refresh_token', { path: '/', httpOnly: true, secure, sameSite: 'lax' });
    res.clearCookie('ei_auth_handoff', { path: '/', httpOnly: true, secure, sameSite: 'lax' });
    res.clearCookie('ei_google_state', { path: '/', httpOnly: true, secure, sameSite: 'lax' });
    return { ok: true };
  }

  @Get('me')
  async me(@CurrentUser() user: EduUser) {
    const memberships = user.accountType === 'INDIVIDUAL'
      ? { academies: [], campuses: [], classes: [] }
      : await this.identity.getMembershipTree(user.id);
    return {
      user,
      memberships,
      staffAcademyIds: user.isSystemAdmin
        ? memberships.academies.map((a) => a.academyId)
        : staffAcademyIds(memberships),
    };
  }
}
