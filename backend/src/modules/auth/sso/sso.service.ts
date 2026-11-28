import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { randomBytes } from 'node:crypto';
import type { Env } from '../../../config/env';
import { EduportalIdentityReader } from '../../identity/eduportal-identity.reader';
import { AuthService } from '../auth.service';
import { OidcClientService } from './oidc-client.service';
import { safeEqual, safeNextPath } from './sso-state';

export const SSO_STATE_COOKIE = 'ei_sso_state';
export const SSO_STATE_TTL_SEC = 10 * 60;

interface StatePayload {
  typ: 'eduielts-oidc-state';
  state: string;
  nonce: string;
  verifier: string;
  next: string;
}

type SsoErrorCode = 'SSO_STATE_MISMATCH' | 'SSO_INVALID_TOKEN' | 'SSO_DENIED' | 'SSO_SESSION_ENDED' | 'SSO_UNAVAILABLE';

export class SsoFlowError extends Error {
  constructor(
    readonly code: SsoErrorCode,
    readonly next: string,
  ) {
    super(code);
  }
}

@Injectable()
export class SsoService {
  private readonly log = new Logger(SsoService.name);

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly jwt: JwtService,
    private readonly oidc: OidcClientService,
    private readonly identity: EduportalIdentityReader,
    private readonly auth: AuthService,
  ) {}

  private get redirectUri() {
    const origin = new URL(this.config.get('PUBLIC_URL', { infer: true })).origin;
    return `${origin}${this.config.get('PUBLIC_API_PREFIX', { infer: true })}/auth/sso/callback`;
  }

  async start(nextRaw: unknown) {
    const payload: StatePayload = {
      typ: 'eduielts-oidc-state',
      state: randomBytes(32).toString('base64url'),
      nonce: randomBytes(32).toString('base64url'),
      verifier: randomBytes(32).toString('base64url'),
      next: safeNextPath(nextRaw),
    };
    const { state, nonce, verifier, next } = payload;
    const location = await this.oidc.start(this.redirectUri, state, nonce, verifier).catch(() => {
      this.log.warn('EduPortal OIDC authorization is unavailable');
      throw new SsoFlowError('SSO_UNAVAILABLE', next);
    });
    const stateCookie = await this.jwt.signAsync(payload, {
      secret: this.config.get('IELTS_JWT_SECRET', { infer: true }),
      expiresIn: SSO_STATE_TTL_SEC,
    });
    return { location, stateCookie };
  }

  async complete(input: { stateCookie?: string; requestUrl: string; userAgent?: string }) {
    const saved = await this.readState(input.stateCookie);
    const next = saved?.next ?? '/dashboard';
    const callback = new URL(this.redirectUri);
    callback.search = new URL(input.requestUrl, callback.origin).search;
    const states = callback.searchParams.getAll('state');
    if (!saved || states.length !== 1 || !safeEqual(states[0], saved.state)) {
      throw new SsoFlowError('SSO_STATE_MISMATCH', next);
    }
    if (callback.searchParams.has('error')) {
      throw new SsoFlowError('SSO_DENIED', next);
    }
    const codes = callback.searchParams.getAll('code');
    if (codes.length !== 1 || !codes[0] || codes[0].length > 1024) {
      throw new SsoFlowError('SSO_INVALID_TOKEN', next);
    }

    const { userId, eduportalSessionId } = await this.oidc
      .redeem(callback, saved.state, saved.nonce, saved.verifier)
      .catch(() => {
        this.log.warn('EduPortal OIDC code exchange or ID token validation failed');
        throw new SsoFlowError('SSO_INVALID_TOKEN', next);
      });

    const sessionOk = await this.identity.isEduportalSessionValid(eduportalSessionId, userId);
    const user = sessionOk ? await this.identity.findActiveUser(userId) : null;
    if (!user) throw new SsoFlowError('SSO_SESSION_ENDED', next);

    const sessionToken = await this.auth.createSession(user.id, eduportalSessionId, input.userAgent);
    return { sessionToken, next };
  }

  private async readState(cookie: string | undefined): Promise<StatePayload | null> {
    if (!cookie) return null;
    try {
      const payload = await this.jwt.verifyAsync<StatePayload>(cookie, {
        secret: this.config.get('IELTS_JWT_SECRET', { infer: true }),
        algorithms: ['HS256'],
      });
      if (
        payload.typ === 'eduielts-oidc-state' &&
        typeof payload.state === 'string' &&
        typeof payload.nonce === 'string' &&
        typeof payload.verifier === 'string'
      ) {
        return { ...payload, next: safeNextPath(payload.next) };
      }
    } catch {
      return null;
    }
    return null;
  }
}
