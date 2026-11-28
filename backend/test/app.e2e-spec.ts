/**
 * End-to-end test against REAL databases:
 *  - TEST_DATABASE_URL: EduPortal IELTS test database (migrated and emptied by this test)
 *  - EDUPORTAL_DATABASE_URL: EduPortal database through the SELECT-only role
 *  - EDUPORTAL_ADMIN_URL: same EduPortal DB as superuser, ONLY to seed fixtures
 * The EduPortal DB must be a LOCAL copy built from EduPortal's own migrations.
 */
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient as EduClient } from '@eduielts/eduportal-client';
import { PrismaClient as IeltsClient } from '@eduielts/ielts-client';
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';

/* eslint-disable @typescript-eslint/no-require-imports */
const { IDS } = require('../scripts/seed-dev-eduportal.js');
const { startDevOidcIssuer } = require('../scripts/dev-sso-provider.js');
const { makeSamplePackage } = require('../samples/sample-package.js');
const { makeGeneralSamplePackage } = require('../samples/general-sample-package.js');
const handoffAcademic = require('./fixtures/content-1.0.0/academic-structure.json');
const { toneWav } = require('../samples/media.js');
/* eslint-enable @typescript-eslint/no-require-imports */

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/ielts_test';
process.env.EDUPORTAL_DATABASE_URL ??= 'postgresql://eduielts_readonly:readonly@localhost:5432/eduportal_dev';
process.env.EDUPORTAL_ADMIN_URL ??= 'postgresql://postgres:postgres@localhost:5432/eduportal_dev';
process.env.IELTS_JWT_SECRET = 'e2e-ielts-secret-0123456789abcdef0123456789';
process.env.CORS_ORIGIN = 'http://localhost:3200';
process.env.UPLOAD_DIR = join(tmpdir(), 'eduielts-e2e-uploads');
process.env.NODE_ENV = 'test';
process.env.PUBLIC_URL = 'http://localhost:3200';
process.env.IELTS_STORAGE_MODE = 'local';
const redirectUri = new URL('/api/auth/sso/callback', process.env.PUBLIC_URL).href;

const H = { 'x-eduielts-request': '1' };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

