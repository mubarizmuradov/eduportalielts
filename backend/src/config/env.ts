import { z } from 'zod';
import { createHmac } from 'node:crypto';

const boolFlag = (defaultValue: boolean) =>
  z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => (v === undefined ? defaultValue : v === 'true' || v === '1'));


export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(4002),
  DATABASE_URL: z.string().min(1),
  EDUPORTAL_DATABASE_URL: z.string().min(1),
  IELTS_JWT_SECRET: z.string().min(32, 'IELTS_JWT_SECRET must be at least 32 characters'),
  IELTS_REFRESH_SECRET: z.preprocess(value => value === '' ? undefined : value, z.string().min(32).optional()),
  INDIVIDUAL_ACCESS_TTL: z.string().regex(/^\d+[smhd]$/).default('15m'),
  INDIVIDUAL_REFRESH_TTL: z.string().regex(/^\d+[smhd]$/).default('30d'),
  RESEND_API_KEY: z.string().optional(),
  RESEND_FROM_EMAIL: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  SESSION_TTL_HOURS: z.coerce.number().int().positive().default(12),
  CORS_ORIGIN: z.string().default('http://localhost:3200'),
  UPLOAD_DIR: z.string().default('./uploads'),
  IELTS_STORAGE_MODE: z.enum(['eduportal', 'local']).default('eduportal'),
  EDUPORTAL_STORAGE_API_URL: z.preprocess(v => v === '' ? undefined : v, z.string().url().optional()),
  IELTS_STORAGE_SECRET: z.preprocess(v => v === '' ? undefined : v, z.string().min(32).optional()),
  /** Largest IELTS Test Package accepted by /tests/import (base64 audio included). */
  MAX_PACKAGE_MB: z.coerce.number().positive().max(500).default(120),
  /** Largest Speaking answer recording. */
  MAX_RECORDING_MB: z.coerce.number().positive().max(100).default(15),
  /**
   * Hosts that package assets given as https URLs may be downloaded from
   * (comma separated, e.g. "storage.googleapis.com,cdn.example.com").
   * Empty = URL assets are refused; send them inline as base64.
   */
  ASSET_FETCH_ALLOWED_HOSTS: z
    .string()
    .default('')
    .transform((v) => v.split(',').map((h) => h.trim().toLowerCase()).filter(Boolean)),
  /**
   * Packages in the "ielts-content 1.0.0" format name their media by
   * `storageKey`; files are downloaded from this https base URL + storageKey.
   * Its host must also be in ASSET_FETCH_ALLOWED_HOSTS. Empty = such packages
   * can be checked but not imported.
   */
  ASSET_STORAGE_BASE_URL: z
    .string()
    .default('')
    .refine((v) => v === '' || /^https:\/\/[^/]+/.test(v), 'ASSET_STORAGE_BASE_URL must be an https URL'),
  COOKIE_SECURE: boolFlag(false),
  /** Public URL prefix of this API as seen by browsers (nginx: /api). */
  PUBLIC_API_PREFIX: z.string().default('/api'),
  /** Public origin of this site as browsers see it, e.g. https://ielts.eduportal.az */
  PUBLIC_URL: z.string().url('PUBLIC_URL is required (e.g. https://ielts.eduportal.az)'),

  EDUPORTAL_OIDC_ISSUER: z.url(),
  EDUPORTAL_OIDC_CLIENT_ID: z.string().min(1).default('eduielts'),
  EDUPORTAL_OIDC_CLIENT_SECRET: z.string().min(32),
}).superRefine((env, ctx) => {
  if (env.IELTS_STORAGE_MODE === 'eduportal') {
    if (!env.EDUPORTAL_STORAGE_API_URL || !env.IELTS_STORAGE_SECRET)
      ctx.addIssue({ code: 'custom', path: ['IELTS_STORAGE_MODE'], message: 'EduPortal storage API URL and dedicated secret are required' });
    const api = env.EDUPORTAL_STORAGE_API_URL && URL.parse(env.EDUPORTAL_STORAGE_API_URL);
    if (api && (api.username || api.password || api.search || api.hash ||
      (api.protocol !== 'https:' && !(env.NODE_ENV !== 'production' && api.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(api.hostname)))))
      ctx.addIssue({ code: 'custom', path: ['EDUPORTAL_STORAGE_API_URL'], message: 'must be HTTPS or local development HTTP, without credentials/query' });
  } else if (env.NODE_ENV === 'production') {
    ctx.addIssue({ code: 'custom', path: ['IELTS_STORAGE_MODE'], message: 'Local IELTS question storage is only available in development/test' });
  }
  const issuer = URL.parse(env.EDUPORTAL_OIDC_ISSUER);
  if (!issuer) return;
  const localHttp = env.NODE_ENV !== 'production' && issuer.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(issuer.hostname);
  if ((issuer.protocol !== 'https:' && !localHttp) || issuer.username || issuer.password || issuer.search || issuer.hash) {
    ctx.addIssue({ code: 'custom', path: ['EDUPORTAL_OIDC_ISSUER'], message: 'must be HTTPS or local development HTTP' });
  }
  if (env.NODE_ENV === 'production' && !env.PUBLIC_URL.startsWith('https://')) {
    ctx.addIssue({ code: 'custom', path: ['PUBLIC_URL'], message: 'must be HTTPS in production' });
  }
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment:\n${issues}`);
  }
  return { ...parsed.data, IELTS_REFRESH_SECRET: parsed.data.IELTS_REFRESH_SECRET ?? createHmac('sha256', parsed.data.IELTS_JWT_SECRET).update('ielts-individual-refresh').digest('hex') };
}
