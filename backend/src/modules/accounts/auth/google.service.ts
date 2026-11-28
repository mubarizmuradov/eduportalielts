import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Configuration } from 'openid-client' with { 'resolution-mode': 'import' };
import { randomBytes } from 'node:crypto';
import { safeNextPath } from '../../auth/sso/sso-state';
import { sanitizeGoogleProfileName } from '../common/utils/azerbaijani-latin-name.util';
import { AuthService } from './application/auth.service';
import type { LoginContext } from './types/auth.types';

type GoogleState = { typ: 'ielts-google'; state: string; nonce: string; verifier: string; next: string };
@Injectable()
export class GoogleService {
  private configuration?: Promise<Configuration>;
  constructor(
    private readonly config: ConfigService,
    private readonly jwt: JwtService,
    private readonly auth: AuthService,
  ) {}
  private async getConfiguration() {
    if (!this.config.get<string>('GOOGLE_CLIENT_ID') || !this.config.get<string>('GOOGLE_CLIENT_SECRET')) {
      throw new BadRequestException('Google sign-in is not configured');
    }
    this.configuration ??= (async () => {
      const oidc = await import('openid-client');
      const configuration = await oidc.discovery(
        new URL('https://accounts.google.com'),
        this.config.getOrThrow<string>('GOOGLE_CLIENT_ID'),
        this.config.getOrThrow<string>('GOOGLE_CLIENT_SECRET'),
        undefined,
        { timeout: 5 },
      );
      oidc.enableNonRepudiationChecks(configuration);
      return configuration;
    })().catch((error: unknown) => {
      this.configuration = undefined;
      throw error;
    });
    return this.configuration;
  }
  get callbackUrl() {
    return new URL('/api/auth/google/callback', this.config.getOrThrow<string>('PUBLIC_URL'));
  }
  async start(next: unknown) {
    const oidc = await import('openid-client');
    const state: GoogleState = {
      typ: 'ielts-google',
      state: randomBytes(32).toString('base64url'),
      nonce: randomBytes(32).toString('base64url'),
      verifier: randomBytes(32).toString('base64url'),
      next: safeNextPath(next),
    };
    const url = oidc.buildAuthorizationUrl(await this.getConfiguration(), {
      redirect_uri: this.callbackUrl.href,
      response_type: 'code',
      scope: 'openid email profile',
      state: state.state,
      nonce: state.nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(state.verifier),
      code_challenge_method: 'S256',
    });
    const cookie = await this.jwt.signAsync(state, { expiresIn: '10m' });
    return { url: url.href, cookie };
  }
  async complete(rawUrl: string, cookie: string | undefined, context: LoginContext) {
    if (!cookie) throw new BadRequestException('Google sign-in expired');
    const saved = await this.jwt.verifyAsync<GoogleState>(cookie, { algorithms: ['HS256'] });
    if (saved.typ !== 'ielts-google') throw new BadRequestException('Invalid Google sign-in state');
    const callback = this.callbackUrl;
    callback.search = new URL(rawUrl, callback.origin).search;
    const oidc = await import('openid-client');
    const configuration = await this.getConfiguration();
    const tokens = await oidc.authorizationCodeGrant(configuration, callback, {
      expectedState: saved.state,
      expectedNonce: saved.nonce,
      pkceCodeVerifier: saved.verifier,
      idTokenExpected: true,
    });
    const claims = tokens.claims()!;
    const profile = await oidc.fetchUserInfo(configuration, tokens.access_token, claims.sub);
    if (profile.email_verified !== true || typeof profile.email !== 'string')
      throw new BadRequestException('Google email is not verified');
    const result = await this.auth.handleGoogleCallback(
      {
        googleSubject: claims.sub,
        email: profile.email.trim().toLowerCase(),
        emailVerified: true,
        firstName: sanitizeGoogleProfileName(typeof profile.given_name === 'string' ? profile.given_name : ''),
        lastName: sanitizeGoogleProfileName(typeof profile.family_name === 'string' ? profile.family_name : ''),
      },
      context,
    );
    return { result, next: safeNextPath(saved.next) };
  }
}
