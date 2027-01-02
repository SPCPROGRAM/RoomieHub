import { Suspense, useState } from 'react';
import { ErrorBoundary } from '@/components/feedback/ErrorBoundary';
import { NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router';
import { AlarmClockPlus, Building2, ChevronsUpDown, Home, ListChecks, LogOut, Plus, Receipt, ShoppingBasket, Wrench } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { useApartment } from '@/providers/ApartmentProvider';
import { useAuth } from '@/providers/AuthProvider';
import { Logo, LogoMark } from '../brand/Logo';
import { Celebration } from '../feedback/Celebration';
import { Avatar } from '../ui/Avatar';
import { PageSkeleton } from '../ui/Feedback';
import { Sheet } from '../ui/Sheet';
import { navItemFor, navItems } from './navItems';
import { useModules } from '@/hooks/useModules';
import { LanguageSwitch, ThemeSwitch } from './PreferenceControls';
import { ReminderWatcher } from './ReminderWatcher';
import { AdhocLayer } from '@/features/tasks/AdhocLayer';
import { OnboardingProvider } from '@/features/onboarding/OnboardingProvider';
import { DemoBanner, InstallButton, OfflineBanner } from './StatusBanners';

function ApartmentSwitcher({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const { apartments, apartmentId, selectApartment, snapshot } = useApartment();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const current = snapshot?.apartment ?? apartments.find((a) => a.id === apartmentId);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          compact
            ? 'flex min-h-11 min-w-0 flex-1 items-center gap-1.5 rounded-xl px-2 text-left hover:bg-sunken'
            : 'flex w-full items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2.5 text-left hover:bg-sunken'
        }
        aria-label={`${current?.name ?? ''} · ${t('onboarding.switchApartment')}`}
      >
        {!compact && <Building2 className="h-4 w-4 shrink-0 text-brand-600 dark:text-brand-300" aria-hidden />}
        <span className={cn('min-w-0 truncate', compact ? 'text-md font-semibold tracking-tight' : 'flex-1 text-sm font-medium')}>{current?.name}</span>
        <ChevronsUpDown className="h-4 w-4 shrink-0 text-subtle" aria-hidden />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={t('onboarding.switchApartment')} size="sm">
        <ul className="space-y-2">
          {apartments.map((a) => (
            <li key={a.id}>
              <button
                type="button"
                onClick={() => {
                  selectApartment(a.id);
                  setOpen(false);
                  navigate('/');
                }}
                className={cn('flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left', a.id === apartmentId ? 'border-brand-500 bg-brand-50 dark:bg-brand-500/10' : 'border-line hover:bg-sunken')}
              >
                <Building2 className="h-4 w-4 text-brand-600" aria-hidden />
                <span className="font-medium">{a.name}</span>
              </button>
            </li>
          ))}
          <li>
            <button
              type="button"
              className="w-full rounded-xl border border-dashed border-line px-4 py-3 text-sm font-medium text-muted hover:bg-sunken"
              onClick={() => {
                setOpen(false);
                navigate('/onboarding');
              }}
            >
              {t('onboarding.createTitle')} / {t('onboarding.joinTitle')}
            </button>
          </li>
        </ul>
      </Sheet>
    </>
  );
}

