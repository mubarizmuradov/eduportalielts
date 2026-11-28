import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Configuration } from 'openid-client' with { "resolution-mode": "import" };
import type { Env } from '../../../config/env';

@Injectable()
export class OidcClientService {
  private configuration?: Promise<Configuration>;

  constructor(private readonly config: ConfigService<Env, true>) {}

  private async connect() {
    const oidc = await import('openid-client');
    const issuer = new URL(this.config.get('EDUPORTAL_OIDC_ISSUER', { infer: true }));
    const secret = this.config.get('EDUPORTAL_OIDC_CLIENT_SECRET', { infer: true });
    const configuration = await oidc.discovery(
      issuer,
      this.config.get('EDUPORTAL_OIDC_CLIENT_ID', { infer: true }),
      { token_endpoint_auth_method: 'client_secret_basic' },
      oidc.ClientSecretBasic(secret),
      {
        timeout: 5,
        execute: issuer.protocol === 'http:' ? [oidc.allowInsecureRequests] : [],
      },
    );
    configuration.timeout = 5;
    oidc.enableNonRepudiationChecks(configuration);
    return configuration;
  }

  private getConfiguration() {
    this.configuration ??= this.connect().catch((error: unknown) => {
      this.configuration = undefined;
      throw error;
    });
    return this.configuration;
  }

  async start(redirectUri: string, state: string, nonce: string, verifier: string) {
    const oidc = await import('openid-client');
    const configuration = await this.getConfiguration();
    return oidc.buildAuthorizationUrl(configuration, {
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid',
      state,
      nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: 'S256',
      claims: JSON.stringify({ id_token: { sid: { essential: true } } }),
    }).href;
  }

  async redeem(callback: URL, state: string, nonce: string, verifier: string) {
    const oidc = await import('openid-client');
    const configuration = await this.getConfiguration();
    const tokens = await oidc.authorizationCodeGrant(configuration, callback, {
      expectedState: state,
      expectedNonce: nonce,
      pkceCodeVerifier: verifier,
      idTokenExpected: true,
    });
    const claims = tokens.claims();
    const userId = claims?.sub;
    const eduportalSessionId = claims?.sid;
    if (typeof userId !== 'string' || !userId || typeof eduportalSessionId !== 'string' || !eduportalSessionId) {
      throw new Error('EduPortal ID token has no user or session ID');
    }
    return { userId, eduportalSessionId };
  }
}