describe('EduPortal IELTS e2e (real EduPortal schema)', () => {
  let app: INestApplication;
  let base: string;
  let db: IeltsClient;
  let provider: { issuer: string; clientSecret: string; close: () => Promise<void> };
  let selectedSession: { userId: string; sessionId: string };
  const cookies: Record<string, string> = {};

  beforeAll(async () => {
    if (!/test/.test(new URL(process.env.DATABASE_URL!).pathname))
      throw new Error('TEST_DATABASE_URL must point to a database whose name contains "test"');
    execSync('npx prisma migrate deploy --schema prisma/ielts/schema.prisma', { env: { ...process.env }, stdio: 'ignore' });
    db = new IeltsClient({ datasourceUrl: process.env.DATABASE_URL });
    await db.$executeRawUnsafe(
      'TRUNCATE speaking_recordings, attempts, assignments, test_assets, ielts_tests, auth_sessions, sso_assertions, verifications, individual_sessions, users CASCADE',
    );
    execSync('node scripts/seed-dev-eduportal.js', { env: { ...process.env }, stdio: 'ignore' });
    provider = await startDevOidcIssuer({ redirectUri, testSession: () => selectedSession });
    process.env.EDUPORTAL_OIDC_ISSUER = provider.issuer;
    process.env.EDUPORTAL_OIDC_CLIENT_SECRET = provider.clientSecret;
    const { AppModule } = require('../src/app.module') as typeof import('../src/app.module');
    const { configureApp } = require('../src/main') as typeof import('../src/main');
    const nest = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['error'], bodyParser: false });
    await configureApp(nest);
    await nest.listen(0, '127.0.0.1');
    app = nest;
    base = (await nest.getUrl()).replace('[::1]', 'localhost');
    for (const who of ['teacher', 'mentor', 'manager', 'owner', 'student1', 'student2', 'outsider']) cookies[who] = await login(who);
  });

  afterAll(async () => {
    await db?.$disconnect();
    await app?.close();
    await provider?.close();
  });

  async function beginLogin(who: string) {
    const userId: string = IDS[who];
    const admin = new EduClient({ datasourceUrl: process.env.EDUPORTAL_ADMIN_URL });
    await admin.$executeRawUnsafe(
      `INSERT INTO sessions (id, user_id, device_type, hashed_refresh_token, expires_at)
       VALUES ($1,$2,'MOBILE','x', now() + interval '1 day')
       ON CONFLICT (user_id, device_type) DO UPDATE SET expires_at = EXCLUDED.expires_at`,
      randomUUID(),
      userId,
    );
    const [row] = await admin.$queryRawUnsafe<{ id: string }[]>(
      `SELECT id FROM sessions WHERE user_id = $1 AND device_type = 'MOBILE'`,
      userId,
    );
    await admin.$disconnect();
    selectedSession = { userId, sessionId: row.id };
    const start = await request(base).get('/auth/sso/start').expect(302);
    const stateCookie = (start.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('ei_sso_state='))!.split(';')[0];
    const authorize = await fetch(start.headers.location, { redirect: 'manual' });
    expect(authorize.status).toBe(303);
    const callback = new URL(authorize.headers.get('location')!);
    return { stateCookie, callbackPath: '/auth/sso/callback' + callback.search, sessionId: row.id };
  }

  async function login(who: string) {
    const { stateCookie, callbackPath } = await beginLogin(who);
    const res = await request(base).get(callbackPath).set('Cookie', stateCookie).expect(303);
    expect(res.headers.location).toBe('/dashboard');
    return (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('ei_session='))!.split(';')[0];
  }

  const as = (who: string) => ({
    get: (url: string) => request(base).get(url).set('Cookie', cookies[who]),
    post: (url: string, body?: object) => request(base).post(url).set('Cookie', cookies[who]).set(H).send(body),
    put: (url: string, body?: object) => request(base).put(url).set('Cookie', cookies[who]).set(H).send(body),
    patch: (url: string, body?: object) => request(base).patch(url).set('Cookie', cookies[who]).set(H).send(body),
    del: (url: string) => request(base).delete(url).set('Cookie', cookies[who]).set(H),
  });

  it('rejects a callback in another browser, code reuse and a revoked EduPortal session', async () => {
    const { stateCookie, callbackPath, sessionId } = await beginLogin('outsider');
    const unbound = await request(base).get(callbackPath).expect(303);
    expect(unbound.headers.location).toContain('SSO_STATE_MISMATCH');

    const signedIn = await request(base).get(callbackPath).set('Cookie', stateCookie).expect(303);
    expect(signedIn.headers.location).toBe('/dashboard');
    const cookie = (signedIn.headers['set-cookie'] as unknown as string[])
      .find((value) => value.startsWith('ei_session='))!.split(';')[0];
    const replay = await request(base).get(callbackPath).set('Cookie', stateCookie).expect(303);
    expect(replay.headers.location).toContain('SSO_INVALID_TOKEN');

    await request(base).get('/auth/me').set('Cookie', cookie).expect(200);
    const admin = new EduClient({ datasourceUrl: process.env.EDUPORTAL_ADMIN_URL });
    try {
      await admin.$executeRaw`DELETE FROM sessions WHERE id = ${sessionId}`;
      await request(base).get('/auth/me').set('Cookie', cookie).expect(401);
    } finally {
      await admin.$disconnect();
    }

    // Refresh the fixture for the later authorization tests.
    cookies.outsider = await login('outsider');
  });

  let testId: string;
  let assignmentId: string;
  let attemptId: string;

  it('health checks both databases and EduPortal is read-only', async () => {
    const r = await request(base).get('/health/ready').expect(200);
    expect(r.body).toMatchObject({ ieltsDatabase: true, eduportalDatabase: true });
    const ro = new EduClient({ datasourceUrl: process.env.EDUPORTAL_DATABASE_URL });
    await expect(ro.$executeRawUnsafe(`UPDATE users SET first_name = 'x' WHERE id = '${IDS.owner}'`)).rejects.toThrow();
    await ro.$disconnect();
  });

  it('owner, manager, teacher and mentor are staff; students are not', async () => {
    for (const who of ['owner', 'manager', 'teacher', 'mentor']) {
      const me = await as(who).get('/auth/me').expect(200);
      expect(me.body.staffAcademyIds).toEqual([IDS.academy]);
    }
    const s = await as('student1').get('/auth/me').expect(200);
    expect(s.body.staffAcademyIds).toEqual([]);
    await request(base).get('/tests').expect(401);
  });

  it('validates packages and refuses non-IELTS ones', async () => {
    const bad = makeSamplePackage();
    bad.reading.sections[0].questionGroups[0].questions[0].number = 7;
    const v = await as('teacher').post('/tests/validate', { package: bad }).expect(200);
    expect(v.body.ok).toBe(false);
    expect(v.body.errors.length).toBeGreaterThan(0);
    const imp = await as('teacher').post('/tests/import', { academyId: IDS.academy, package: bad }).expect(422);
    expect(imp.body.code).toBe('INVALID_PACKAGE');
    const good = await as('teacher').post('/tests/validate', { package: makeSamplePackage() }).expect(200);
    expect(good.body.ok).toBe(true);
    expect(good.body.summary.listening.questions).toBe(40);
  });

  it('only staff import tests into their academy', async () => {
    await as('student1').post('/tests/import', { academyId: IDS.academy, package: makeSamplePackage() }).expect(403);
    await as('outsider').post('/tests/import', { academyId: IDS.academy, package: makeSamplePackage() }).expect(403);
    const r = await as('teacher').post('/tests/import', { academyId: IDS.academy, package: makeSamplePackage() }).expect(201);
    testId = r.body.id;
    const list = await as('mentor').get('/tests').expect(200);
    expect(list.body.map((t: Any) => t.id)).toContain(testId);
    const preview = await as('manager').get(`/tests/${testId}`).expect(200);
    expect(preview.body.staff.listening[0].transcript).toContain('Fletcher');
    expect(preview.body.answerKey).toBeUndefined();
    await as('outsider').get(`/tests/${testId}`).expect(403);
    const audio = await as('teacher').get(`/tests/${testId}/assets/listening-part-1`).expect(200);
    expect(audio.headers['content-type']).toBe('audio/wav');
  });

  it('assigns a test to a class the user manages', async () => {
    const classes = await as('mentor').get('/assignments/classes').expect(200);
    expect(classes.body.map((c: Any) => c.id)).toContain(IDS.class);
    const window = { opensAt: new Date(Date.now() - 60_000), closesAt: new Date(Date.now() + 86_400_000) };
    await as('student1').post('/assignments', { testId, classId: IDS.class, ...window }).expect(403);
    const r = await as('mentor').post('/assignments', { testId, classId: IDS.class, title: 'Mock 1', ...window }).expect(201);
    assignmentId = r.body.id;
    const mine = await as('student1').get('/assignments/mine').expect(200);
    expect(mine.body).toHaveLength(1);
    expect(mine.body[0]).toMatchObject({ id: assignmentId, title: 'Mock 1', attempt: null });
    expect((await as('outsider').get('/assignments/mine').expect(200)).body).toHaveLength(0);
    await as('outsider').post(`/assignments/${assignmentId}/start`).expect(403);
  });

  it('runs Listening → Reading → Writing → Speaking with server-side rules', async () => {
    const start = await as('student1').post(`/assignments/${assignmentId}/start`).expect(200);
    attemptId = start.body.id;
    expect((await as('student1').post(`/assignments/${assignmentId}/start`).expect(200)).body.id).toBe(attemptId);

    let s = await as('student1').get(`/attempts/${attemptId}/state`).expect(200);
    expect(s.body.attempt.currentModule).toBe('listening');
    expect(s.body.content.parts).toHaveLength(4);
    expect(JSON.stringify(s.body.content)).not.toMatch(/"answers?"\s*:|transcript/);
    expect(s.body.candidate.number).toMatch(/^\d{6}$/);
    await as('student2').get(`/attempts/${attemptId}/state`).expect(404);
    await as('student1').get(`/tests/${testId}/assets/listening-part-1`).expect(200);

    await as('student1')
      .put(`/attempts/${attemptId}/answers`, { module: 'listening', answers: { 1: 'fletcher', 2: '42', 3: 'doctor', 19: 'D', 20: 'B', 99: 'x' } })
      .expect(200);
    s = await as('student1').post(`/attempts/${attemptId}/finish-module`, { module: 'listening' }).expect(200);
    expect(s.body.attempt.currentModule).toBe('reading');
    expect(s.body.content.sections).toHaveLength(3);
    // The recording is gone once Listening is over; no going back.
    await as('student1').get(`/tests/${testId}/assets/listening-part-1`).expect(403);
    await as('student1').put(`/attempts/${attemptId}/answers`, { module: 'listening', answers: { 4: '3' } }).expect(409);

    await as('student1').put(`/attempts/${attemptId}/answers`, { module: 'reading', answers: { 1: 'TRUE', 4: 'NOT_GIVEN', 14: 'vii', 23: 'A' } }).expect(200);
    s = await as('student1').post(`/attempts/${attemptId}/finish-module`, { module: 'reading' }).expect(200);
    expect(s.body.attempt.currentModule).toBe('writing');
    expect(s.body.content.tasks).toHaveLength(2);
    await as('student1').put(`/attempts/${attemptId}/writing`, { task1: 'The chart shows commuters.', task2: 'Some people believe…' }).expect(200);
    s = await as('student1').post(`/attempts/${attemptId}/finish-module`, { module: 'writing' }).expect(200);
    expect(s.body.attempt.currentModule).toBe('speaking');

    const wav = Buffer.from(toneWav(1), 'base64');
    await request(base).post(`/attempts/${attemptId}/recordings?part=1&index=0&durationMs=1000`).set('Cookie', cookies.student1).set(H).attach('audio', wav, 'a.wav').expect(201);
    await request(base).post(`/attempts/${attemptId}/recordings?part=2&index=0`).set('Cookie', cookies.student1).set(H).attach('audio', wav, 'b.wav').expect(201);
    await request(base).post(`/attempts/${attemptId}/recordings?part=1&index=40`).set('Cookie', cookies.student1).set(H).attach('audio', wav, 'a.wav').expect(400);
    await request(base).post(`/attempts/${attemptId}/recordings?part=1&index=1`).set('Cookie', cookies.student1).set(H).attach('audio', Buffer.from('not audio at all'), 'x.wav').expect(415);
    s = await as('student1').get(`/attempts/${attemptId}/state`).expect(200);
    expect(s.body.saved.recordings).toHaveLength(2);
    s = await as('student1').post(`/attempts/${attemptId}/finish-module`, { module: 'speaking' }).expect(200);
    expect(s.body.attempt).toMatchObject({ currentModule: null, status: 'SUBMITTED' });
  });

  it('teachers mark Writing and Speaking; results reach students only when released', async () => {
    const blocked = await as('student1').get(`/attempts/${attemptId}/result`).expect(403);
    expect(blocked.body.code).toBe('RESULTS_NOT_RELEASED');

    const report = await as('teacher').get(`/assignments/${assignmentId}`).expect(200);
    const row = report.body.rows.find((r: Any) => r.user.id === IDS.student1);
    expect(row.attempt).toMatchObject({ status: 'SUBMITTED', listeningRaw: 4, readingRaw: 4 });
    expect(report.body.rows.some((r: Any) => r.user.id === IDS.student2 && r.attempt === null)).toBe(true);

    await as('student2').put(`/attempts/${attemptId}/grade`, { speaking: { fc: 6, lr: 6, gra: 6, p: 6 } }).expect(403);
    const graded = await as('teacher')
      .put(`/attempts/${attemptId}/grade`, {
        writing: { task1: { ta: 6, cc: 6, lr: 6, gra: 5 }, task2: { ta: 6, cc: 7, lr: 6, gra: 6 }, comment: 'Good structure.' },
        speaking: { fc: 6, lr: 6, gra: 6, p: 7 },
      })
      .expect(200);
    expect(graded.body.attempt.status).toBe('GRADED');
    expect(graded.body.bands).toMatchObject({ listening: 2.5, reading: 2.5, writing: 6, speaking: 6.5, overall: 4.5 }) // (2.5+2.5+6+6.5)/4 = 4.375;
    expect(graded.body.transcripts).toHaveLength(4);

    await as('teacher').patch(`/assignments/${assignmentId}`, { resultsReleased: true }).expect(200);
    const res = await as('student1').get(`/attempts/${attemptId}/result`).expect(200);
    expect(res.body.staff).toBe(false);
    expect(res.body.transcripts).toBeUndefined();
    expect(res.body.bands.overall).toBe(4.5);
    expect(res.body.listening[0]).toMatchObject({ number: 1, answer: 'fletcher', correct: true, key: 'Fletcher' });
    expect(res.body.listening[2]).toMatchObject({ number: 3, correct: false, key: 'nurse' });
    const rec = res.body.speaking.recordings[0];
    const audio = await as('student1').get(`/attempts/${attemptId}/recordings/${rec.id}`).expect(200);
    expect(audio.headers['content-type']).toBe('audio/wav');
    await as('student2').get(`/attempts/${attemptId}/recordings/${rec.id}`).expect(403);
    const mine = await as('student1').get('/assignments/mine').expect(200);
    expect(mine.body[0].attempt).toMatchObject({ status: 'GRADED', overallBand: 4.5 });
  });

  it('auto-submits a module when its time is over', async () => {
    const { id } = (await as('student2').post(`/assignments/${assignmentId}/start`).expect(200)).body;
    await as('student2').put(`/attempts/${id}/answers`, { module: 'listening', answers: { 1: 'Fletcher' } }).expect(200);
    const past = new Date(Date.now() - 5 * 60_000);
    await db.attempt.update({ where: { id }, data: { moduleDeadline: past } });
    const s = await as('student2').get(`/attempts/${id}/state`).expect(200);
    expect(s.body.attempt.currentModule).toBe('reading');
    // The next module started at the old deadline, not now.
    expect(new Date(s.body.attempt.moduleDeadline).getTime()).toBe(past.getTime() + 60 * 60_000);
    const row = await db.attempt.findUniqueOrThrow({ where: { id } });
    expect(row.listeningRaw).toBe(1);
  });

  it('refuses the same package twice; reads ielts-content 1.0.0 but never imports test data', async () => {
    const dup = await as('teacher').post('/tests/import', { academyId: IDS.academy, package: makeSamplePackage() }).expect(409);
    expect(dup.body).toMatchObject({ code: 'DUPLICATE_PACKAGE', testId });
    const v = await as('teacher').post('/tests/validate', { package: handoffAcademic }).expect(200);
    expect(v.body).toMatchObject({ ok: true, format: 'ielts-content 1.0.0', importable: false });
    expect(v.body.summary.listening.questions).toBe(40);
    const imp = await as('teacher').post('/tests/import', { academyId: IDS.academy, package: handoffAcademic }).expect(422);
    expect(imp.body.code).toBe('FIXTURE_ONLY');
    const broken = JSON.parse(JSON.stringify(handoffAcademic));
    broken.answerKey.pop();
    const bad = await as('teacher').post('/tests/validate', { package: broken }).expect(200);
    expect(bad.body.ok).toBe(false);
    expect(bad.body.errors[0].message).toMatch(/has no answerKey entry/);
  });

  it('General Training with face-to-face Speaking: the online sitting ends after Writing', async () => {
    const t = await as('owner').post('/tests/import', { academyId: IDS.academy, package: makeGeneralSamplePackage() }).expect(201);
    const window = { opensAt: new Date(Date.now() - 60_000), closesAt: new Date(Date.now() + 86_400_000) };
    const a = await as('teacher')
      .post('/assignments', { testId: t.body.id, classId: IDS.class, title: 'GT mock', speakingMode: 'FACE_TO_FACE', ...window })
      .expect(201);
    expect(a.body.speakingMode).toBe('FACE_TO_FACE');
    const { id } = (await as('student1').post(`/assignments/${a.body.id}/start`).expect(200)).body;
    const s0 = await as('student1').get(`/attempts/${id}/state`).expect(200);
    expect(s0.body.assignment.speakingMode).toBe('FACE_TO_FACE');
    expect(JSON.stringify(s0.body.content)).not.toMatch(/answerUnits|explanation|K-O-W-A-L/);
    // "Which TWO activities?" in the other order, plus a map letter and a plan label from the box.
    await as('student1')
      .put(`/attempts/${id}/answers`, { module: 'listening', answers: { 7: 'tennis', 8: 'swimming', 11: 'G', 16: 'A', 2: '4512' } })
      .expect(200);
    await as('student1').post(`/attempts/${id}/finish-module`, { module: 'listening' }).expect(200);
    await as('student1').put(`/attempts/${id}/answers`, { module: 'reading', answers: { 1: 'C', 2: 'B' } }).expect(200);
    await as('student1').post(`/attempts/${id}/finish-module`, { module: 'reading' }).expect(200);
    await as('student1').put(`/attempts/${id}/writing`, { task1: 'Dear neighbour, …', task2: 'Working from home …' }).expect(200);
    const done = await as('student1').post(`/attempts/${id}/finish-module`, { module: 'writing' }).expect(200);
    expect(done.body.attempt).toMatchObject({ currentModule: null, status: 'SUBMITTED' });

    const graded = await as('teacher')
      .put(`/attempts/${id}/grade`, {
        writing: { task1: { ta: 6, cc: 6, lr: 6, gra: 6 }, task2: { ta: 6, cc: 6, lr: 6, gra: 6 } },
        speaking: { fc: 7, lr: 6, gra: 6, p: 7 },
      })
      .expect(200);
    expect(graded.body.raw).toEqual({ listening: 5, reading: 2 });
    expect(graded.body.bands).toMatchObject({ speaking: 6.5, writing: 6 });
    expect(graded.body.attempt.status).toBe('GRADED');
    expect(graded.body.assignment.speakingMode).toBe('FACE_TO_FACE');
    expect(graded.body.listening[0].explanation).toMatch(/K-O-W-A-L-S-K-I/);
    expect(graded.body.notes.writingTask2).toMatch(/outweighs/);
  });

  it('keeps assignments with attempts', async () => {
    await as('teacher').del(`/assignments/${assignmentId}`).expect(409);
  });
  const personalPassword = 'IeltsPass123';
  let personalCookie: string;
  let personalUserId: string;
  let verificationCode: string;
  const personalEmail = 'teacher@demo.az';
  const registration = {
    email: personalEmail, password: personalPassword, confirmPassword: personalPassword,
    firstName: 'Fərdi', lastName: 'Namizəd', phoneNumber: '+994501234567',
    gender: 'PREFER_NOT_TO_SAY', dateOfBirth: '2000-01-01', country: 'AZ', city: 'Bakı',
    language: 'az', acceptTerms: true, acceptPrivacy: true,
  };
  function localRequest(cookie = personalCookie) {
    return {
      get: (path: string) => request(base).get(path).set('Cookie', cookie),
      post: (path: string, body?: object) => request(base).post(path).set('Cookie', cookie).set(H).send(body),
      patch: (path: string, body: object) => request(base).patch(path).set('Cookie', cookie).set(H).send(body),
      put: (path: string, body: object) => request(base).put(path).set('Cookie', cookie).set(H).send(body),
      del: (path: string) => request(base).delete(path).set('Cookie', cookie).set(H),
    };
  }
  function individualCookies(response: request.Response) {
    return (response.headers['set-cookie'] as unknown as string[])
      .filter(value => value.startsWith('access_token=') || value.startsWith('refresh_token='))
      .map(value => value.split(';')[0]).join('; ');
  }

  it('creates and verifies an independent account even when EduPortal has the same email', async () => {
    const { MailService } = require('../src/modules/accounts/mail/mail.service') as typeof import('../src/modules/accounts/mail/mail.service');
    const mail = app.get(MailService);
    jest.spyOn(mail, 'sendEmailVerificationCode').mockImplementation(async (_email: string, code: string) => { verificationCode = code; });
    jest.spyOn(mail, 'sendWelcomeEmail').mockResolvedValue(undefined);
    jest.spyOn(mail, 'sendPasswordChangedNotification').mockResolvedValue(undefined);

    await request(base).post('/auth/register').set(H).send({ ...registration, role: 'ADMIN' }).expect(400);
    await request(base).post('/auth/register').set(H).send({ ...registration, dateOfBirth: '2020-01-01' }).expect(400);
    await request(base).post('/auth/register').set(H).send(registration).expect(201);
    const unverified = await request(base).post('/auth/login').set(H).send({ email: personalEmail, password: personalPassword }).expect(403);
    expect(unverified.body.error).toBe('EMAIL_NOT_VERIFIED');
    const verified = await request(base).post('/auth/verify-email').set(H).send({ email: personalEmail, code: verificationCode }).expect(200);
    personalCookie = individualCookies(verified);
    expect(personalCookie).toContain('access_token=');
    expect(verified.body).not.toHaveProperty('access_token');
    expect(verified.body.user).not.toHaveProperty('password');
    personalUserId = verified.body.user.id;
    expect(personalUserId).not.toBe(IDS.teacher);
    await request(base).post('/auth/verify-email').set(H).send({ email: personalEmail, code: verificationCode }).expect(400);

    const me = await localRequest().get('/auth/me').expect(200);
    expect(me.body.user).toMatchObject({ accountType: 'INDIVIDUAL', isSystemAdmin: false, email: personalEmail });
    expect(me.body.memberships).toEqual({ academies: [], campuses: [], classes: [] });
    expect(me.body.staffAcademyIds).toEqual([]);
    expect(JSON.stringify(me.body)).not.toMatch(/hashedRefreshToken|twoFactorSecret|twoFactorBackupCodes|password/);
    await localRequest().get('/assignments').expect(403);
    await localRequest().get('/tests').expect(403);
    await localRequest().patch('/users/' + IDS.teacher, { firstName: 'Other' }).expect(403);
    await as('teacher').get('/auth/profile').expect(403);
  });

  it('keeps more than one computer and phone session and rotates refresh tokens', async () => {
    for (let i = 0; i < 3; i++) {
      await request(base).post('/auth/login').set(H).set('User-Agent', 'Desktop browser')
        .send({ email: personalEmail, password: personalPassword }).expect(200);
    }
    for (let i = 0; i < 2; i++) {
      await request(base).post('/auth/login').set(H)
        .set('User-Agent', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1')
        .send({ email: personalEmail, password: personalPassword }).expect(200);
    }
    const sessions = await localRequest().get('/auth/sessions').expect(200);
    expect(sessions.body.length).toBe(6);
    expect(sessions.body.filter((session: Any) => session.deviceType === 'MOBILE')).toHaveLength(2);
    expect(sessions.body.filter((session: Any) => session.isCurrent)).toHaveLength(1);
    const other = sessions.body.find((session: Any) => !session.isCurrent);
    await localRequest().del('/auth/sessions/' + other.id).expect(200);
    await localRequest().get('/auth/me').expect(200);
    const refreshed = await localRequest().post('/auth/refresh').expect(200);
    personalCookie = individualCookies(refreshed);
    expect(refreshed.body).not.toHaveProperty('refresh_token');
    await localRequest().get('/auth/me').expect(200);
    const profile = await localRequest().get('/auth/profile').expect(200);
    expect(profile.body.user).not.toHaveProperty('password');
    await localRequest().patch('/users/' + personalUserId, { firstName: 'Yeni' }).expect(200);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1cAAAAASUVORK5CYII=', 'base64');
    const photo = await request(base).post('/users/me/avatar').set('Cookie', personalCookie).set(H)
      .attach('avatar', png, { filename: 'photo.png', contentType: 'image/png' }).expect(200);
    const photoPath: string = photo.body.avatarUrl.replace(/^\/api/, '');
    await localRequest().get(photoPath).expect(200).expect('Content-Type', /image\/png/);
    await as('teacher').get(photoPath).expect(403);
    await localRequest().del('/users/me/avatar').expect(200);
    await localRequest().get(photoPath).expect(403);
  });

  it('uses only explicitly published catalog tests and isolates individual attempts', async () => {
    expect((await localRequest().get('/practice/tests').expect(200)).body).toEqual([]);
    await localRequest().post('/practice/tests/' + testId + '/start').expect(404);
    await localRequest().patch('/practice/tests/' + testId + '/publication', { published: true }).expect(403);
    await as('owner').patch('/practice/tests/' + testId + '/publication', { published: true }).expect(403);
    const admin = new EduClient({ datasourceUrl: process.env.EDUPORTAL_ADMIN_URL });
    try {
      await admin.$executeRaw`UPDATE users SET role = 'ADMIN' WHERE id = ${IDS.outsider}`;
      await as('outsider').patch('/practice/tests/' + testId + '/publication', { published: true }).expect(200);
    } finally {
      await admin.$executeRaw`UPDATE users SET role = 'USER' WHERE id = ${IDS.outsider}`;
      await admin.$disconnect();
    }
    const catalog = await localRequest().get('/practice/tests').expect(200);
    expect(catalog.body).toHaveLength(1);
    expect(catalog.body[0]).not.toHaveProperty('academyId');
    expect(catalog.body[0]).not.toHaveProperty('answerKey');
    const starts = await Promise.all([
      localRequest().post('/practice/tests/' + testId + '/start').expect(200),
      localRequest().post('/practice/tests/' + testId + '/start').expect(200),
    ]);
    const id: string = starts[0].body.id;
    expect(starts[1].body.id).toBe(id);
    const row = await db.attempt.findUniqueOrThrow({ where: { id } });
    expect(row.assignmentId).toBeNull();
    const state = await localRequest().get('/attempts/' + id + '/state').expect(200);
    expect(state.body.assignment.speakingMode).toBe('RECORDED');
    await as('teacher').get('/attempts/' + id + '/state').expect(404);
    await localRequest().get('/attempts/' + attemptId + '/result').expect(404);
    await localRequest().get('/attempts/' + id + '/result').expect(403);
    await localRequest().put('/attempts/' + id + '/grade', { speaking: { fc: 9, lr: 9, gra: 9, p: 9 } }).expect(403);
    for (const module of ['listening', 'reading', 'writing', 'speaking']) {
      await localRequest().post('/attempts/' + id + '/finish-module', { module }).expect(200);
    }
    const result = await localRequest().get('/attempts/' + id + '/result').expect(200);
    expect(result.body.individualPractice).toBe(true);
    expect(result.body.bands.listening).not.toBeNull();
    expect(result.body.bands.writing).toBeNull();
    expect(result.body.bands.overall).toBeNull();
    expect(result.body.candidate.name).toContain('Yeni');
  });

  it('supports authenticator setup, single-use backup codes and account recovery', async () => {
    const setup = await localRequest().post('/auth/2fa/setup').expect(200);
    expect(setup.body.qrCodeUrl).toMatch(/^data:image\/png/);
    const { authenticator } = require('otplib') as typeof import('otplib');
    const enabled = await localRequest().post('/auth/2fa/turn-on-2fa', { code: authenticator.generate(setup.body.secret) }).expect(200);
    const backups: string[] = enabled.body.backupCodes;
    expect(backups).toHaveLength(10);
    const login = await request(base).post('/auth/login').set(H).send({ email: personalEmail, password: personalPassword }).expect(200);
    expect(login.body.requiresTwoFactor).toBe(true);
    const challenge = { twoFactorToken: login.body.twoFactorToken, code: backups[0] };
    const verified = await request(base).post('/auth/verify-two-factor-challenge').set(H).send(challenge).expect(200);
    personalCookie = individualCookies(verified);
    await request(base).post('/auth/verify-two-factor-challenge').set(H).send(challenge).expect(401);
    await localRequest().patch('/auth/2fa/turn-off-2fa', { code: backups[1] }).expect(200);
    expect((await localRequest().get('/auth/2fa/2fa-status').expect(200)).body.enabled).toBe(false);

    const { MailService } = require('../src/modules/accounts/mail/mail.service') as typeof import('../src/modules/accounts/mail/mail.service');
    let deliver: (code: string) => void;
    const delivered = new Promise<string>(resolve => { deliver = resolve; });
    jest.spyOn(app.get(MailService), 'sendPasswordResetCode').mockImplementation(async (_email: string, code: string) => { deliver(code); });
    await request(base).post('/auth/forgot-password').set(H).send({ email: personalEmail }).expect(200);
    const code = await delivered;
    const body = { email: personalEmail, code, password: 'NewIelts123', confirmPassword: 'NewIelts123' };
    await request(base).post('/auth/reset-password').set(H).send(body).expect(200);
    await request(base).post('/auth/reset-password').set(H).send(body).expect(400);
    await localRequest().get('/auth/me').expect(401);
    await request(base).post('/auth/login').set(H).send({ email: personalEmail, password: personalPassword }).expect(401);
    const loginAgain = await request(base).post('/auth/login').set(H).send({ email: personalEmail, password: 'NewIelts123' }).expect(200);
    personalCookie = individualCookies(loginAgain);
    await localRequest().post('/auth/logout-all').expect(200);
    await localRequest().get('/auth/me').expect(401);
  });

  it('preserves Google email verification, profile completion and the last sign-in method', async () => {
    const { AuthService } = require('../src/modules/accounts/auth/application/auth.service') as typeof import('../src/modules/accounts/auth/application/auth.service');
    const localAuth = app.get(AuthService);
    const google = { googleSubject: 'google-local-teacher', email: personalEmail, firstName: 'Google', lastName: 'Teacher', emailVerified: false };
    expect(() => localAuth.handleGoogleCallback(google, {})).toThrow('not verified');
    expect((await db.user.findUniqueOrThrow({ where: { id: personalUserId } })).googleSubject).toBeNull();
    const signedIn = await localAuth.handleGoogleCallback({ ...google, emailVerified: true }, {});
    expect(signedIn.mode).toBe('login');
    if (signedIn.mode !== 'login') throw new Error('Expected Google login');
    personalCookie = 'access_token=' + signedIn.auth.access_token + '; refresh_token=' + signedIn.auth.refresh_token;
    const methods = await localRequest().get('/auth/sign-in-methods').expect(200);
    expect(methods.body).toMatchObject({ emailPasswordEnabled: true, googleEnabled: true });
    await localRequest().patch('/auth/sign-in-methods/disable-email', {}).expect(200);
    await localRequest().patch('/auth/sign-in-methods/disable-google', {}).expect(400);
    await localRequest().post('/auth/create-password', { newPassword: 'FinalPass123', confirmNewPassword: 'FinalPass123' }).expect(200);
    await localRequest().patch('/auth/sign-in-methods/disable-google', {}).expect(200);
    const newGoogle = await localAuth.handleGoogleCallback({ ...google, googleSubject: 'google-new-user', email: 'google@individual.test', emailVerified: true }, {});
    expect(newGoogle.mode).toBe('complete-profile');
    if (newGoogle.mode !== 'complete-profile') throw new Error('Expected profile completion');
    const { email: _email, password: _password, confirmPassword: _confirm, ...profile } = registration;
    await request(base).post('/auth/google/complete-profile').set(H).send({ ...profile, token: newGoogle.token, acceptPrivacy: false }).expect(400);
    const completed = await request(base).post('/auth/google/complete-profile').set(H).send({ ...profile, token: newGoogle.token }).expect(200);
    expect(completed.body.user.email).toBe('google@individual.test');
    expect(completed.body.user).not.toHaveProperty('password');
    await request(base).get('/auth/google/callback?code=fake&state=fake').expect(303).expect('Location', '/login?error=GOOGLE_SIGN_IN_FAILED');
  });

});
