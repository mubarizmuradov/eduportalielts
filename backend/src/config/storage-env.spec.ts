import { validateEnv } from './env';

describe('question storage configuration', () => {
  const base = {
    DATABASE_URL: 'postgresql://local/ielts_test', EDUPORTAL_DATABASE_URL: 'postgresql://local/eduportal_test',
    IELTS_JWT_SECRET: 'j'.repeat(48), EDUPORTAL_OIDC_CLIENT_SECRET: 'o'.repeat(48),
    EDUPORTAL_OIDC_ISSUER: 'https://eduportal.test/api/oidc', PUBLIC_URL: 'https://ielts.test',
  };
  const integrated = { ...base, IELTS_STORAGE_SECRET: 's'.repeat(48), EDUPORTAL_STORAGE_API_URL: 'https://eduportal.test/api/integrations/ielts/storage' };
  it('requires explicit integration credentials by default', () => {
    expect(() => validateEnv(base)).toThrow('storage API URL and dedicated secret are required');
    expect(validateEnv(integrated).IELTS_STORAGE_MODE).toBe('eduportal');
  });
  it('allows explicit isolated local development but rejects quota bypass in production', () => {
    expect(validateEnv({ ...base, IELTS_STORAGE_MODE: 'local' }).IELTS_STORAGE_MODE).toBe('local');
    expect(() => validateEnv({ ...base, NODE_ENV: 'production', IELTS_STORAGE_MODE: 'local' })).toThrow('only available in development/test');
  });
  it('requires HTTPS in production and permits loopback HTTP only during development', () => {
    const local = { ...integrated, EDUPORTAL_STORAGE_API_URL: 'http://127.0.0.1:3001/integrations/ielts/storage' };
    expect(validateEnv(local).IELTS_STORAGE_MODE).toBe('eduportal');
    expect(() => validateEnv({ ...local, NODE_ENV: 'production' })).toThrow('must be HTTPS');
  });
  it.each(['https://user:pass@eduportal.test/storage', 'https://eduportal.test/storage?key=secret', 'http://external.test/storage'])(
    'rejects unsafe integration URLs: %s', url => {
      expect(() => validateEnv({ ...integrated, EDUPORTAL_STORAGE_API_URL: url })).toThrow('must be HTTPS');
    },
  );
});
