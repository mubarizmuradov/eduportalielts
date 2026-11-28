'use client';
/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button, ErrorBanner, Field, Loading, Page } from '@/components/ui';
import { ProfileFields, type AccountOptions } from '@/components/AccountAuth';
import { api } from '@/lib/api';
import { useRequireAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { accountMessages } from '@/lib/account-messages';

type Methods = {
  emailPasswordEnabled: boolean;
  googleEnabled: boolean;
  canDisableEmailPassword: boolean;
  canDisableGoogle: boolean;
};
type Session = { id: string; deviceType: string; lastAccessedAt: string; isCurrent: boolean };
export default function Settings() {
  const { me, refresh, logout } = useRequireAuth();
  const { locale } = useI18n();
  const text = accountMessages[locale];
  const router = useRouter();
  const individual = me?.user.accountType === 'INDIVIDUAL';
  const [profile, setProfile] = useState<Record<string, string> | null>(null);
  const [options, setOptions] = useState<AccountOptions | null>(null);
  const [methods, setMethods] = useState<Methods | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [enabled, setEnabled] = useState(false);
  const [setup, setSetup] = useState<{ secret: string; qrCodeUrl: string; otpauthUrl: string } | null>(null);
  const [backups, setBackups] = useState<string[]>([]);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!individual) return;
    Promise.all([
      api<{ user: Record<string, string> }>('/auth/profile'),
      api<AccountOptions>('/auth/options'),
      api<Methods>('/auth/sign-in-methods'),
      api<Session[]>('/auth/sessions'),
      api<{ enabled: boolean }>('/auth/2fa/2fa-status'),
    ])
      .then(([p, o, m, s, e]) => {
        setProfile(p.user);
        setOptions(o);
        setMethods(m);
        setSessions(s);
        setEnabled(e.enabled);
      })
      .catch(() => setError(text.error));
  }, [individual, text.error]);
  async function action(run: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setNotice('');
    try {
      await run();
      setNotice(text.saved);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text.error);
    } finally {
      setBusy(false);
    }
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = { ...Object.fromEntries(new FormData(event.currentTarget)), language: locale };
    await action(async () => {
      await api('/users/' + me!.user.id, { method: 'PATCH', body });
      await refresh();
    });
  }
  async function password(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    await action(async () => {
      if (methods?.emailPasswordEnabled) {
        await api('/auth/change-password', { method: 'PATCH', body });
        await logout();
        router.replace('/login');
      } else {
        const result = await api<{ signInMethods: Methods }>('/auth/create-password', { body });
        setMethods(result.signInMethods);
      }
    });
  }
  if (!me) return <Loading />;
  if (!individual)
    return (
      <Page>
        <h1 className="text-2xl font-bold">{text.account}</h1>
        <a className="underline" href="https://eduportal.az/az/settings">
          {text.ssoHint}
        </a>
      </Page>
    );
  return (
    <Page>
      <div className="flex justify-between gap-3">
        <h1 className="text-2xl font-bold">{text.account}</h1>
        <Link className="underline" href="/dashboard">
          {text.individual}
        </Link>
      </div>
      <ErrorBanner message={error} />
      {notice && <p role="status">{notice}</p>}
      {!profile ? (
        <Loading />
      ) : (
        <section className="card space-y-4 p-5">
          <h2 className="text-xl font-bold">{text.profile}</h2>
          <p>{me.user.email}</p>
          {me.user.avatarUrl && (
            <img src={me.user.avatarUrl} alt={text.avatar} width={80} height={80} className="rounded-full" />
          )}
          <Field label={text.avatar}>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                void action(async () => {
                  const form = new FormData();
                  form.set('avatar', file);
                  await api('/users/me/avatar', { method: 'POST', raw: form });
                  await refresh();
                });
              }}
            />
          </Field>
          {me.user.avatarUrl && (
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void action(async () => {
                  await api('/users/me/avatar', { method: 'DELETE' });
                  await refresh();
                })
              }
            >
              {text.removeAvatar}
            </Button>
          )}
          <form className="space-y-4" onSubmit={(event) => void save(event)}>
            <ProfileFields options={options} values={profile} />
            <Button loading={busy}>{text.save}</Button>
          </form>
        </section>
      )}
      {methods && (
        <section className="card space-y-4 p-5">
          <h2 className="text-xl font-bold">{text.security}</h2>
          <form className="max-w-md space-y-4" onSubmit={(event) => void password(event)}>
            {methods.emailPasswordEnabled && (
              <Field label={text.currentPassword}>
                <input
                  className="input w-full"
                  type="password"
                  name="currentPassword"
                  required
                  autoComplete="current-password"
                />
              </Field>
            )}
            <Field label={text.newPassword}>
              <input
                className="input w-full"
                type="password"
                name="newPassword"
                minLength={6}
                maxLength={20}
                required
                autoComplete="new-password"
              />
            </Field>
            <Field label={text.confirmNewPassword}>
              <input
                className="input w-full"
                type="password"
                name="confirmNewPassword"
                required
                autoComplete="new-password"
              />
            </Field>
            <Button loading={busy}>{methods.emailPasswordEnabled ? text.changePassword : text.createPassword}</Button>
          </form>
          <h3 className="font-bold">{text.methods}</h3>
          <p>
            {text.email} — {methods.emailPasswordEnabled ? text.enabled : text.disabled} · Google —{' '}
            {methods.googleEnabled ? text.enabled : text.disabled}
          </p>
          <div className="flex flex-wrap gap-3">
            {methods.canDisableEmailPassword && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  void action(async () =>
                    setMethods(await api<Methods>('/auth/sign-in-methods/disable-email', { method: 'PATCH' })),
                  )
                }
              >
                {text.disableEmail}
              </Button>
            )}
            {methods.canDisableGoogle && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  void action(async () =>
                    setMethods(await api<Methods>('/auth/sign-in-methods/disable-google', { method: 'PATCH' })),
                  )
                }
              >
                {text.disableGoogle}
              </Button>
            )}
            {!methods.googleEnabled && options?.googleEnabled && (
              <a className="underline" href="/api/auth/google?next=/settings">
                {text.google}
              </a>
            )}
          </div>
        </section>
      )}
      <section className="card space-y-4 p-5">
        <h2 className="text-xl font-bold">
          {text.twoFactor} — {enabled ? text.enabled : text.disabled}
        </h2>
        {!enabled && !setup && (
          <Button
            disabled={busy}
            onClick={() => void action(async () => setSetup(await api('/auth/2fa/setup', { method: 'POST' })))}
          >
            {text.enable2fa}
          </Button>
        )}
        {setup && (
          <div className="space-y-3">
            <img src={setup.qrCodeUrl} alt={text.twoFactor} width={200} height={200} />
            <code className="block break-all">{setup.secret}</code>
          </div>
        )}
        {(enabled || setup) && (
          <div className="max-w-md space-y-3">
            <Field label={text.code}>
              <input
                className="input w-full"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                autoComplete="one-time-code"
                minLength={6}
                maxLength={8}
              />
            </Field>
            <div className="flex flex-wrap gap-3">
              {!enabled ? (
                <Button
                  disabled={busy || code.length !== 6}
                  onClick={() =>
                    void action(async () => {
                      const result = await api<{ backupCodes: string[] }>('/auth/2fa/turn-on-2fa', { body: { code } });
                      setBackups(result.backupCodes);
                      setEnabled(true);
                      setSetup(null);
                      setCode('');
                    })
                  }
                >
                  {text.confirm2fa}
                </Button>
              ) : (
                <>
                  <Button
                    variant="danger"
                    disabled={busy || code.length < 6}
                    onClick={() =>
                      void action(async () => {
                        await api('/auth/2fa/turn-off-2fa', { method: 'PATCH', body: { code } });
                        setEnabled(false);
                        setBackups([]);
                        setCode('');
                      })
                    }
                  >
                    {text.disable2fa}
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={busy || code.length < 6}
                    onClick={() =>
                      void action(async () => {
                        const result = await api<{ backupCodes: string[] }>('/auth/2fa/regenerate-backup-codes', {
                          body: { code },
                        });
                        setBackups(result.backupCodes);
                        setCode('');
                      })
                    }
                  >
                    {text.regenerate}
                  </Button>
                </>
              )}
            </div>
          </div>
        )}
        {backups.length > 0 && (
          <div role="status" className="space-y-2">
            <h3 className="font-bold">{text.backupCodes}</h3>
            <p>{text.backupHint}</p>
            <pre className="select-all rounded bg-black/5 p-3 dark:bg-white/10">{backups.join('\n')}</pre>
          </div>
        )}
      </section>
      <section className="card space-y-4 p-5">
        <h2 className="text-xl font-bold">{text.sessions}</h2>
        {sessions.map((session) => (
          <div
            key={session.id}
            className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--card-border)] py-2"
          >
            <p>
              {session.deviceType} · {new Date(session.lastAccessedAt).toLocaleString(locale)}{' '}
              {session.isCurrent && '(' + text.current + ')'}
            </p>
            {!session.isCurrent && (
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  void action(async () => {
                    await api('/auth/sessions/' + session.id, { method: 'DELETE' });
                    setSessions((items) => items.filter((item) => item.id !== session.id));
                  })
                }
              >
                {text.endSession}
              </Button>
            )}
          </div>
        ))}
        <Button
          variant="danger"
          disabled={busy}
          onClick={() =>
            void action(async () => {
              await api('/auth/logout-all', { method: 'POST' });
              await logout();
              router.replace('/login');
            })
          }
        >
          {text.endAll}
        </Button>
      </section>
    </Page>
  );
}
