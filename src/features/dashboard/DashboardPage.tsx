import { useMemo, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Activity, AlarmClock, AlarmClockPlus, CalendarDays, CalendarPlus, Check, ChevronRight, ListChecks, Megaphone, Pin, Plus, Receipt, ShoppingBasket, Sparkles, Wallet, Wrench } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Section } from '@/components/layout/navItems';
import { ActivityFeed } from '@/components/shared/ActivityFeed';
import { MemberStack } from '@/components/shared/MemberChips';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { EmptyState, ProgressBar } from '@/components/ui/Feedback';
import { TourOfferCard } from '@/features/onboarding/TourOfferCard';
import { WhatsNewCard } from '@/features/about/WhatsNewCard';
import { ProgressRing } from '@/components/ui/ProgressRing';
import { myTasksToday, nextTask, overdueTasks } from '@/domain/adhoc';
import { homeNotices } from '@/domain/board';
import { occurrencesInRange } from '@/domain/calendar';
import { addDays, formatDate, formatTimeInZone, monthKey, startOfWeek, todayISO } from '@/domain/dates';
import { computeBalances } from '@/domain/money';
import { displayStatus } from '@/domain/rotation';
import { expensesInMonth } from '@/domain/stats';
import type { AdhocTask, ChoreAssignment } from '@/domain/types';
import { useHousehold, type Household } from '@/hooks/useHousehold';
import { CountUp } from '@/hooks/useCountUp';
import { cn } from '@/lib/cn';
import { STATUS_TONE } from '@/features/maintenance/tones';
import { AwayCard } from '@/features/chores/AwayCard';
import { toggleAssignment, turnsForWeek } from '@/features/chores/choreActions';
import { AdhocTaskItem } from '@/features/tasks/AdhocTaskItem';
import { WeekCard } from './WeekCard';
import { completeTask, tasksOf, timezoneOf } from '@/features/tasks/taskActions';

function QuickAction({ to, icon, label, section }: { to: string; icon: ReactNode; label: string; section: Section }) {
  return (
    <Link to={to} data-section={section} className="pressable lift flex flex-col items-start gap-3 rounded-2xl border border-line bg-surface p-4 text-sm font-medium shadow-card hover:border-(--accent)">
      <span className="grid h-10 w-10 place-items-center rounded-xl bg-(--accent-soft) text-(--accent-ink)">{icon}</span>
      {label}
    </Link>
  );
}

/** A headline number in its section's colour; the whole tile is the link to that section. */
function StatTile({ to, section, icon, label, value, children, className }: { to: string; section: Section; icon: ReactNode; label: string; value: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <Link to={to} data-section={section} className={cn('pressable lift group block rounded-card', className)}>
      <Card className="relative h-full overflow-hidden p-4 group-hover:border-(--accent)">
        <span className="absolute inset-x-0 top-0 h-1 bg-(--accent) opacity-80" aria-hidden />
        <div className="flex items-center gap-2 text-xs font-medium text-muted">
          <span className="grid h-6 w-6 place-items-center rounded-lg bg-(--accent-soft) text-(--accent-ink)">{icon}</span>
          <span className="min-w-0 leading-tight">{label}</span>
        </div>
        <p className="tabular mt-2.5 text-2xl font-semibold tracking-tight">{value}</p>
        {children}
      </Card>
    </Link>
  );
}

function ViewAll({ to }: { to: string }) {
  const { t } = useTranslation();
  return (
    <Link to={to} className="touch-target pressable inline-flex items-center gap-0.5 rounded-lg px-2 py-1 text-xs font-semibold text-(--accent-ink) hover:bg-(--accent-soft)">
      {t('common.viewAll')}
      <ChevronRight className="h-3.5 w-3.5" aria-hidden />
    </Link>
  );
}

