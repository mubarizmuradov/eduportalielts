'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Band, Button, EmptyState, ErrorBanner, Loading } from '@/components/ui';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { accountMessages } from '@/lib/account-messages';

interface CatalogTest {
  id: string;
  title: string;
  testType: string;
}
interface PracticeAttempt {
  id: string;
  status: string;
  startedAt: string;
  listeningBand: number | null;
  readingBand: number | null;
  practiceTest: CatalogTest;
}
export function IndividualDashboard() {
  const { locale, t } = useI18n();
  const text = accountMessages[locale];
  const router = useRouter();
  const [catalog, setCatalog] = useState<CatalogTest[] | null>(null);
  const [attempts, setAttempts] = useState<PracticeAttempt[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    Promise.all([api<CatalogTest[]>('/practice/tests'), api<PracticeAttempt[]>('/practice/attempts')])
      .then(([tests, history]) => {
        setCatalog(tests);
        setAttempts(history);
      })
      .catch(() => setError(text.error));
  }, [text.error]);
  async function start(id: string) {
    setBusy(id);
    setError(null);
    try {
      const attempt = await api<{ id: string }>('/practice/tests/' + id + '/start', { method: 'POST' });
      router.push('/exam/' + attempt.id);
    } catch {
      setError(text.error);
    } finally {
      setBusy(null);
    }
  }
  return (
    <section className="space-y-6">
      <ErrorBanner message={error} />
      <p className="text-muted">{text.practiceNote}</p>
      <div className="space-y-3">
        <h2 className="text-xl font-bold">{text.catalog}</h2>
        {!catalog ? (
          <Loading />
        ) : catalog.length === 0 ? (
          <EmptyState title={text.emptyCatalog} />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {catalog.map((test) => (
              <article key={test.id} className="card space-y-3 p-5">
                <h3 className="font-bold">{test.title}</h3>
                <p>{test.testType === 'ACADEMIC' ? t('common.academic') : t('common.generalTraining')}</p>
                <Button onClick={() => void start(test.id)} loading={busy === test.id} disabled={!!busy}>
                  {text.start}
                </Button>
              </article>
            ))}
          </div>
        )}
      </div>
      <div className="space-y-3">
        <h2 className="text-xl font-bold">{text.history}</h2>
        {attempts.length === 0 ? (
          <EmptyState title={text.noHistory} />
        ) : (
          attempts.map((attempt) => (
            <article key={attempt.id} className="card flex flex-wrap items-center gap-4 p-4">
              <div className="min-w-0 flex-1">
                <h3 className="font-bold">{attempt.practiceTest.title}</h3>
                <p className="text-muted text-sm">{new Date(attempt.startedAt).toLocaleString(locale)}</p>
                <p>
                  L <Band value={attempt.listeningBand} /> R <Band value={attempt.readingBand} />
                </p>
              </div>
              <Link
                className="underline"
                href={attempt.status === 'IN_PROGRESS' ? '/exam/' + attempt.id : '/attempts/' + attempt.id}
              >
                {attempt.status === 'IN_PROGRESS' ? text.resume : text.result}
              </Link>
            </article>
          ))
        )}
      </div>
    </section>
  );
}
