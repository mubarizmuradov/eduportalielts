export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly issues?: { path: string; message: string }[],
  ) {
    super(message);
  }
}

const BASE = '/api';
let refreshRequest: Promise<boolean> | null = null;
const anonymousAuth = new Set([
  '/auth/login',
  '/auth/register',
  '/auth/verify-email',
  '/auth/resend-verification-email',
  '/auth/forgot-password',
  '/auth/verify-reset-code',
  '/auth/reset-password',
  '/auth/verify-two-factor-challenge',
  '/auth/google/complete-profile',
  '/auth/handoff',
  '/auth/refresh',
]);

export async function api<T = unknown>(
  path: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string>; raw?: BodyInit } = {},
): Promise<T> {
  const headers: Record<string, string> = { 'x-eduielts-request': '1', ...init.headers };
  let body: BodyInit | undefined = init.raw;
  if (init.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(init.body);
  }
  const request = () =>
    fetch(`${BASE}${path}`, {
      method: init.method ?? (body ? 'POST' : 'GET'),
      headers,
      body,
      credentials: 'include',
      cache: 'no-store',
    });
  let res = await request();
  const protectedRequest = !anonymousAuth.has(path.split('?')[0]);
  if (res.status === 401 && protectedRequest) {
    refreshRequest ??= fetch(`${BASE}/auth/refresh`, {
      method: 'POST',
      headers: { 'x-eduielts-request': '1' },
      credentials: 'include',
      cache: 'no-store',
    })
      .then((response) => response.ok)
      .catch(() => false)
      .finally(() => {
        refreshRequest = null;
      });
    if (await refreshRequest) res = await request();
  }
  if (!res.ok) {
    let data: {
      code?: string;
      error?: string;
      message?: string | string[];
      issues?: { path: string; message: string }[];
    } = {};
    try {
      data = await res.json();
    } catch {
      /* not json */
    }
    const message = Array.isArray(data.message) ? data.message.join(', ') : (data.message ?? res.statusText);
    throw new ApiError(res.status, data.code ?? data.error ?? `HTTP_${res.status}`, message, data.issues);
  }
  if (res.status === 204) return undefined as T;
  const type = res.headers.get('content-type') ?? '';
  return (type.includes('application/json') ? res.json() : res.text()) as Promise<T>;
}
