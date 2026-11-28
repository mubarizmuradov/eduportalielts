import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, createHmac } from 'node:crypto';
import { AppError, forbidden } from '../../common/errors';
import type { Env } from '../../config/env';
import type { AuthContext } from '../auth/auth.types';

export type MediaFile = { key: string; size: number; mimeType: string; sha256: string };
type Upload = { key: string; url: string; headers: Record<string, string> };

/** Only this backend receives upload grants. Browsers never receive the secret. */
@Injectable()
export class EduportalStorageService {
  constructor(private readonly config: ConfigService<Env, true>) {}
  get enabled() { return this.config.get('IELTS_STORAGE_MODE', { infer: true }) !== 'local'; }
  private actor(auth?: AuthContext) {
    if (!auth?.eduportalSessionId || auth.user.accountType === 'INDIVIDUAL') throw forbidden('An active EduPortal session is required');
    return { userId: auth.user.id, sessionId: auth.eduportalSessionId };
  }
  private async call<T>(id: string, operation: string, body: object): Promise<T> {
    const base = this.config.get('EDUPORTAL_STORAGE_API_URL', { infer: true });
    const secret = this.config.get('IELTS_STORAGE_SECRET', { infer: true });
    if (!base || !secret) throw new AppError(HttpStatus.SERVICE_UNAVAILABLE, 'STORAGE_UNAVAILABLE', 'EduPortal storage is not configured');
    const url = new URL(`${base.replace(/\/$/, '')}/${encodeURIComponent(id)}/${operation}`);
    const payload = JSON.stringify(body);
    const timestamp = String(Date.now());
    const digest = createHash('sha256').update(payload).digest('hex');
    // Sign the canonical backend route; reverse proxies may strip /api.
    const path = `/integrations/ielts/storage/${id}/${operation}`;
    const signature = createHmac('sha256', secret).update(`${timestamp}\nPOST\n${path}\n${digest}`).digest('hex');
    let response: Response;
    try {
      response = await fetch(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000),
        headers: { 'content-type': 'application/json', 'x-ielts-timestamp': timestamp, 'x-ielts-signature': signature }, body: payload });
    } catch { throw new AppError(HttpStatus.SERVICE_UNAVAILABLE, 'STORAGE_UNAVAILABLE', 'EduPortal storage could not be reached'); }
    if (!response.ok) {
      const error = await response.json().catch(() => ({})) as { code?: string; message?: unknown };
      const quota = error.code === 'storage_limit_exceeded';
      throw new AppError(quota ? HttpStatus.CONFLICT : HttpStatus.BAD_GATEWAY,
        quota ? 'STORAGE_LIMIT_EXCEEDED' : 'STORAGE_REQUEST_FAILED',
        quota ? 'Your academy storage quota is full. Free some space or upgrade its plan.' : 'EduPortal could not complete the media operation');
    }
    return await response.json() as T;
  }
  reserve(id: string, academyId: string, files: MediaFile[], auth?: AuthContext) {
    return this.call<{ state: string; uploads: Upload[] }>(id, 'reserve', { ...this.actor(auth), academyId, files });
  }
  async upload(grant: Upload, data: Buffer) {
    let response: Response;
    try {
      response = await fetch(grant.url, { method: 'PUT', headers: grant.headers, body: new Uint8Array(data), redirect: 'error', signal: AbortSignal.timeout(120_000) });
    } catch { throw new AppError(HttpStatus.BAD_GATEWAY, 'MEDIA_UPLOAD_FAILED', 'Question media could not be uploaded'); }
    // Immutable PUT retry: commit verifies the existing object's size and hash metadata.
    if (!response.ok && response.status !== 412) throw new AppError(HttpStatus.BAD_GATEWAY, 'MEDIA_UPLOAD_FAILED', 'Question media could not be uploaded');
  }
  commit(id: string, auth?: AuthContext) { return this.call<{ state: string }>(id, 'commit', this.actor(auth)); }
  cancel(id: string, auth?: AuthContext) { return this.call(id, 'cancel', this.actor(auth)); }
  platform(id: string, auth?: AuthContext) { return this.call(id, 'platform', this.actor(auth)); }
  read(id: string, key: string) { return this.call<{ url: string }>(id, 'read', { key }); }
}