function Sidebar() {
  const { t } = useTranslation();
  const { profile, signOut } = useAuth();
  const [, setParams] = useSearchParams();
  const items = navItems(useModules());
  return (
    <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col overflow-hidden border-r border-line bg-surface/75 px-4 pt-5 lg:flex">
      <div className="shrink-0">
        <Logo className="px-2" />
        <div className="mt-5">
          <ApartmentSwitcher />
        </div>
        <button
          type="button"
          data-tour="mark"
          onClick={() =>
            setParams((p) => {
              p.set('mark', '1');
              return p;
            })
          }
          className="pressable mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-3 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 dark:bg-brand-400 dark:text-brand-950 dark:hover:bg-brand-300"
        >
          <AlarmClockPlus className="h-4 w-4" aria-hidden />
          {t('tasks.mark')}
        </button>
      </div>
      <nav aria-label={t('nav.mainNav')} className="-mx-2 mt-5 min-h-0 flex-1 space-y-1 overflow-y-auto px-2 pb-2">
        {items.map(({ to, labelKey, icon: Icon, section }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            data-section={section}
            data-tour={`nav-${section}`}
            className={({ isActive }) =>
              cn(
                'pressable group flex items-center gap-3 rounded-xl px-2 py-2 text-sm font-medium',
                isActive ? 'bg-(--accent-soft) text-(--accent-ink)' : 'text-muted hover:bg-sunken hover:text-ink',
              )
            }
          >
            {({ isActive }) => (
              <>
                <span
                  className={cn(
                    'grid h-8 w-8 shrink-0 place-items-center rounded-lg transition-colors',
                    isActive ? 'bg-(--accent) text-white shadow-sm dark:text-canvas' : 'text-(--accent-ink) group-hover:bg-(--accent-soft)',
                  )}
                >
                  <Icon className="h-[18px] w-[18px]" aria-hidden />
                </span>
                <span className="min-w-0 truncate">{t(labelKey)}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>
      <div className="shrink-0 space-y-3 border-t border-line pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-4">
        <div className="flex items-center justify-between gap-2">
          <ThemeSwitch />
          <LanguageSwitch />
        </div>
        <InstallButton className="w-full" />
        <div className="flex min-w-0 items-center gap-3 rounded-xl px-2 py-1">
          {profile && <Avatar name={profile.display_name} color={profile.avatar_color} size="sm" />}
          <span className="min-w-0 flex-1 truncate text-sm font-medium" title={profile?.display_name}>
            {profile?.display_name}
          </span>
          <button
            type="button"
            onClick={() => void signOut()}
            className="touch-target grid h-8 w-8 shrink-0 place-items-center rounded-lg text-subtle hover:bg-sunken hover:text-ink"
            title={t('nav.signOut')}
            aria-label={t('nav.signOut')}
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </aside>
  );
}

function MobileTopBar() {
  const { profile } = useAuth();
  return (
    <header className="safe-top sticky top-0 z-30 border-b border-line/80 bg-canvas/90 backdrop-blur-md lg:hidden">
      <div className="flex h-14 items-center gap-2 px-4">
        <LogoMark className="h-8 w-8 shrink-0" />
        <ApartmentSwitcher compact />
        <NavLink to="/settings" className="touch-target shrink-0 rounded-full">
          {profile && <Avatar name={profile.display_name} color={profile.avatar_color} size="sm" />}
          <span className="sr-only">{profile?.display_name ?? 'profile'}</span>
        </NavLink>
      </div>
    </header>
  );
}

function BottomNav() {
  const { t } = useTranslation();
  const { signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [, setParams] = useSearchParams();
  const modules = useModules();
  const [moreOpen, setMoreOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const items = navItems(modules);
  const primary = items.filter((i) => i.primary);
  const secondary = items.filter((i) => !i.primary);
  const leftPrimary = primary.slice(0, 2);
  const rightPrimary = primary.slice(2, 3);
  const moreActive = secondary.some((i) => location.pathname.startsWith(i.to));

  const itemClass = (active: boolean) =>
    cn('flex flex-1 flex-col items-center gap-0.5 pb-1.5 pt-2 text-2xs font-medium transition-colors', active ? 'font-semibold text-(--accent-ink)' : 'text-subtle');
  const pillClass = (active: boolean) =>
    cn('grid h-7 w-12 place-items-center rounded-full transition-all duration-300', active ? 'animate-nudge bg-(--accent-soft)' : 'scale-95');

  const renderPrimaryLink = ({ to, labelKey, icon: Icon, section }: (typeof primary)[number]) => (
    <NavLink key={to} to={to} end={to === '/'} data-section={section} data-tour={`nav-${section}`} className={({ isActive }) => itemClass(isActive)}>
      {({ isActive }) => (
        <>
          <span className={pillClass(isActive)}>
            <Icon className="h-5 w-5" strokeWidth={isActive ? 2.3 : 1.9} aria-hidden />
          </span>
          {t(labelKey)}
        </>
      )}
    </NavLink>
  );

  return (
    <>
      <nav aria-label={t('nav.mainNav')} className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 backdrop-blur-md lg:hidden">
        <div className="mx-auto flex max-w-lg items-end">
          {leftPrimary.map(renderPrimaryLink)}
          <div className="flex flex-1 justify-center pb-1.5 pt-1">
            <button
              type="button"
              onClick={() => setQuickOpen(true)}
              data-tour="mark"
              aria-label={t('nav.quickAdd')}
              aria-haspopup="dialog"
              className="pressable -mt-3 grid h-12 w-12 place-items-center rounded-full bg-brand-600 text-white shadow-lg shadow-brand-900/25 ring-4 ring-surface hover:bg-brand-700 dark:bg-brand-400 dark:text-brand-950"
            >
              <Plus className="h-6 w-6" strokeWidth={2.5} aria-hidden />
            </button>
          </div>
          {rightPrimary.map(renderPrimaryLink)}
          <button type="button" onClick={() => setMoreOpen(true)} data-section={navItemFor(location.pathname).section} data-tour="nav-more" className={itemClass(moreActive)} aria-haspopup="dialog">
            <span className={pillClass(moreActive)}>
              <Home className="h-5 w-5" strokeWidth={moreActive ? 2.3 : 1.9} aria-hidden />
            </span>
            {t('nav.homeHub')}
          </button>
        </div>
      </nav>
      <Sheet open={quickOpen} onClose={() => setQuickOpen(false)} title={t('nav.quickAddTitle')} size="sm">
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => {
              setQuickOpen(false);
              setParams((p) => {
                p.set('mark', '1');
                return p;
              });
            }}
            className="pressable flex w-full items-center gap-3 rounded-2xl border border-line bg-surface p-3.5 text-left hover:bg-sunken"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
              <AlarmClockPlus className="h-5 w-5" aria-hidden />
            </span>
            <span className="text-sm font-semibold">{t('nav.quickMark')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setQuickOpen(false);
              navigate('/chores?new=1');
            }}
            className="pressable flex w-full items-center gap-3 rounded-2xl border border-line bg-surface p-3.5 text-left hover:bg-sunken"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-sage-100 text-sage-700 dark:bg-sage-500/15 dark:text-sage-300">
              <ListChecks className="h-5 w-5" aria-hidden />
            </span>
            <span className="text-sm font-semibold">{t('nav.quickNewChore')}</span>
          </button>
          {modules.finances && (
            <button
              type="button"
              onClick={() => {
                setQuickOpen(false);
                navigate('/finances?new=1');
              }}
              className="pressable flex w-full items-center gap-3 rounded-2xl border border-line bg-surface p-3.5 text-left hover:bg-sunken"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
                <Receipt className="h-5 w-5" aria-hidden />
              </span>
              <span className="text-sm font-semibold">{t('nav.quickNewExpense')}</span>
            </button>
          )}
          {modules.shopping && (
            <button
              type="button"
              onClick={() => {
                setQuickOpen(false);
                navigate('/shopping');
              }}
              className="pressable flex w-full items-center gap-3 rounded-2xl border border-line bg-surface p-3.5 text-left hover:bg-sunken"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-pink-50 text-pink-700 dark:bg-pink-500/15 dark:text-pink-300">
                <ShoppingBasket className="h-5 w-5" aria-hidden />
              </span>
              <span className="text-sm font-semibold">{t('nav.quickShopping')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setQuickOpen(false);
              navigate('/maintenance?new=1');
            }}
            className="pressable flex w-full items-center gap-3 rounded-2xl border border-line bg-surface p-3.5 text-left hover:bg-sunken"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-terra-100 text-terra-700 dark:bg-terra-500/15 dark:text-terra-300">
              <Wrench className="h-5 w-5" aria-hidden />
            </span>
            <span className="text-sm font-semibold">{t('nav.quickReport')}</span>
          </button>
        </div>
      </Sheet>
      <Sheet open={moreOpen} onClose={() => setMoreOpen(false)} title={t('nav.homeHub')} size="sm">
        <div className="grid grid-cols-2 gap-3">
          {secondary.map(({ to, labelKey, icon: Icon, section }) => (
            <NavLink
              key={to}
              to={to}
              data-section={section}
              onClick={() => setMoreOpen(false)}
              className={({ isActive }) =>
                cn('pressable flex flex-col items-start gap-3 rounded-2xl border p-4 text-sm font-medium', isActive ? 'border-(--accent) bg-(--accent-soft) text-(--accent-ink)' : 'border-line hover:bg-sunken')
              }
            >
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-(--accent-soft) text-(--accent-ink)">
                <Icon className="h-5 w-5" aria-hidden />
              </span>
              {t(labelKey)}
            </NavLink>
          ))}
        </div>
        <div className="mt-5 space-y-4 border-t border-line pt-5">
          <ApartmentSwitcher />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <ThemeSwitch />
            <LanguageSwitch />
          </div>
          <InstallButton className="w-full" />
          <button type="button" onClick={() => void signOut()} className="flex w-full items-center justify-center gap-2 rounded-xl border border-line py-2.5 text-sm font-medium text-muted hover:bg-sunken">
            <LogOut className="h-4 w-4" aria-hidden />
            {t('nav.signOut')}
          </button>
        </div>
      </Sheet>
    </>
  );
}

export function AppShell() {
  const location = useLocation();
  const section = navItemFor(location.pathname).section;
  return (
    <OnboardingProvider>
    <div className="flex min-h-dvh">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileTopBar />
        <DemoBanner />
        <OfflineBanner />
        <main data-section={section} className="mx-auto w-full max-w-6xl flex-1 px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-5 sm:px-6 lg:px-10 lg:pb-12 lg:pt-8">
          {/* keyed by path: every screen change replays a short slide-in */}
          <div key={location.pathname} className="animate-page">
            <ErrorBoundary>
              <Suspense fallback={<PageSkeleton />}>
                <Outlet />
              </Suspense>
            </ErrorBoundary>
          </div>
        </main>
      </div>
      <BottomNav />
      <ReminderWatcher />
      <AdhocLayer />
      <Celebration />
    </div>
    </OnboardingProvider>
  );
}
