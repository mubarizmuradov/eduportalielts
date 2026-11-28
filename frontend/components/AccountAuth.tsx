'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { Button, ErrorBanner, Field, LangSwitch, Logo, Loading } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useAuth, ssoStartUrl } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { accountMessages } from '@/lib/account-messages';

export type AuthMode =
  | 'login'
  | 'signup'
  | 'verify-email'
  | 'forgot-password'
  | 'reset-password'
  | 'verify-two-factor'
  | 'complete-profile';
export interface AccountOptions {
  googleEnabled: boolean;
  countries: { name: string; iso2: string }[];
  cities: string[];
  termsUrl: string;
  privacyUrl: string;
}
export function ProfileFields({
  options,
  values = {},
}: {
  options: AccountOptions | null;
  values?: Record<string, string>;
}) {
  const { locale } = useI18n();
  const text = accountMessages[locale];
  const [country, setCountry] = useState(values.country ?? 'AZ');
  const maxBirth = new Date();
  maxBirth.setFullYear(maxBirth.getFullYear() - 13);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {(['firstName', 'lastName', 'phoneNumber'] as const).map((name) => (
        <Field key={name} label={text[name]}>
          <input
            className="input w-full"
            name={name}
            required
            defaultValue={values[name]}
            maxLength={name === 'phoneNumber' ? 20 : 200}
            autoComplete={name === 'firstName' ? 'given-name' : name === 'lastName' ? 'family-name' : 'tel'}
            placeholder={name === 'phoneNumber' ? '+994…' : undefined}
          />
        </Field>
      ))}
      <Field label={text.gender}>
        <select className="input w-full" name="gender" defaultValue={values.gender ?? 'PREFER_NOT_TO_SAY'}>
          <option value="MALE">{text.male}</option>
          <option value="FEMALE">{text.female}</option>
          <option value="PREFER_NOT_TO_SAY">{text.prefer}</option>
        </select>
      </Field>
      <Field label={text.dateOfBirth} hint={text.minAge}>
        <input
          className="input w-full"
          type="date"
          name="dateOfBirth"
          required
          max={maxBirth.toISOString().slice(0, 10)}
          defaultValue={values.dateOfBirth?.slice(0, 10)}
          autoComplete="bday"
        />
      </Field>
      <Field label={text.country}>
        <select
          className="input w-full"
          name="country"
          value={country}
          onChange={(event) => setCountry(event.target.value)}
        >
          {options?.countries.map((item) => (
            <option key={item.iso2} value={item.iso2}>
              {item.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label={text.city}>
        <input
          className="input w-full"
          name="city"
          defaultValue={values.city}
          list={country === 'AZ' ? 'account-cities' : undefined}
          maxLength={100}
          autoComplete="address-level2"
        />
      </Field>
      <datalist id="account-cities">
        {options?.cities.map((city) => (
          <option key={city} value={city} />
        ))}
      </datalist>
    </div>
  );
}

function PasswordField({ name, label, confirm }: { name: string; label: string; confirm?: string }) {
  return (
    <Field label={label}>
      <input
        className="input w-full"
        type="password"
        name={name}
        required
        minLength={6}
        maxLength={20}
        autoComplete={name === 'password' && !confirm ? 'current-password' : 'new-password'}
      />
    </Field>
  );
}
type SignInResult = { requiresTwoFactor?: boolean; twoFactorToken?: string; user?: unknown };
export function AccountAuthScreen({ mode }: { mode: AuthMode }) {
  const router = useRouter();
  const params = useSearchParams();
  const { me, refresh, loading } = useAuth();
  const { locale, t } = useI18n();
  const text = accountMessages[locale];
  const [options, setOptions] = useState<AccountOptions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [handoff, setHandoff] = useState<{
    token?: string;
    email?: string;
    firstName?: string;
    lastName?: string;
    next?: string;
    challenge?: { twoFactorToken: string; email: string };
  } | null>(null);
  const email = params.get('email') ?? handoff?.email ?? handoff?.challenge?.email ?? '';
  const rawNext = params.get('next') ?? handoff?.next ?? '/dashboard';
  const next = rawNext.startsWith('/') && !rawNext.startsWith('//') && !rawNext.includes('\\') ? rawNext : '/dashboard';
  const title = {
    login: text.login,
    signup: text.signup,
    'verify-email': text.verify,
    'forgot-password': text.forgot,
    'reset-password': text.reset,
    'verify-two-factor': text.twoFactor,
    'complete-profile': text.complete,
  }[mode];

  useEffect(() => {
    api<AccountOptions>('/auth/options')
      .then(setOptions)
      .catch(() => setError(text.error));
  }, [text.error]);
  useEffect(() => {
    if (!loading && me) router.replace(next);
  }, [loading, me, next, router]);
  useEffect(() => {
    if (mode === 'complete-profile' || (mode === 'verify-two-factor' && !sessionStorage.getItem('ielts-two-factor'))) {
      api<typeof handoff>('/auth/handoff', { method: 'POST' })
        .then(setHandoff)
        .catch(() => setError(text.error));
    }
  }, [mode, text.error]);

  async function accept(result: SignInResult) {
    if (result.requiresTwoFactor && result.twoFactorToken) {
      sessionStorage.setItem('ielts-two-factor', result.twoFactorToken);
      router.replace('/verify-two-factor?' + new URLSearchParams({ email, next }));
      return;
    }
    sessionStorage.removeItem('ielts-two-factor');
    if (await refresh()) router.replace(next);
    else throw new Error(text.error);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice('');
    const form = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    try {
      if (mode === 'signup' || mode === 'complete-profile') {
        const body = {
          ...form,
          language: locale,
          acceptTerms: form.acceptTerms === 'on',
          acceptPrivacy: form.acceptPrivacy === 'on',
          ...(mode === 'complete-profile' ? { token: handoff?.token } : {}),
        };
        if (mode === 'signup') {
          await api('/auth/register', { body });
          router.replace('/verify-email?' + new URLSearchParams({ email: form.email, next }));
        } else await accept(await api<SignInResult>('/auth/google/complete-profile', { body }));
      } else if (mode === 'login') {
        await accept(await api<SignInResult>('/auth/login', { body: form }));
      } else if (mode === 'verify-email') {
        await accept(await api<SignInResult>('/auth/verify-email', { body: form }));
      } else if (mode === 'verify-two-factor') {
        const token = sessionStorage.getItem('ielts-two-factor') ?? handoff?.challenge?.twoFactorToken;
        await accept(
          await api<SignInResult>('/auth/verify-two-factor-challenge', {
            body: { code: form.code, twoFactorToken: token },
          }),
        );
      } else if (mode === 'forgot-password') {
        await api('/auth/forgot-password', { body: form });
        router.push('/reset-password?' + new URLSearchParams({ email: form.email }));
      } else {
        await api('/auth/reset-password', { body: form });
        router.replace('/login?passwordReset=1');
      }
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === 'EMAIL_NOT_VERIFIED')
        router.push('/verify-email?' + new URLSearchParams({ email: form.email, next }));
      else setError(caught instanceof Error ? caught.message : text.error);
    } finally {
      setBusy(false);
    }
  }
  if (loading) return <Loading />;
  const profile = mode === 'signup' || mode === 'complete-profile';
  return (
    <main className="mx-auto max-w-xl space-y-6 px-4 py-10">
      <div className="flex items-center justify-between">
        <Link href="/">
          <Logo />
        </Link>
        <LangSwitch />
      </div>
      <section className="card space-y-5 p-6">
        <h1 className="text-2xl font-bold">{title}</h1>
        <ErrorBanner
          message={
            error ??
            (params.has('error')
              ? params.get('error') === 'GOOGLE_SIGN_IN_FAILED'
                ? text.googleFailed
                : params.get('error')
              : null)
          }
        />
        {notice && <p role="status">{notice}</p>}
        {mode === 'login' && (
          <>
            <p className="text-muted text-sm">{text.localHint}</p>
            <a
              className="block rounded-lg bg-[#e8edf6] p-3 text-center font-semibold text-[#14284b]"
              href={ssoStartUrl(next)}
            >
              {t('login.withEduportal')}
            </a>
            <p className="text-muted text-sm">{text.ssoHint}</p>
            {options?.googleEnabled && (
              <a
                className="block rounded-lg border border-[var(--card-border)] p-3 text-center font-semibold"
                href={'/api/auth/google?' + new URLSearchParams({ next })}
              >
                {text.google}
              </a>
            )}
            <p className="text-muted text-center text-sm">{text.or}</p>
          </>
        )}
        <form className="space-y-4" onSubmit={(event) => void submit(event)}>
          {mode !== 'verify-two-factor' && mode !== 'complete-profile' && (
            <Field label={text.email}>
              <input
                className="input w-full"
                type="email"
                name="email"
                required
                autoComplete="email"
                defaultValue={email}
                key={email}
              />
            </Field>
          )}
          {(mode === 'login' || mode === 'signup') && <PasswordField name="password" label={text.password} />}
          {mode === 'signup' && (
            <PasswordField name="confirmPassword" label={text.confirmPassword} confirm="password" />
          )}
          {profile && (
            <>
              <ProfileFields
                options={options}
                values={handoff ? { firstName: handoff.firstName ?? '', lastName: handoff.lastName ?? '' } : undefined}
              />
              <label className="flex gap-2 text-sm">
                <input type="checkbox" name="acceptTerms" required />
                <a href={options?.termsUrl} target="_blank" rel="noreferrer" className="underline">
                  {text.terms}
                </a>
              </label>
              <label className="flex gap-2 text-sm">
                <input type="checkbox" name="acceptPrivacy" required />
                <a href={options?.privacyUrl} target="_blank" rel="noreferrer" className="underline">
                  {text.privacy}
                </a>
              </label>
            </>
          )}
          {(mode === 'verify-email' || mode === 'reset-password' || mode === 'verify-two-factor') && (
            <Field label={text.code} hint={mode === 'verify-two-factor' ? text.twoFactorHint : undefined}>
              <input
                className="input w-full"
                name="code"
                required
                autoComplete="one-time-code"
                minLength={6}
                maxLength={mode === 'verify-two-factor' ? 8 : 6}
              />
            </Field>
          )}
          {mode === 'reset-password' && (
            <>
              <PasswordField name="password" label={text.newPassword} confirm="new" />
              <PasswordField name="confirmPassword" label={text.confirmNewPassword} confirm="password" />
            </>
          )}
          <Button type="submit" className="w-full" loading={busy} disabled={profile && !options}>
            {text.continue}
          </Button>
        </form>
        {mode === 'verify-email' && (
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void api('/auth/resend-verification-email', { body: { email } })
                .then(() => setNotice(text.sent))
                .catch(() => setError(text.error))
                .finally(() => setBusy(false));
            }}
          >
            {text.resend}
          </Button>
        )}
        {mode === 'login' ? (
          <div className="flex flex-wrap justify-between gap-3 text-sm">
            <Link className="underline" href={'/signup?' + new URLSearchParams({ next })}>
              {text.signup}
            </Link>
            <Link className="underline" href="/forgot-password">
              {text.forgot}
            </Link>
          </div>
        ) : (
          <Link className="block text-center text-sm underline" href="/login">
            {text.back}
          </Link>
        )}
      </section>
    </main>
  );
}
