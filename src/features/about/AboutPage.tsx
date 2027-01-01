import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { Code2, ExternalLink, Heart, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LogoMark } from '@/components/brand/Logo';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { APP_VERSION, CHANGELOG, CREDITS, RELEASE_KIND_PILL, releaseEntries } from '@/config/changelog';
import { formatDate } from '@/domain/dates';
import { cn } from '@/lib/cn';
import { useAuth } from '@/providers/AuthProvider';
import { usePreferences } from '@/providers/PreferencesProvider';
import { ErrorLogCard } from './ErrorLogCard';

export default function AboutPage() {
  const { t } = useTranslation();
  const { intl, language } = usePreferences();
  const { mode } = useAuth();
  const { hash } = useLocation();
  // the home notice "Ver novedades" links to /about#novedades
  useEffect(() => {
    if (hash === '#novedades') document.getElementById('novedades')?.scrollIntoView({ block: 'start' });
  }, [hash]);

  return (
    <>
      <PageHeader title={t('about.title')} />
      <div className="grid gap-5 lg:grid-cols-[360px_1fr]">
        <div className="space-y-5 lg:sticky lg:top-6 lg:self-start">
          <Card className="overflow-hidden">
            <div className="flex flex-col items-center bg-brand-900 px-6 py-8 text-center text-white">
              <LogoMark className="h-16 w-16" />
              <p className="mt-4 text-xl font-semibold tracking-tight">RoomieHub</p>
              <p className="mt-1 text-sm text-brand-100">{t('app.tagline')}</p>
              <div className="mt-4 flex items-center gap-2">
                <span className="tabular rounded-full bg-white/10 px-3 py-1 text-xs font-semibold">{t('about.version', { version: APP_VERSION })}</span>
                {CHANGELOG[0]?.channel === 'beta' && <span className="rounded-full bg-amber-400 px-2.5 py-1 text-xs font-bold uppercase text-amber-950">Beta</span>}
              </div>
            </div>
            <CardBody className="space-y-4">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300">
                  <Code2 className="h-5 w-5" aria-hidden />
                </span>
                <div>
                  <p className="text-xs text-muted">{t('about.madeBy')}</p>
                  <p className="text-md font-semibold">{CREDITS.author}</p>
                </div>
              </div>
              <a href={CREDITS.github} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-xl border border-line px-3 py-2.5 text-sm hover:bg-sunken">
                <ExternalLink className="h-4 w-4 shrink-0 text-brand-600 dark:text-brand-300" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-xs text-muted">{t('about.github')}</span>
                  <span className="block truncate font-medium">{CREDITS.github.replace('https://', '')}</span>
                </span>
              </a>
              <p className="flex items-start gap-2 text-sm text-muted">
                <Heart className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" aria-hidden />
                {t('about.credits', { author: CREDITS.author })}
              </p>
              <p className="rounded-xl bg-amber-50 px-3 py-2.5 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">{t('about.betaNote', { author: CREDITS.author })}</p>
              <p className="text-xs text-subtle">
                {t('settings.mode')}: {mode === 'supabase' ? t('settings.modeSupabase') : t('settings.modeDemo')}
              </p>
            </CardBody>
          </Card>
        </div>

        <Card id="novedades" className="scroll-mt-20">
          <CardHeader title={t('about.whatsNew')} icon={<Sparkles className="h-4.5 w-4.5" />} />
          <CardBody>
            <ol className="relative space-y-8 before:absolute before:bottom-3 before:left-[5px] before:top-3 before:w-px before:bg-line">
              {CHANGELOG.map((release, i) => {
                const entries = releaseEntries(release, language);
                return (
                  <li key={release.version} className="relative pl-6">
                    <span
                      className={cn(
                        'absolute top-1.5 rounded-full',
                        i === 0 ? 'left-0 h-3 w-3 bg-emerald-500 ring-4 ring-emerald-500/20' : 'left-[1px] h-2.5 w-2.5 bg-subtle/50',
                      )}
                      aria-hidden
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="tabular text-base font-bold tracking-tight text-ink">v{release.version}</h2>
                      {release.channel === 'beta' && (
                        <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-2xs font-semibold text-amber-700 ring-1 ring-inset ring-amber-500/25 dark:text-amber-300">
                          Beta
                        </span>
                      )}
                      {i === 0 && (
                        <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-2xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-500/25 dark:text-emerald-300">
                          {t('about.current')}
                        </span>
                      )}
                      <span className="text-xs text-muted">{t('about.released', { date: formatDate(release.date, intl, { dateStyle: 'long' }) })}</span>
                    </div>
                    <ul className="mt-3.5 space-y-2.5">
                      {entries.map((entry, idx) => (
                        <li
                          key={entry.text}
                          className={cn(
                            'flex items-start gap-2.5 text-sm leading-relaxed text-ink/90',
                            idx > 0 && entries[idx - 1]!.kind !== entry.kind && 'pt-2',
                          )}
                        >
                          <span
                            className={cn(
                              'mt-0.5 inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-semibold tracking-tight',
                              entry.kind !== 'fix' && 'min-w-[4.5rem]',
                              RELEASE_KIND_PILL[entry.kind],
                            )}
                          >
                            {t(`about.kind.${entry.kind}`)}
                          </span>
                          <span className="min-w-0 flex-1">{entry.text}</span>
                        </li>
                      ))}
                    </ul>
                  </li>
                );
              })}
            </ol>
          </CardBody>
        </Card>
      </div>
      <div className="mt-5">
        <ErrorLogCard />
      </div>
    </>
  );
}
