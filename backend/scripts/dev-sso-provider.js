/**
 * Local OIDC fixture used by the demo sign-in screen and database e2e tests.
 * The production issuer lives in the EduPortal backend.
 */
const { createHash, generateKeyPairSync, randomBytes, randomUUID } = require('node:crypto');
const http = require('node:http');
const jwt = require('jsonwebtoken');

const USERS = ['teacher', 'mentor', 'manager', 'owner', 'student1', 'student2', 'outsider'];
const esc = (value) => String(value).replace(/[&<>"']/g, (character) => '&#' + character.charCodeAt(0) + ';');

async function startDevOidcIssuer({ port = 0, redirectUri, selectSession, testSession }) {
  const clientId = 'eduielts';
  const clientSecret = randomBytes(32).toString('hex');
  const key = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...key.publicKey.export({ format: 'jwk' }), use: 'sig', alg: 'RS256', kid: 'local-oidc' };
  const codes = new Map();
  let issuer;

  function json(res, value, status = 200) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(value));
  }

  async function form(req) {
    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 8192) throw new Error('request too large');
    }
    return new URLSearchParams(raw);
  }

  async function handle(req, res) {
    const url = new URL(req.url, issuer);
    if (req.method === 'GET' && url.pathname === '/oidc/.well-known/openid-configuration') {
      return json(res, {
        issuer,
        authorization_endpoint: issuer + '/authorize',
        token_endpoint: issuer + '/token',
        jwks_uri: issuer + '/jwks',
        response_types_supported: ['code'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'],
        token_endpoint_auth_methods_supported: ['client_secret_basic'],
        code_challenge_methods_supported: ['S256'],
        authorization_response_iss_parameter_supported: true,
      });
    }
    if (req.method === 'GET' && url.pathname === '/oidc/jwks') return json(res, { keys: [jwk] });

    if (url.pathname === '/oidc/authorize' && ['GET', 'POST'].includes(req.method)) {
      const params = req.method === 'GET' ? url.searchParams : await form(req);
      const state = params.get('state');
      const nonce = params.get('nonce');
      const challenge = params.get('code_challenge');
      if (
        params.get('client_id') !== clientId ||
        params.get('redirect_uri') !== redirectUri ||
        params.get('response_type') !== 'code' ||
        params.get('scope') !== 'openid' ||
        params.get('code_challenge_method') !== 'S256' ||
        !/^[A-Za-z0-9_-]{43}$/.test(challenge || '') ||
        !state || !nonce
      ) return json(res, { error: 'invalid_request' }, 400);

      if (req.method === 'GET' && !testSession) {
        const fields = [...params]
          .map(([name, value]) => '<input type="hidden" name="' + esc(name) + '" value="' + esc(value) + '">')
          .join('');
        const users = USERS.map((user) => '<p><button name="user" value="' + user + '">' + user + '@demo.az</button></p>').join('');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
        return res.end('<!doctype html><meta charset="utf-8"><title>Local EduPortal</title><h1>Local EduPortal sign-in</h1><form method="post">' + fields + users + '<button name="cancel" value="1">Cancel</button></form>');
      }

      const callback = new URL(redirectUri);
      callback.searchParams.set('state', state);
      callback.searchParams.set('iss', issuer);
      if (params.get('cancel')) {
        callback.searchParams.set('error', 'access_denied');
      } else {
        const session = testSession ? await testSession() : await selectSession(params.get('user'));
        if (!session) return json(res, { error: 'invalid_request' }, 400);
        const now = Date.now();
        for (const [code, saved] of codes) if (saved.expiresAt <= now) codes.delete(code);
        const code = randomBytes(32).toString('base64url');
        codes.set(code, { ...session, nonce, challenge, expiresAt: now + 60_000 });
        callback.searchParams.set('code', code);
      }
      res.writeHead(303, { Location: callback.href, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
      return res.end();
    }

    if (req.method === 'POST' && url.pathname === '/oidc/token') {
      const basic = 'Basic ' + Buffer.from(clientId + ':' + clientSecret).toString('base64');
      if (req.headers.authorization !== basic) return json(res, { error: 'invalid_client' }, 401);
      const params = await form(req);
      const code = params.get('code');
      const saved = codes.get(code);
      const verifier = params.get('code_verifier') || '';
      const challenge = createHash('sha256').update(verifier).digest('base64url');
      if (
        params.get('grant_type') !== 'authorization_code' ||
        params.get('redirect_uri') !== redirectUri ||
        !saved || saved.expiresAt <= Date.now() || saved.challenge !== challenge
      ) return json(res, { error: 'invalid_grant' }, 400);
      codes.delete(code);
      const token = jwt.sign({ sid: saved.sessionId, nonce: saved.nonce }, key.privateKey, {
        algorithm: 'RS256', keyid: jwk.kid, issuer, audience: clientId, subject: saved.userId, expiresIn: 60,
      });
      return json(res, { access_token: randomUUID(), token_type: 'Bearer', expires_in: 60, id_token: token });
    }

    return json(res, { error: 'not_found' }, 404);
  }

  const server = http.createServer((req, res) => {
    void handle(req, res).catch(() => {
      if (!res.headersSent) json(res, { error: 'server_error' }, 500);
      else res.end();
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  issuer = 'http://127.0.0.1:' + server.address().port + '/oidc';
  return { issuer, clientSecret, close: () => new Promise((resolve) => server.close(resolve)) };
}

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Local OIDC issuer cannot run in production');
  const adminUrl = new URL(process.env.EDUPORTAL_ADMIN_URL || '');
  if (!['localhost', '127.0.0.1'].includes(adminUrl.hostname) || !/(?:_dev|_test)$/.test(adminUrl.pathname)) {
    throw new Error('Only local dev/test databases are allowed');
  }

  const { PrismaClient } = require('@eduielts/eduportal-client');
  const { IDS } = require('./seed-dev-eduportal.js');
  const db = new PrismaClient({ datasourceUrl: adminUrl.href });
  const provider = await startDevOidcIssuer({
    port: Number(process.env.SSO_DEV_PORT || 4110),
    redirectUri: process.env.SSO_DEV_REDIRECT_URI || 'http://localhost:3200/api/auth/sso/callback',
    async selectSession(user) {
      if (!USERS.includes(user)) return null;
      const userId = IDS[user];
      const [row] = await db.$queryRaw`
        INSERT INTO sessions (id, user_id, device_type, hashed_refresh_token, expires_at)
        VALUES (${randomUUID()}, ${userId}, 'DESKTOP', 'dev-sso', now() + interval '7 days')
        ON CONFLICT (user_id, device_type) DO UPDATE SET expires_at = EXCLUDED.expires_at
        RETURNING id
      `;
      return { userId, sessionId: row.id };
    },
  });
  console.log('EDUPORTAL_OIDC_ISSUER=' + provider.issuer);
  console.log('EDUPORTAL_OIDC_CLIENT_SECRET=' + provider.clientSecret);
}

module.exports = { startDevOidcIssuer };
if (require.main === module) void main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
