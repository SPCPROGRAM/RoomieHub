import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { AlertTriangle, CalendarCheck, Check, ChevronLeft, ChevronRight, HandHelping, ListChecks, Pause, Pencil, Plane, Play, Plus, Search, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/components/layout/PageHeader';
import { CategoryTag } from '@/components/shared/CategoryTag';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { Alert, EmptyState, ProgressBar } from '@/components/ui/Feedback';
import { Input } from '@/components/ui/Field';
import { Segmented } from '@/components/ui/Segmented';
import { isAway, isAwayInWeek } from '@/domain/absences';
import { addDays, formatDate, startOfWeek, todayISO } from '@/domain/dates';
import { matchesQuery } from '@/domain/history';
import { commentCounts } from '@/domain/social';
import { assigneeFor, choreMemberOrder, cycleIndex, detectRepetitions, occurrenceWeekdays, workloadByMember } from '@/domain/rotation';
import { archiveChore, turnsForWeek, visibleOneOff } from './choreActions';
import type { Chore, ChoreAssignment } from '@/domain/types';
import { useHousehold } from '@/hooks/useHousehold';
import { AssignmentRow } from './AssignmentRow';
import { AwayCard } from './AwayCard';
import { ChoreFormSheet } from './ChoreFormSheet';
import { HistoryPanel } from './HistoryPanel';
import { RotationPanel } from './RotationPanel';
import { SwapRequestsBanner } from './SwapRequestsBanner';
import { SwapSheet } from './SwapSheet';
import { TurnDetailSheet } from './TurnDetailSheet';

type Tab = 'week' | 'catalog' | 'rotation' | 'history';

/** The catalog search shows up once the list is long enough to need it. */
const CATALOG_SEARCH_FROM = 5;

export default function ChoresPage() {
  const { t } = useTranslation();
  const h = useHousehold();
  const confirm = useConfirm();
  const [tab, setTab] = useState<Tab>('week');
  const [scope, setScope] = useState<'mine' | 'all'>('all');
  const [modeFilter, setModeFilter] = useState<'all' | 'fixed' | 'rotating'>('all');
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const today = todayISO(new Date(), h.tz);
  const [week, setWeek] = useState(() => startOfWeek(today));
  const [editing, setEditing] = useState<Chore | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formKind, setFormKind] = useState<'recurring' | 'once'>('recurring');
  const [swapSource, setSwapSource] = useState<ChoreAssignment | null>(null);
  const [detail, setDetail] = useState<ChoreAssignment | null>(null);
  const turnComments = useMemo(() => commentCounts(h.snap.comments, 'assignment'), [h.snap.comments]);

  // /chores?new=1 (dashboard quick action) opens the "new chore" form;
  // /chores?mine=1 (PWA shortcut "Mis tareas de hoy") shows only my turns of this week
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if (params.get('mine') === '1') {
      setTab('week');
      setScope('mine');
      setWeek(startOfWeek(todayISO(new Date(), h.tz)));
      setParams({}, { replace: true });
      return;
    }
    const kind = params.get('new');
    if (kind === '1' || kind === 'once') {
      setEditing(null);
      setFormKind(kind === 'once' ? 'once' : 'recurring');
      setFormOpen(true);
      setParams({}, { replace: true });
    }
  }, [params, setParams, h.tz]);

  const choreById = useMemo(() => new Map(h.snap.chores.map((c) => [c.id, c])), [h.snap.chores]);
  const liveChores = h.snap.chores.filter((c) => c.archived_at === null);
  const [catalogQuery, setCatalogQuery] = useState('');
  const inCatalogSearch = (c: Chore) => matchesQuery(catalogQuery, [c.title, c.description]);
  const allRecurring = liveChores.filter((c) => c.frequency !== 'once');
  const recurring = allRecurring.filter(inCatalogSearch);
  const allOneOffs = liveChores.filter((c) => c.frequency === 'once' && visibleOneOff(c, h.snap.assignments, today));
  const oneOffs = allOneOffs.filter(inCatalogSearch).sort((a, b) => (a.due_on ?? '').localeCompare(b.due_on ?? ''));
  const turnOfChore = new Map(h.snap.assignments.map((a) => [a.chore_id, a]));
  const weekRows = useMemo(
    () =>
      turnsForWeek(h.snap.assignments, week, choreById)
        .filter((a) => scope === 'all' || a.assignee_id === h.userId)
        .filter((a) => {
          if (modeFilter === 'all') return true;
          const mode = choreById.get(a.chore_id)?.rotation_mode;
          return modeFilter === 'fixed' ? mode === 'fixed' : mode !== 'fixed';
        })
        .filter((a) => !selectedDay || a.due_date === selectedDay)
        .sort((a, b) => a.due_date.localeCompare(b.due_date) || (choreById.get(a.chore_id)?.title ?? '').localeCompare(choreById.get(b.chore_id)?.title ?? '')),
    [h.snap.assignments, week, scope, modeFilter, selectedDay, h.userId, choreById],
  );
  const memberIds = h.activeMembers.map((m) => m.user_id);
  const allWeekRows = turnsForWeek(h.snap.assignments, week, choreById);
  const weekDays = useMemo(() => {
    const activeByDate = new Map<string, ChoreAssignment[]>();
    for (const a of allWeekRows) {
      if (a.status === 'skipped') continue;
      const list = activeByDate.get(a.due_date) ?? [];
      list.push(a);
      activeByDate.set(a.due_date, list);
    }
    return Array.from({ length: 7 }, (_, idx) => {
      const iso = addDays(week, idx);
      const turns = activeByDate.get(iso) ?? [];
      const mineFirst = turns.find((x) => x.assignee_id === h.userId) ?? turns[0];
      const who = mineFirst
        ? mineFirst.assignee_id === h.userId
          ? t('common.you')
          : h.fullNameOf(mineFirst.assignee_id).replace(/\s*\(.*\)$/, '').split(' ')[0]
        : t('chores.freeDay');
      return {
        iso,
        letter: t(`chores.weekdayShort.${idx + 1}`),
        dayNum: Number(iso.slice(8)),
        who,
        count: turns.length,
        isToday: iso === today,
      };
    });
  }, [allWeekRows, week, h, today, t]);
  const workload = workloadByMember(allWeekRows, h.snap.chores, memberIds);
  const maxEffort = Math.max(1, ...[...workload.values()].map((w) => w.effort));
  const repetitions = detectRepetitions(h.snap.assignments, h.snap.rotation.repetition_threshold, { absences: h.snap.absences, memberIds }).filter((r) => {
    const c = choreById.get(r.choreId);
    // a fixed-person chore repeats on purpose
    return c?.archived_at === null && c.rotation_mode !== 'fixed';
  });
  const currentWeek = startOfWeek(today);
  const doneCount = allWeekRows.filter((a) => a.status === 'done').length;
  const offeredByOthers = allWeekRows.filter(
    (a) => a.status === 'pending' && !!a.offered_at && a.assignee_id !== h.userId && !isAway(h.snap.absences, h.userId, a.due_date),
  );
  const takeOffered = (a: ChoreAssignment) => {
    const name = h.fullNameOf(a.offered_by ?? a.assignee_id).replace(/\s*\(.*\)$/, '');
    return h.run((repo) => repo.takeAssignment(a.id), { success: t('turn.taken', { name }) });
  };

  const openForm = (chore: Chore | null, kind: 'recurring' | 'once' = 'recurring') => {
    setEditing(chore);
    setFormKind(kind);
    setFormOpen(true);
  };

  const archive = async (chore: Chore) => {
    if (!(await confirm({ title: t('chores.archive'), message: t('chores.archiveConfirm'), danger: true, confirmLabel: t('common.delete') }))) return;
    // pending turns from this week on disappear; past and completed turns stay as history
    await h.run((repo) => archiveChore(repo, h, chore), { success: t('chores.archived') });
  };

  const nextAssignee = (chore: Chore) => {
    if (chore.rotation_mode === 'fixed') return chore.fixed_assignee_id;
    if (chore.rotation_mode === 'per_occurrence') return null; // changes every time: the badge explains it
    const order = choreMemberOrder(chore, h.orderedMembers.map((m) => m.user_id));
    for (let w = 1; w <= 8; w++) {
      const wk = addDays(currentWeek, w * 7);
      const cycle = cycleIndex(chore, wk, h.snap.rotation.anchor_week);
      if (cycle !== null) return assigneeFor(order, chore.rotation_offset, cycle);
    }
    return null;
  };

  return (
    <>
      <PageHeader
        title={t('chores.title')}
        subtitle={t('chores.subtitle')}
        actions={
          <>
            <Button variant="secondary" icon={<CalendarCheck className="h-4 w-4" />} onClick={() => openForm(null, 'once')} disabled={!h.canWrite}>
              {t('chores.once.short')}
            </Button>
            <Button icon={<Plus className="h-4 w-4" />} onClick={() => openForm(null)} disabled={!h.canWrite}>
              {t('chores.newChore')}
            </Button>
          </>
        }
      />

      {repetitions.length > 0 && (
        <div className="mb-5 space-y-2">
          {repetitions.map((r) => (
            <Alert key={r.choreId} tone="warning" icon={<AlertTriangle className="h-4 w-4" />}>
              {t('chores.repetitionWarning', { name: h.fullNameOf(r.userId), count: r.streak, chore: choreById.get(r.choreId)?.title ?? '' })}
            </Alert>
          ))}
        </div>
      )}

      <Segmented
        label={t('chores.title')}
        value={tab}
        onChange={setTab}
        className="mb-5"
        options={[
          { value: 'week', label: t('chores.thisWeek') },
          { value: 'catalog', label: t('chores.catalog'), count: allRecurring.length + allOneOffs.filter((c) => turnOfChore.get(c.id)?.status !== 'done').length },
          { value: 'rotation', label: t('chores.rotation') },
          { value: 'history', label: t('chores.history') },
        ]}
      />

      {tab === 'week' && (
        <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
          <div>
            <div className="mb-4">
              <AwayCard h={h} />
            </div>
            <div className="mb-4 empty:hidden">
              <SwapRequestsBanner h={h} />
            </div>
            {offeredByOthers.length > 0 && (
              <section
                aria-label={t('turn.offeredBannerTitle')}
                className="mb-4 rounded-2xl border border-violet-200 bg-violet-50/70 p-3.5 dark:border-violet-500/25 dark:bg-violet-500/10"
              >
                <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-violet-950 dark:text-violet-100">
                  <HandHelping className="h-4 w-4 text-violet-600 dark:text-violet-300" aria-hidden />
                  {t('turn.offeredBannerTitle')}
                </p>
                <div className="space-y-2">
                  {offeredByOthers.map((a) => {
                    const who = h.fullNameOf(a.assignee_id).replace(/\s*\(.*\)$/, '');
                    return (
                      <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/85 px-3 py-2 ring-1 ring-violet-100 dark:bg-white/5 dark:ring-violet-500/15">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium">
                            {t('turn.offeredBannerItem', {
                              name: who,
                              chore: choreById.get(a.chore_id)?.title ?? '—',
                              date: formatDate(a.due_date, h.intl, { weekday: 'short', day: 'numeric', month: 'short' }),
                            })}
                          </p>
                        </div>
                        <Button size="sm" variant="soft" disabled={!h.canWrite} onClick={() => void takeOffered(a)}>
                          {t('turn.take')}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="icon" onClick={() => { setWeek(addDays(week, -7)); setSelectedDay(null); }} aria-label={t('chores.previousWeek')}>
                  <ChevronLeft className="h-5 w-5" />
                </Button>
                <div className="min-w-40 text-center">
                  <p className="text-sm font-semibold">{week === currentWeek ? t('chores.thisWeek') : t('chores.week', { date: formatDate(week, h.intl) })}</p>
                  <p className="text-xs text-muted">
                    {formatDate(week, h.intl)} – {formatDate(addDays(week, 6), h.intl)}
                  </p>
                </div>
                <Button variant="ghost" size="icon" onClick={() => { setWeek(addDays(week, 7)); setSelectedDay(null); }} aria-label={t('chores.nextWeek')}>
                  <ChevronRight className="h-5 w-5" />
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Segmented
                  label={t('chores.thisWeek')}
                  value={scope}
                  onChange={setScope}
                  options={[
                    { value: 'all', label: t('chores.everyone') },
                    { value: 'mine', label: t('chores.mine') },
                  ]}
                />
                <div className="flex items-center gap-1.5">
                  {(['fixed', 'rotating'] as const).map((m) => {
                    const active = modeFilter === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setModeFilter((cur) => (cur === m ? 'all' : m))}
                        className={
                          active
                            ? 'pressable rounded-full border border-brand-500 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-700 dark:bg-brand-500/20 dark:text-brand-200'
                            : 'pressable rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-medium text-muted hover:bg-sunken'
                        }
                      >
                        {t(m === 'fixed' ? 'chores.filterFixed' : 'chores.filterRotating')}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Horizontal 7-day calendar strip (tap a day to filter, tap again to show full week) */}
            <div className="mb-4 grid grid-cols-7 gap-1 rounded-2xl border border-line bg-surface p-1.5">
              {weekDays.map((d) => {
                const selected = selectedDay === d.iso;
                const highlighted = selected || (!selectedDay && d.isToday);
                return (
                  <button
                    key={d.iso}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setSelectedDay((cur) => (cur === d.iso ? null : d.iso))}
                    className={
                      highlighted
                        ? 'pressable flex flex-col items-center rounded-xl bg-brand-50 py-2 text-center ring-1 ring-inset ring-brand-500/30 dark:bg-brand-500/20'
                        : 'pressable flex flex-col items-center rounded-xl py-2 text-center hover:bg-sunken'
                    }
                  >
                    <span className="text-[11px] font-semibold uppercase text-subtle">{d.letter}</span>
                    <span className={highlighted ? 'tabular mt-0.5 text-sm font-bold text-brand-700 dark:text-brand-200' : 'tabular mt-0.5 text-sm font-semibold text-ink'}>
                      {d.dayNum}
                    </span>
                    <span className={d.count === 0 ? 'mt-0.5 max-w-full truncate px-0.5 text-[10px] text-subtle/80' : 'mt-0.5 max-w-full truncate px-0.5 text-[10px] font-medium text-muted'}>
                      {d.who}
                    </span>
                  </button>
                );
              })}
            </div>
            {weekRows.length === 0 ? (
              <Card>
                {liveChores.length === 0 ? (
                  <EmptyState
                    icon={<ListChecks className="h-6 w-6" />}
                    title={t('chores.empty')}
                    hint={t('chores.emptyHint')}
                    action={
                      <Button icon={<Plus className="h-4 w-4" />} onClick={() => openForm(null)} disabled={!h.canWrite}>
                        {t('chores.newChore')}
                      </Button>
                    }
                  />
                ) : (
                  <EmptyState
                    icon={<ListChecks className="h-6 w-6" />}
                    title={t('chores.emptyWeek')}
                    action={
                      week >= currentWeek ? (
                        <Button variant="soft" onClick={() => setTab('rotation')}>
                          {t('chores.generateWeek')}
                        </Button>
                      ) : undefined
                    }
                  />
                )}
              </Card>
            ) : (
              <ul className="stagger space-y-2">
                {weekRows.map((a) => (
                  <AssignmentRow key={a.id} h={h} assignment={a} chore={choreById.get(a.chore_id)} onSwap={setSwapSource} onEdit={(c) => openForm(c)} onDetails={setDetail} comments={turnComments.get(a.id) ?? 0} />
                ))}
              </ul>
            )}
          </div>
          <Card className="h-fit">
            <CardHeader title={t('chores.workload')} subtitle={t('dashboard.choresProgress', { done: doneCount, total: allWeekRows.filter((a) => a.status !== 'skipped').length })} />
            <CardBody className="space-y-4">
              {h.orderedMembers.map((m) => {
                const w = workload.get(m.user_id) ?? { assigned: 0, done: 0, effort: 0 };
                const away = isAwayInWeek(h.snap.absences, m.user_id, week, today);
                return (
                  <div key={m.user_id}>
                    <div className="mb-1.5 flex items-center gap-2 text-sm">
                      <Avatar name={m.profile.display_name} color={m.profile.avatar_color} size="xs" />
                      <span className="min-w-0 flex-1 truncate font-medium">{h.nameOf(m.user_id)}</span>
                      {away && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-sky-50 px-1.5 py-0.5 text-2xs font-semibold text-sky-700 dark:bg-sky-500/10 dark:text-sky-300">
                          <Plane className="h-3 w-3" aria-hidden />
                          {t('away.badge')}
                        </span>
                      )}
                      <span className="tabular text-xs text-muted">
                        {w.done}/{w.assigned} · {t('chores.points', { count: w.effort })}
                      </span>
                    </div>
                    <ProgressBar tone="accent" label={h.fullNameOf(m.user_id)} value={w.effort / maxEffort} />
                  </div>
                );
              })}
            </CardBody>
          </Card>
        </div>
      )}

      {tab === 'catalog' && allRecurring.length + allOneOffs.length > CATALOG_SEARCH_FROM && (
        <div className="relative mb-4">
          <Search className="pointer-events-none absolute inset-y-0 left-3 my-auto h-4 w-4 text-subtle" aria-hidden />
          <Input type="search" value={catalogQuery} onChange={(e) => setCatalogQuery(e.target.value)} placeholder={t('chores.searchCatalog')} aria-label={t('chores.searchCatalog')} className="pl-9" />
        </div>
      )}

      {tab === 'catalog' && oneOffs.length > 0 && (
        <section className="mb-6">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-muted">
            <CalendarCheck className="h-4 w-4" aria-hidden />
            {t('chores.once.section')}
          </h2>
          <ul className="stagger grid gap-3 md:grid-cols-2">
            {oneOffs.map((c) => {
              const turn = turnOfChore.get(c.id);
              const done = turn?.status === 'done';
              const late = !done && (c.due_on ?? '') < today;
              const who = turn?.assignee_id ?? c.fixed_assignee_id;
              const m = who ? h.memberById.get(who) : undefined;
              return (
                <li key={c.id}>
                  <Card className={done ? 'flex items-center gap-3 p-4 opacity-70' : 'lift flex items-center gap-3 p-4'}>
                    {m && <Avatar name={m.profile.display_name} color={m.profile.avatar_color} size="sm" />}
                    <div className="min-w-0 flex-1">
                      <p className={done ? 'truncate font-semibold text-muted line-through' : 'truncate font-semibold'}>{c.title}</p>
                      <p className="text-xs text-muted">
                        {t('chores.once.forWhen', { name: h.nameOf(who), date: formatDate(c.due_on ?? today, h.intl, { weekday: 'short', day: 'numeric', month: 'short' }) })}
                      </p>
                    </div>
                    {done ? (
                      <Badge tone="success">
                        <Check className="h-3 w-3" aria-hidden /> {t('chores.status.done')}
                      </Badge>
                    ) : late ? (
                      <Badge tone="danger">{t('chores.status.overdue')}</Badge>
                    ) : null}
                    <Button variant="ghost" size="icon" className="h-8 w-8" disabled={!h.canWrite} onClick={() => openForm(c)} aria-label={t('common.edit')}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                  </Card>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {tab === 'catalog' &&
        (recurring.length === 0 ? (
          oneOffs.length === 0 && (
            <Card>
              {catalogQuery.trim() ? (
                <EmptyState compact icon={<Search className="h-5 w-5" />} title={t('chores.noMatch')} />
              ) : (
                <EmptyState icon={<ListChecks className="h-6 w-6" />} title={t('chores.empty')} hint={t('chores.emptyHint')} />
              )}
            </Card>
          )
        ) : (
          <ul className="stagger grid gap-3 md:grid-cols-2">
            {recurring.map((c) => {
              const next = nextAssignee(c);
              return (
                <li key={c.id}>
                  <Card className="lift flex h-full flex-col p-4">
                    <div className="flex items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold">{c.title}</p>
                        {c.description && <p className="mt-1 line-clamp-2 text-sm text-muted">{c.description}</p>}
                      </div>
                      {!c.active && <Badge tone="warning">{t('chores.inactive')}</Badge>}
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <Badge tone="brand">{t(`chores.freq.${c.frequency}`)}</Badge>
                      {c.frequency === 'custom_days' && <Badge>{occurrenceWeekdays(c).map((d) => t(`chores.weekdayShort.${d}`)).join(' · ')}</Badge>}
                      {(c.frequency === 'weekly' || c.frequency === 'biweekly' || c.frequency === 'monthly') && <Badge>{t(`chores.weekdays.${c.due_weekday}`)}</Badge>}
                      <Badge tone="violet">{c.rotation_mode === 'fixed' ? h.fullNameOf(c.fixed_assignee_id) : t(`chores.modes.${c.rotation_mode ?? 'weekly'}.title`)}</Badge>
                      {c.rotation_mode !== 'fixed' && (c.participant_ids?.length ?? 0) > 0 && (
                        <Badge>{t('chores.participantsCount', { count: c.participant_ids.length, total: h.activeMembers.length })}</Badge>
                      )}
                      <Badge>{t('chores.points', { count: c.effort })}</Badge>
                      <CategoryTag category={c.category_id ? h.categoryById.get(c.category_id) : null} />
                    </div>
                    <div className="mt-auto flex items-center justify-between gap-2 pt-4">
                      <span className="text-xs text-muted">{c.active && next ? t('chores.nextFor', { name: h.fullNameOf(next) }) : ''}</span>
                      <div className="flex gap-1">
                        <Button variant="ghost" size="icon" className="h-8 w-8" disabled={!h.canWrite} onClick={() => void h.run((repo) => repo.updateChore(c.id, { active: !c.active }))} aria-label={c.active ? t('chores.pause') : t('chores.resume')} title={c.active ? t('chores.pause') : t('chores.resume')}>
                          {c.active ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                        </Button>
                        <Button variant="ghost" size="icon" className="h-8 w-8" disabled={!h.canWrite} onClick={() => openForm(c)} aria-label={t('common.edit')}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-8 w-8 hover:text-rose-600" disabled={!h.canWrite} onClick={() => void archive(c)} aria-label={t('common.delete')}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
        ))}

      {tab === 'rotation' && <RotationPanel h={h} viewedWeek={week} />}

      {tab === 'history' && <HistoryPanel h={h} />}

      <ChoreFormSheet h={h} open={formOpen} onClose={() => setFormOpen(false)} chore={editing} initialKind={formKind} />
      <SwapSheet h={h} source={swapSource} onClose={() => setSwapSource(null)} />
      <TurnDetailSheet h={h} assignment={detail} chore={detail ? choreById.get(detail.chore_id) : undefined} onClose={() => setDetail(null)} />
    </>
  );
}
