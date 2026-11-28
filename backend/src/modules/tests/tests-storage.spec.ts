import { ConfigService } from '@nestjs/config';
import { createHash, createHmac } from 'node:crypto';
import type { AuthContext } from '../auth/auth.types';
import { TestsService } from './tests.service';
import { EduportalStorageService } from './eduportal-storage.service';

const auth: AuthContext = { sessionId: 'ielts-session', eduportalSessionId: 'ep-session', user: {
  id: 'admin', email: 'admin@example.test', firstName: 'Admin', lastName: 'Test', avatarUrl: null,
  language: 'en', isSystemAdmin: true, accountType: 'EDUPORTAL',
} };

describe('question media ownership and recovery', () => {
  function setup() {
    const test = { id: 'test', academyId: 'academy', archivedAt: null, publishedForPractice: false, storageProvider: 'EDUPORTAL', storageState: 'READY', assets: [] };
    const db = { ieltsTest: { findUnique: jest.fn().mockResolvedValue(test), update: jest.fn() } };
    const remote = { enabled: true, platform: jest.fn(), commit: jest.fn() };
    const service = new TestsService(db as never, { tree: jest.fn().mockResolvedValue({ academies: [], campuses: [], classes: [] }) } as never,
      {} as never, {} as never, {} as never, remote as never);
    return { service, test, db, remote };
  }
  it('transfers media to platform before publishing and does not recharge on unpublish', async () => {
    const h = setup();
    await h.service.publish(auth.user, 'test', true, auth);
    expect(h.remote.platform).toHaveBeenCalledWith('test', auth);
    expect(h.db.ieltsTest.update).toHaveBeenCalledWith({ where: { id: 'test' }, data: { publishedForPractice: true } });
    h.remote.platform.mockClear();
    await h.service.publish(auth.user, 'test', false, auth);
    expect(h.remote.platform).not.toHaveBeenCalled();
  });
  it('does not publish when quota ownership transfer fails', async () => {
    const h = setup();
    h.remote.platform.mockRejectedValue(new Error('Offline'));
    await expect(h.service.publish(auth.user, 'test', true, auth)).rejects.toThrow('Offline');
    expect(h.db.ieltsTest.update).not.toHaveBeenCalled();
  });
  it('does not allow ordinary staff or individuals to publish', async () => {
    const h = setup();
    await expect(h.service.publish({ ...auth.user, isSystemAdmin: false }, 'test', true, auth)).rejects.toThrow();
    await expect(h.service.publish({ ...auth.user, accountType: 'INDIVIDUAL' }, 'test', true, auth)).rejects.toThrow();
    expect(h.remote.platform).not.toHaveBeenCalled();
  });
  it('recovers a lost commit response before exposing pending media', async () => {
    const h = setup(); h.test.storageState = 'PENDING';
    await expect(h.service.getForStaff(auth.user, 'test')).rejects.toThrow();
    expect(h.remote.commit).not.toHaveBeenCalled();
    await h.service.getForStaff(auth.user, 'test', auth);
    expect(h.remote.commit).toHaveBeenCalledWith('test', auth);
    expect(h.db.ieltsTest.update).toHaveBeenCalledWith({ where: { id: 'test' }, data: { storageState: 'READY' } });
  });
  it('keeps pending media hidden when remote commit fails', async () => {
    const h = setup(); h.test.storageState = 'PENDING';
    h.remote.commit.mockRejectedValue(new Error('Expired'));
    await expect(h.service.getForStaff(auth.user, 'test', auth)).rejects.toThrow('Expired');
    expect(h.db.ieltsTest.update).not.toHaveBeenCalled();
  });
});

describe('EduPortal storage bridge', () => {
  const fetchOriginal = global.fetch;
  afterEach(() => { global.fetch = fetchOriginal; });
  const service = () => new EduportalStorageService(new ConfigService({
    IELTS_STORAGE_MODE: 'eduportal', IELTS_STORAGE_SECRET: 's'.repeat(48),
    EDUPORTAL_STORAGE_API_URL: 'https://eduportal.example/api/integrations/ielts/storage',
  }) as never);
  it('forwards the live EduPortal session and signs the request without sending the secret', async () => {
    const mock = jest.fn().mockResolvedValue(new Response(JSON.stringify({ state: 'PENDING', uploads: [] }), { status: 200 }));
    global.fetch = mock;
    await service().reserve('test', 'academy', [], auth);
    const [url, options] = mock.mock.calls[0] as [URL, RequestInit];
    expect(url.href).toBe('https://eduportal.example/api/integrations/ielts/storage/test/reserve');
    expect(JSON.parse(options.body as string)).toMatchObject({ userId: 'admin', sessionId: 'ep-session', academyId: 'academy' });
    expect(options.headers).toMatchObject({ 'x-ielts-signature': expect.stringMatching(/^[a-f0-9]{64}$/) });
    const headers = options.headers as Record<string, string>;
    const digest = createHash('sha256').update(options.body as string).digest('hex');
    const expected = createHmac('sha256', 's'.repeat(48))
      .update(`${headers['x-ielts-timestamp']}\nPOST\n/integrations/ielts/storage/test/reserve\n${digest}`).digest('hex');
    expect(headers['x-ielts-signature']).toBe(expected);
    expect(JSON.stringify(options)).not.toContain('s'.repeat(48));
  });
  it('refuses individual identities and missing EduPortal session proofs', () => {
    expect(() => service().reserve('test', 'academy', [], { ...auth, eduportalSessionId: undefined })).toThrow();
    expect(() => service().reserve('test', 'academy', [], { ...auth, user: { ...auth.user, accountType: 'INDIVIDUAL' } })).toThrow();
  });
  it('returns a usable academy-quota error', async () => {
    global.fetch = jest.fn().mockResolvedValue(new Response(JSON.stringify({ code: 'storage_limit_exceeded' }), { status: 409 }));
    await expect(service().reserve('test', 'academy', [], auth)).rejects.toMatchObject({ response: { code: 'STORAGE_LIMIT_EXCEEDED' } });
  });
});