/** Current notices from the house board (pinned first); nothing when there are none. */
function HouseNotices({ h }: { h: Household }) {
  const { t } = useTranslation();
  const notices = homeNotices(h.snap.notes, todayISO());
  if (notices.length === 0) return null;
  return (
    <section data-section="house" className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white p-4 dark:border-amber-500/25 dark:from-amber-500/10 dark:to-transparent">
      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-(--accent) text-white shadow-[0_8px_20px_-8px_var(--accent-glow)]" aria-hidden>
          <Megaphone className="h-5 w-5" />
        </span>
        <p className="min-w-0 flex-1 text-sm font-semibold text-amber-950 dark:text-amber-100">{t('house.homeTitle')}</p>
        <Link to="/house" className="touch-target inline-flex items-center gap-0.5 text-xs font-semibold text-(--accent-ink) hover:underline">
          {t('house.seeAll')}
          <ChevronRight className="h-3.5 w-3.5" aria-hidden />
        </Link>
      </div>
      <ul className="stagger mt-3 space-y-2">
        {notices.map((n) => (
          <li key={n.id} className="rounded-xl bg-white/80 px-3 py-2.5 ring-1 ring-amber-100 dark:bg-white/5 dark:ring-amber-500/15">
            <p className="flex items-center gap-1.5 text-sm font-medium">
              {n.pinned && <Pin className="h-3.5 w-3.5 shrink-0 text-(--accent-ink)" aria-label={t('house.pinned')} />}
              <span className="min-w-0 break-words">{n.title}</span>
            </p>
            {n.body && <p className="mt-0.5 line-clamp-2 text-xs text-muted">{n.body}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Greeting for the time of day: morning until noon, afternoon until 7 pm, then evening. */
function greetingKey(hour: number): 'morning' | 'afternoon' | 'evening' {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 19) return 'afternoon';
  return 'evening';
}

/** Top of the home screen: your week at a glance and the one thing to do next. */
function Hero({
  h,
  mine,
  myTasks,
  next: nextAdhoc,
  choreTitle,
  dayLabel,
}: {
  h: Household;
  mine: ChoreAssignment[];
  /** My tasks with a time today (count in the ring). */
  myTasks: AdhocTask[];
  next: AdhocTask | null;
  choreTitle: (a: ChoreAssignment) => string;
  dayLabel: (d: string) => string;
}) {
  const { t } = useTranslation();
  const today = todayISO();
  const counted = myTasks.filter((x) => x.status !== 'cancelled' && x.status !== 'not_done');
  const done = mine.filter((a) => a.status === 'done').length + counted.filter((x) => x.status === 'done').length;
  const total = mine.length + counted.length;
  const pending = mine.filter((a) => a.status === 'pending');
  const overdue = pending.filter((a) => displayStatus(a, today) === 'overdue');
  const next = overdue[0] ?? pending[0];
  const name = h.me?.profile.display_name.replace(/\s*\(.*\)$/, '') ?? '';

  const message =
    mine.length === 0
      ? t('dashboard.heroNoChores')
      : overdue.length > 0
        ? t('dashboard.heroOverdue', { count: overdue.length })
        : !next
          ? t('dashboard.heroAllDone')
          : next.due_date === today
            ? t('dashboard.heroToday', { title: choreTitle(next) })
            : t('dashboard.heroUpcoming', { title: choreTitle(next), day: dayLabel(next.due_date).toLowerCase() });

  return (
    <section
      data-section="home"
      data-tour="turns"
      className="relative overflow-hidden rounded-[1.75rem] bg-gradient-to-br from-brand-600 via-brand-700 to-brand-900 p-5 text-white shadow-[0_18px_40px_-18px_rgb(15_98_91/0.7)] sm:p-7 dark:from-brand-800 dark:via-brand-900 dark:to-brand-950"
    >
      {/* soft light blobs, purely decorative */}
      <span className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-white/10 blur-2xl" aria-hidden />
      <span className="pointer-events-none absolute -bottom-24 left-10 h-48 w-48 rounded-full bg-teal-300/20 blur-3xl" aria-hidden />

      <div className="relative flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-white/70 first-letter:uppercase">{formatDate(today, h.intl, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1 className="mt-1 text-2xl font-semibold leading-tight tracking-tight sm:text-3xl">{t(`dashboard.greetings.${greetingKey(new Date().getHours())}`, { name })}</h1>
          <p className={cn('mt-2 text-sm leading-snug sm:text-md', overdue.length > 0 ? 'font-semibold text-amber-200' : 'text-white/85')}>{message}</p>
          <div className="mt-3">
            <MemberStack members={h.orderedMembers} max={6} />
          </div>
        </div>
        {total > 0 && (
          <ProgressRing value={done / total} label={t('dashboard.ringLabel', { done, total })} barClassName={done === total ? 'stroke-emerald-300' : 'stroke-white'}>
            <span>
              <span className="tabular block text-xl font-bold leading-none">
                {done}/{total}
              </span>
              <span className="text-2xs font-medium uppercase tracking-wider text-white/70">{t('dashboard.ringMine')}</span>
            </span>
          </ProgressRing>
        )}
      </div>

      {next && (
        <div className="relative mt-5 flex items-center gap-3 rounded-2xl bg-white/12 p-3 ring-1 ring-white/15 backdrop-blur-sm">
          <button
            type="button"
            onClick={() => void toggleAssignment(h, next, t)}
            aria-label={`${t('chores.complete')}: ${choreTitle(next)}`}
            className="pressable grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white text-brand-700 shadow-lg shadow-black/10 hover:scale-105 disabled:opacity-50"
          >
            <Check className="h-5 w-5" strokeWidth={3} />
          </button>
          <div className="min-w-0 flex-1">
            <p className="text-2xs font-semibold uppercase tracking-wider text-white/65">{t('dashboard.nextUp')}</p>
            <p className="truncate font-semibold">{choreTitle(next)}</p>
          </div>
          <span className={cn('shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold', displayStatus(next, today) === 'overdue' ? 'bg-rose-500 text-white' : next.due_date === today ? 'bg-amber-300 text-amber-950' : 'bg-white/15 text-white')}>
            {displayStatus(next, today) === 'overdue' ? t('chores.status.overdue') : dayLabel(next.due_date)}
          </span>
        </div>
      )}

      {nextAdhoc && (
        <div className="relative mt-2.5 flex items-center gap-3 rounded-2xl bg-white/12 p-3 ring-1 ring-white/15 backdrop-blur-sm">
          <button
            type="button"
            onClick={() => void completeTask(h, nextAdhoc, t)}
            aria-label={`${t('tasks.actions.done')}: ${nextAdhoc.title}`}
            className="pressable grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/90 text-brand-700 shadow-lg shadow-black/10 hover:scale-105 disabled:opacity-50"
          >
            <AlarmClock className="h-5 w-5" strokeWidth={2.4} />
          </button>
          <div className="min-w-0 flex-1">
            <p className="text-2xs font-semibold uppercase tracking-wider text-white/65">{t('tasks.next')}</p>
            <p className="truncate font-semibold">{nextAdhoc.title}</p>
          </div>
          <span className="tabular shrink-0 rounded-full bg-white/15 px-2.5 py-1 text-xs font-semibold text-white">{formatTimeInZone(nextAdhoc.scheduled_at, h.intl, timezoneOf(h))}</span>
        </div>
      )}
    </section>
  );
}

/** "Mis tareas de hoy": tasks with an exact time (mine and available), plus unconfirmed ones from earlier days. */
function MyTasksToday({ h, today, late }: { h: Household; today: AdhocTask[]; late: AdhocTask[] }) {
  const { t } = useTranslation();
  const [, setParams] = useSearchParams();
  const mark = () =>
    setParams((p) => {
      p.set('mark', '1');
      return p;
    });
  return (
    <Card data-section="chores">
      <CardHeader
        title={t('tasks.myToday')}
        icon={<AlarmClock className="h-4.5 w-4.5" />}
        action={
          <button type="button" onClick={mark} disabled={!h.canWrite} className="touch-target inline-flex items-center gap-1 text-sm font-medium text-(--accent-ink) hover:underline disabled:opacity-50">
            <AlarmClockPlus className="h-4 w-4" aria-hidden />
            {t('tasks.mark')}
          </button>
        }
      />
      <CardBody>
        {today.length === 0 && late.length === 0 ? (
          <p className="text-sm text-subtle">{t('tasks.myTodayEmpty')}</p>
        ) : (
          <>
            {late.length > 0 && (
              <>
                <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400">{t('tasks.overdue')}</p>
                <ul className="mb-3 space-y-0.5">
                  {late.map((x) => (
                    <AdhocTaskItem key={x.id} h={h} task={x} showDay />
                  ))}
                </ul>
              </>
            )}
            <ul className="space-y-0.5">
              {today.map((x) => (
                <AdhocTaskItem key={x.id} h={h} task={x} />
              ))}
            </ul>
          </>
        )}
      </CardBody>
    </Card>
  );
}

export default function DashboardPage() {
  const { t } = useTranslation();
  const h = useHousehold();
  const today = todayISO();
  const week = startOfWeek(today);
  const choreById = useMemo(() => new Map(h.snap.chores.map((c) => [c.id, c])), [h.snap.chores]);

  // this week's turns plus one-off tasks still pending from earlier weeks
  const weekAssignments = turnsForWeek(h.snap.assignments, week, choreById, today).filter((a) => a.status !== 'skipped');
  const mine = weekAssignments.filter((a) => a.assignee_id === h.userId).sort((a, b) => a.due_date.localeCompare(b.due_date));
  const myDone = mine.filter((a) => a.status === 'done').length;
  const houseDone = weekAssignments.filter((a) => a.status === 'done').length;

  const monthExpenses = expensesInMonth(h.snap.expenses, monthKey(today));
  const monthTotal = monthExpenses.reduce((s, e) => s + e.amount, 0);
  const monthIds = new Set(monthExpenses.map((e) => e.id));
  const myMonthShare = h.snap.shares.filter((s) => s.user_id === h.userId && monthIds.has(s.expense_id)).reduce((s, x) => s + x.amount, 0);
  const balances = computeBalances(h.snap.members.map((m) => m.user_id), h.snap.expenses, h.snap.shares, h.snap.settlements);
  const myBalance = balances.get(h.userId) ?? 0;

  const upcoming = h.snap.events
    .flatMap((e) => occurrencesInRange(e, today, addDays(today, 14)).map((date) => ({ e, date })))
    .sort((a, b) => a.date.localeCompare(b.date) || a.e.starts_at.localeCompare(b.e.starts_at))
    .slice(0, 5);
  const pendingShopping = h.snap.shopping.filter((i) => i.status === 'pending');
  const myOverdue = mine.filter((a) => displayStatus(a, today) === 'overdue').length;
  const openIssues = h.snap.reports.filter((r) => r.status === 'open' || r.status === 'in_progress');

  const dayLabel = (d: string) => (d === today ? t('common.today') : d === addDays(today, 1) ? t('common.tomorrow') : formatDate(d, h.intl, { weekday: 'short', day: 'numeric', month: 'short' }));
  const choreTitle = (a: ChoreAssignment) => choreById.get(a.chore_id)?.title ?? '—';

  const tz = timezoneOf(h);
  const now = new Date();
  const tasksToday = myTasksToday(tasksOf(h), h.userId, now, tz);
  const tasksLate = overdueTasks(tasksOf(h), h.userId, now, tz);
  const upNext = nextTask(tasksOf(h), h.userId, now);

  return (
    <div className="space-y-6">
      <Hero h={h} mine={mine} myTasks={tasksToday.filter((x) => x.assignee_id === h.userId)} next={upNext} choreTitle={choreTitle} dayLabel={dayLabel} />
      <TourOfferCard />
      <WhatsNewCard />
      <AwayCard h={h} compact />
      <HouseNotices h={h} />

      {/* headline numbers, each in its section's colour */}
      <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile to="/chores" section="chores" className="col-span-2 lg:col-span-1" icon={<ListChecks className="h-3.5 w-3.5" />} label={t('dashboard.householdChores')} value={<><CountUp value={houseDone} /><span className="text-base font-normal text-subtle">/{weekAssignments.length}</span></>}>
          <ProgressBar className="mt-3" tone="accent" label={t('dashboard.householdChores')} completion value={weekAssignments.length ? houseDone / weekAssignments.length : 0} />
        </StatTile>
        {!h.modules.finances && (
          <>
            <StatTile to="/chores" section="chores" icon={<ListChecks className="h-3.5 w-3.5" />} label={t('dashboard.myPending')} value={<CountUp value={mine.filter((a) => a.status === 'pending').length} />}>
              <p className={cn('mt-1 text-xs', myOverdue > 0 ? 'font-semibold text-rose-600 dark:text-rose-400' : 'text-subtle')}>{t('dashboard.overdueCount', { count: myOverdue })}</p>
            </StatTile>
            <StatTile to="/calendar" section="calendar" icon={<CalendarDays className="h-3.5 w-3.5" />} label={t('dashboard.upcoming')} value={<CountUp value={upcoming.length} />}>
              <p className="mt-1 text-xs text-subtle">{t('dashboard.next14days')}</p>
            </StatTile>
          </>
        )}
        {h.modules.finances && (
          <StatTile to="/finances" section="finances" icon={<Receipt className="h-3.5 w-3.5" />} label={t('dashboard.monthSpending')} value={<span className="block truncate text-xl sm:text-2xl">{h.money(monthTotal)}</span>}>
            <p className="tabular mt-1 truncate text-xs text-subtle">{t('dashboard.myShare', { amount: h.money(myMonthShare) })}</p>
          </StatTile>
        )}
        {h.modules.finances && (
          <StatTile
            to="/finances"
            section="finances"
            icon={<Wallet className="h-3.5 w-3.5" />}
            label={t('dashboard.myBalance')}
            value={<span className={cn('block truncate text-xl sm:text-2xl', myBalance > 0 && 'text-emerald-600 dark:text-emerald-400', myBalance < 0 && 'text-rose-600 dark:text-rose-400')}>{h.money(Math.abs(myBalance))}</span>}
          >
            <p className="mt-1 text-xs text-subtle">{myBalance > 0 ? t('dashboard.owedToYou') : myBalance < 0 ? t('dashboard.youOwe') : t('dashboard.settled')}</p>
          </StatTile>
        )}
        <StatTile to="/maintenance" section="maintenance" className="col-span-2 lg:col-span-1" icon={<Wrench className="h-3.5 w-3.5" />} label={t('dashboard.openIssues')} value={<CountUp value={openIssues.length} />}>
          {h.modules.shopping ? (
            <p className="mt-1 text-xs text-subtle">
              <ShoppingBasket className="mr-1 inline h-3.5 w-3.5" aria-hidden />
              {t('dashboard.pendingCount', { count: pendingShopping.length })} · {t('nav.shopping')}
            </p>
          ) : (
            <p className="mt-1 text-xs text-subtle">
              {openIssues.filter((r) => r.status === 'in_progress').length} {t('maintenance.statuses.in_progress').toLowerCase()}
            </p>
          )}
        </StatTile>
      </div>

      <MyTasksToday h={h} today={tasksToday} late={tasksLate} />
      <WeekCard h={h} />

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2" data-section="chores">
          <CardHeader title={t('dashboard.myChores')} subtitle={t('dashboard.choresProgress', { done: myDone, total: mine.length })} icon={<ListChecks className="h-4.5 w-4.5" />} action={<ViewAll to="/chores" />} />
          <CardBody>
            {mine.length === 0 || myDone === mine.length ? (
              <EmptyState compact icon={<Sparkles className="h-6 w-6" />} title={t('dashboard.allChoresDone')} />
            ) : (
              <ul className="stagger space-y-2">
                {mine.map((a) => {
                  const status = displayStatus(a, today);
                  const done = a.status === 'done';
                  const isToday = !done && a.due_date === today;
                  return (
                    <li
                      key={a.id}
                      className={cn(
                        'flex items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors duration-300',
                        status === 'overdue' ? 'border-rose-200 bg-rose-50/60 dark:border-rose-500/30 dark:bg-rose-500/5' : isToday ? 'border-amber-200 bg-amber-50/60 dark:border-amber-500/30 dark:bg-amber-500/5' : 'border-line',
                        done && 'bg-emerald-50/50 dark:bg-emerald-500/5',
                      )}
                    >
                      <button
                        type="button"
                        aria-label={done ? t('chores.undoComplete') : t('chores.complete')}
                        aria-pressed={done}
                        onClick={() => void toggleAssignment(h, a, t)}
                        className={cn(
                          'touch-target grid h-8 w-8 shrink-0 place-items-center rounded-full border-2 transition-all duration-200 active:scale-90',
                          done ? 'animate-check border-emerald-500 bg-emerald-500 text-white' : 'border-line text-transparent hover:border-emerald-400 hover:text-emerald-400',
                        )}
                      >
                        <Check className="h-4 w-4" strokeWidth={3} />
                      </button>
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">
                        <span className={cn('strike', done && 'text-muted')} data-done={done}>
                          {choreTitle(a)}
                        </span>
                      </span>
                      {status === 'overdue' ? <Badge tone="danger">{t('chores.status.overdue')}</Badge> : isToday ? <Badge tone="warning">{t('common.today')}</Badge> : <span className="text-xs text-muted">{dayLabel(a.due_date)}</span>}
                    </li>
                  );
                })}
              </ul>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t('dashboard.quickActions')} />
          <CardBody className="grid grid-cols-2 gap-3">
            {h.modules.finances ? (
              <QuickAction to="/finances?new=1" section="finances" icon={<Receipt className="h-5 w-5" />} label={t('dashboard.addExpense')} />
            ) : (
              <QuickAction to="/chores?new=1" section="chores" icon={<ListChecks className="h-5 w-5" />} label={t('chores.newChore')} />
            )}
            {h.modules.shopping ? (
              <QuickAction to="/shopping" section="shopping" icon={<Plus className="h-5 w-5" />} label={t('dashboard.addItem')} />
            ) : (
              <QuickAction to="/stats" section="stats" icon={<Activity className="h-5 w-5" />} label={t('nav.stats')} />
            )}
            <QuickAction to="/calendar" section="calendar" icon={<CalendarPlus className="h-5 w-5" />} label={t('dashboard.addEvent')} />
            <QuickAction to="/maintenance" section="maintenance" icon={<Wrench className="h-5 w-5" />} label={t('dashboard.reportIssue')} />
          </CardBody>
        </Card>

        <Card data-section="calendar">
          <CardHeader title={t('dashboard.upcoming')} icon={<CalendarDays className="h-4.5 w-4.5" />} action={<ViewAll to="/calendar" />} />
          <CardBody>
            {upcoming.length === 0 ? (
              <p className="text-sm text-muted">{t('dashboard.noUpcoming')}</p>
            ) : (
              <ul className="stagger space-y-3">
                {upcoming.map(({ e, date }) => (
                  <li key={`${e.id}@${date}`} className="flex items-center gap-3">
                    <span className={cn('grid w-11 shrink-0 place-items-center rounded-xl py-1', date === today ? 'bg-(--accent) text-white dark:text-canvas' : 'bg-(--accent-soft) text-(--accent-ink)')}>
                      <span className="text-2xs font-semibold uppercase">{formatDate(date, h.intl, { month: 'short' })}</span>
                      <span className="tabular text-base font-semibold leading-none">{Number(date.slice(8))}</span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{e.title}</span>
                      <span className="text-xs text-muted">
                        {dayLabel(date)} · {t(`calendar.kinds.${e.kind}`)}
                        {h.modules.finances && e.amount ? ` · ${h.money(e.amount)}` : ''}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>

        {h.modules.shopping && (
          <Card data-section="shopping">
            <CardHeader title={t('dashboard.shoppingPending')} icon={<ShoppingBasket className="h-4.5 w-4.5" />} action={<ViewAll to="/shopping" />} />
            <CardBody>
              {pendingShopping.length === 0 ? (
                <p className="text-sm text-muted">{t('shopping.empty')}</p>
              ) : (
                <ul className="space-y-2">
                  {pendingShopping.slice(0, 6).map((i) => {
                    const m = i.assigned_to ? h.memberById.get(i.assigned_to) : undefined;
                    return (
                      <li key={i.id} className="flex items-center gap-2 text-sm">
                        <span className="h-1.5 w-1.5 rounded-full bg-(--accent)" aria-hidden />
                        <span className="min-w-0 flex-1 truncate">{i.name}</span>
                        {m && <Avatar name={m.profile.display_name} color={m.profile.avatar_color} size="xs" />}
                      </li>
                    );
                  })}
                  {pendingShopping.length > 6 && <li className="text-xs text-subtle">+{pendingShopping.length - 6}</li>}
                </ul>
              )}
            </CardBody>
          </Card>
        )}

        <Card data-section="maintenance">
          <CardHeader title={t('dashboard.openIssues')} icon={<Wrench className="h-4.5 w-4.5" />} action={<ViewAll to="/maintenance" />} />
          <CardBody>
            {openIssues.length === 0 ? (
              <p className="text-sm text-muted">{t('maintenance.empty')}</p>
            ) : (
              <ul className="space-y-2.5">
                {openIssues.slice(0, 4).map((r) => (
                  <li key={r.id} className="flex items-center gap-2 text-sm">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-(--accent)" aria-hidden />
                    <span className="min-w-0 flex-1 truncate">{r.title}</span>
                    <Badge tone={STATUS_TONE[r.status]}>{t(`maintenance.statuses.${r.status}`)}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>

        {/* a short feed keeps the home screen light; the full history lives in Statistics */}
        <Card className="lg:col-span-3" data-section="stats">
          <CardHeader title={t('dashboard.recentActivity')} icon={<Activity className="h-4.5 w-4.5" />} action={<ViewAll to="/stats" />} />
          <CardBody>
            <ActivityFeed h={h} items={h.snap.activity} limit={5} />
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
