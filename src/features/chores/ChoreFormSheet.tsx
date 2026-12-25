import { useEffect, useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { CalendarCheck, ChevronDown, Repeat, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { MemberChips } from '@/components/shared/MemberChips';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { Field, Input, Select, Textarea } from '@/components/ui/Field';
import { Sheet } from '@/components/ui/Sheet';
import { addDays, formatDate, isoWeekday, startOfWeek, todayISO } from '@/domain/dates';
import { generateWeekAssignments, nextRotationOffset } from '@/domain/rotation';
import { choreSchema, type ChoreValues } from '@/domain/schemas';
import { normalizeChecklist } from '@/domain/social';
import type { Chore, RotationMode } from '@/domain/types';
import type { Household } from '@/hooks/useHousehold';
import { cn } from '@/lib/cn';
import { activeOrder, archiveChore, regenerateFromThisWeek } from './choreActions';

const FREQUENCIES = ['daily', 'custom_days', 'weekly', 'twice_weekly', 'biweekly', 'monthly'] as const;
const WEEKDAYS = ['1', '2', '3', '4', '5', '6', '7'] as const;
const DAY_PRESETS: { key: string; days: string[] }[] = [
  { key: 'everyOther', days: ['1', '3', '5'] },
  { key: 'tueThu', days: ['2', '4'] },
  { key: 'weekend', days: ['6', '7'] },
];
const MODES: RotationMode[] = ['per_occurrence', 'weekly', 'fixed'];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Next Saturday (today if it is Saturday). */
const nextSaturday = (today: string) => addDays(today, (6 - isoWeekday(today) + 7) % 7);

export function ChoreFormSheet({
  h,
  open,
  onClose,
  chore,
  initialKind = 'recurring',
}: {
  h: Household;
  open: boolean;
  onClose: () => void;
  chore: Chore | null;
  /** New chores: start as a recurring chore or as a one-off task. */
  initialKind?: 'recurring' | 'once';
}) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const { register, handleSubmit, reset, watch, control, setValue, formState } = useForm<ChoreValues>({ resolver: zodResolver(choreSchema) });
  const values = watch();
  const frequency = values.frequency;
  const mode = values.rotationMode;
  const isOnce = frequency === 'once';
  const today = todayISO(new Date(), h.tz);
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMoreOpen(Boolean(chore && (chore.category_id || chore.description || (chore.checklist && chore.checklist.length > 0) || chore.effort !== 1)));
    const once = chore ? chore.frequency === 'once' : initialKind === 'once';
    reset({
      title: chore?.title ?? '',
      description: chore?.description ?? '',
      categoryId: chore?.category_id ?? '',
      frequency: chore?.frequency ?? (once ? 'once' : 'daily'),
      dueOn: chore?.due_on ?? today,
      scheduleDays: (chore?.schedule_days?.length ? chore.schedule_days : [1, 3, 5]).map(String),
      rotationMode: chore?.rotation_mode ?? (once ? 'fixed' : 'per_occurrence'),
      fixedAssigneeId: chore?.fixed_assignee_id ?? (once ? h.userId : ''),
      participantIds: chore?.participant_ids ?? [],
      dueWeekday: String(chore?.due_weekday ?? 7),
      effort: String(chore?.effort ?? (once ? 1 : 2)),
      checklist: (chore?.checklist ?? []).join('\n'),
    });
  }, [open, chore, reset, initialKind, h.userId, today]);

  /** Switch a new chore between "repeats" and "just once". */
  const setKind = (kind: 'recurring' | 'once') => {
    if (kind === 'once') {
      setValue('frequency', 'once');
      setValue('rotationMode', 'fixed');
      if (!values.fixedAssigneeId) setValue('fixedAssigneeId', h.userId);
      if (!ISO_DATE.test(values.dueOn ?? '')) setValue('dueOn', today);
    } else {
      setValue('frequency', 'daily');
      setValue('rotationMode', 'per_occurrence');
    }
  };

  const activeIds = h.activeMembers.map((m) => m.user_id);
  const participantsToStore = (v: Pick<ChoreValues, 'rotationMode' | 'participantIds'>): string[] => {
    if (v.rotationMode === 'fixed') return [];
    const chosen = activeIds.filter((id) => (v.participantIds ?? []).includes(id));
    return chosen.length >= activeIds.length ? [] : chosen;
  };

  const toInput = (v: ChoreValues) => {
    if (v.frequency === 'once') {
      const due = ISO_DATE.test(v.dueOn) ? v.dueOn : today;
      return {
        title: v.title.trim(),
        description: v.description.trim() || null,
        category_id: v.categoryId || null,
        frequency: 'once' as const,
        due_on: due,
        schedule_days: [] as number[],
        rotation_mode: 'fixed' as const,
        fixed_assignee_id: v.fixedAssigneeId || h.userId,
        participant_ids: [] as string[],
        due_weekday: isoWeekday(due),
        effort: Number(v.effort),
      };
    }
    return recurringInput(v);
  };

  const recurringInput = (v: ChoreValues) => ({
    title: v.title.trim(),
    description: v.description.trim() || null,
    category_id: v.categoryId || null,
    frequency: v.frequency,
    due_on: null,
    schedule_days: v.frequency === 'custom_days' ? v.scheduleDays.map(Number).sort((a, b) => a - b) : [],
    rotation_mode: v.rotationMode,
    fixed_assignee_id: v.rotationMode === 'fixed' ? v.fixedAssigneeId || null : null,
    // everyone selected is the same as nobody selected: store it as "everyone" so newcomers join too
    participant_ids: participantsToStore(v),
    due_weekday: Number(v.dueWeekday),
    effort: Number(v.effort),
  });

  // live preview: who does what this week with the current form values
  const preview = useMemo(() => {
    if (!open || !values.frequency || !values.rotationMode) return [];
    const input = toInput({ ...values, title: values.title ?? '', description: values.description ?? '', scheduleDays: values.scheduleDays ?? [], dueOn: values.dueOn ?? '' });
    const draft: Chore = {
      ...input,
      id: chore?.id ?? 'preview',
      apartment_id: h.snap.apartment.id,
      rotation_offset: chore?.rotation_offset ?? nextRotationOffset(h.snap.chores, h.activeMembers.length),
      active: true,
      archived_at: null,
      created_by: null,
      created_at: chore?.created_at ?? new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    return generateWeekAssignments({
      absences: h.snap.absences,
      apartmentId: h.snap.apartment.id,
      // a one-off task is previewed in the week of its date
      weekStart: startOfWeek(input.due_on ?? today),
      chores: [draft],
      rotation: { ...h.snap.rotation, member_order: activeOrder(h) },
      existing: [],
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, JSON.stringify(values), chore, h.snap]);

  const onSubmit = handleSubmit(async (v) => {
    const input = { ...toInput(v), checklist: normalizeChecklist((v.checklist ?? '').split('\n')) };
    const scheduleChanged =
      chore !== null &&
      (chore.frequency !== input.frequency ||
        chore.due_weekday !== input.due_weekday ||
        (chore.rotation_mode ?? 'weekly') !== input.rotation_mode ||
        (chore.fixed_assignee_id ?? null) !== input.fixed_assignee_id ||
        (chore.due_on ?? null) !== input.due_on ||
        JSON.stringify(chore.participant_ids ?? []) !== JSON.stringify(input.participant_ids) ||
        JSON.stringify(chore.schedule_days ?? []) !== JSON.stringify(input.schedule_days));

    const result = chore
      ? await h.run(
          async (repo) => {
            await repo.updateChore(chore.id, input);
            // new rules apply from this week on; done turns and past weeks stay as they were
            if (scheduleChanged) await regenerateFromThisWeek(repo, h, { ...chore, ...input }, { dropPending: true });
          },
          { success: t('common.save') },
        )
      : await h.run(
          async (repo) => {
            const created = await repo.createChore(h.snap.apartment.id, { ...input, rotation_offset: nextRotationOffset(h.snap.chores, h.activeMembers.length) });
            await regenerateFromThisWeek(repo, h, created, { dropPending: false });
          },
          { success: t('common.save') },
        );
    if (result.ok) onClose();
  });

  const remove = async () => {
    if (!chore) return;
    if (!(await confirm({ title: t('chores.archive'), message: t('chores.archiveConfirm'), danger: true, confirmLabel: t('common.delete') }))) return;
    const r = await h.run((repo) => archiveChore(repo, h, chore), { success: t('chores.archived') });
    if (r.ok) onClose();
  };

  const days = values.scheduleDays ?? [];
  const toggleDay = (d: string) => setValue('scheduleDays', days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort(), { shouldValidate: formState.isSubmitted });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={chore ? (isOnce ? t('chores.once.edit') : t('chores.editChore')) : isOnce ? t('chores.once.new') : t('chores.newChore')}
      footer={
        <>
          {chore && (
            <Button variant="ghost" className="mr-auto text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-500/10" icon={<Trash2 className="h-4 w-4" />} disabled={!h.canWrite} onClick={() => void remove()}>
              {t('common.delete')}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="chore-form" loading={formState.isSubmitting} disabled={!h.canWrite}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form id="chore-form" onSubmit={onSubmit} noValidate className="space-y-5">
        {!chore && (
          <div role="radiogroup" aria-label={t('chores.once.kind')} className="grid grid-cols-2 gap-2">
            {(['recurring', 'once'] as const).map((kind) => {
              const active = (kind === 'once') === isOnce;
              const Icon = kind === 'once' ? CalendarCheck : Repeat;
              return (
                <button
                  key={kind}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setKind(kind)}
                  className={cn(
                    'pressable flex items-center gap-2.5 rounded-xl border px-3 py-3 text-left transition-colors',
                    active ? 'border-brand-500 bg-brand-50 dark:bg-brand-500/10' : 'border-line hover:bg-sunken',
                  )}
                >
                  <Icon className={cn('h-5 w-5 shrink-0', active ? 'text-brand-600 dark:text-brand-300' : 'text-subtle')} aria-hidden />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{t(`chores.once.${kind}`)}</span>
                    <span className="block text-xs text-muted">{t(`chores.once.${kind}Hint`)}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <Field label={t('chores.choreTitle')} error={formState.errors.title?.message}>
          {(p) => <Input {...p} placeholder={isOnce ? t('chores.once.titlePlaceholder') : t('chores.titlePlaceholder')} {...register('title')} />}
        </Field>

        {isOnce && (
          <div className="space-y-3">
            <Field label={t('chores.once.when')} error={formState.errors.dueOn?.message ? t(formState.errors.dueOn.message) : undefined}>
              {(p) => <Input {...p} type="date" min={chore?.due_on && chore.due_on < today ? chore.due_on : today} {...register('dueOn')} />}
            </Field>
            <div className="flex flex-wrap gap-2">
              {[
                { key: 'today', date: today },
                { key: 'tomorrow', date: addDays(today, 1) },
                { key: 'saturday', date: nextSaturday(addDays(today, 1)) },
                { key: 'inAWeek', date: addDays(today, 7) },
              ].map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  aria-pressed={values.dueOn === chip.date}
                  onClick={() => setValue('dueOn', chip.date, { shouldValidate: formState.isSubmitted })}
                  className={cn(
                    'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                    values.dueOn === chip.date ? 'border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-500/10 dark:text-brand-200' : 'border-line text-muted hover:bg-sunken',
                  )}
                >
                  {t(`chores.once.chips.${chip.key}`)}
                </button>
              ))}
            </div>
            <Field label={t('chores.once.who')} error={formState.errors.fixedAssigneeId?.message}>
              {(p) => (
                <Select {...p} {...register('fixedAssigneeId')}>
                  {h.orderedMembers.map((m) => (
                    <option key={m.user_id} value={m.user_id}>
                      {h.fullNameOf(m.user_id)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
        )}

        {/* when */}
        {!isOnce && (
          <div className="space-y-3">
            <Field label={t('chores.frequency')}>
              {(p) => (
                <Select {...p} {...register('frequency')}>
                  {FREQUENCIES.map((f) => (
                    <option key={f} value={f}>
                      {t(`chores.freq.${f}`)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            {frequency === 'custom_days' && (
              <div className="space-y-2" role="group" aria-label={t('chores.pickDays')}>
                <div className="flex gap-1.5">
                  {WEEKDAYS.map((d) => (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={days.includes(d)}
                      title={t(`chores.weekdays.${d}`)}
                      onClick={() => toggleDay(d)}
                      className={cn(
                        'grid h-10 flex-1 place-items-center rounded-xl border text-sm font-semibold transition-colors',
                        days.includes(d) ? 'border-brand-500 bg-brand-600 text-white dark:bg-brand-400 dark:text-brand-950' : 'border-line text-muted hover:bg-sunken',
                      )}
                    >
                      {t(`chores.weekdayShort.${d}`)}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  {DAY_PRESETS.map((preset) => (
                    <button key={preset.key} type="button" onClick={() => setValue('scheduleDays', preset.days, { shouldValidate: true })} className="rounded-full border border-line px-3 py-1 text-xs font-medium text-muted hover:bg-sunken">
                      {t(`chores.presets.${preset.key}`)}
                    </button>
                  ))}
                </div>
                {formState.errors.scheduleDays?.message && <p className="text-xs font-medium text-rose-600">{t(formState.errors.scheduleDays.message)}</p>}
              </div>
            )}
            {(frequency === 'weekly' || frequency === 'biweekly' || frequency === 'monthly') && (
              <Field label={t('chores.dueWeekday')}>
                {(p) => (
                  <Select {...p} {...register('dueWeekday')}>
                    {WEEKDAYS.map((d) => (
                      <option key={d} value={d}>
                        {t(`chores.weekdays.${d}`)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            )}
          </div>
        )}

        {/* who */}
        {!isOnce && (
          <div className="space-y-2">
            <p className="text-sm font-medium">{t('chores.whoDoesIt')}</p>
            <Controller
              control={control}
              name="rotationMode"
              render={({ field }) => (
                <div role="radiogroup" aria-label={t('chores.whoDoesIt')} className="grid gap-2">
                  {MODES.map((m) => (
                    <button
                      key={m}
                      type="button"
                      role="radio"
                      aria-checked={field.value === m}
                      onClick={() => field.onChange(m)}
                      className={cn('rounded-xl border px-4 py-3 text-left transition-colors', field.value === m ? 'border-brand-500 bg-brand-50 dark:bg-brand-500/10' : 'border-line hover:bg-sunken')}
                    >
                      <span className="block text-sm font-semibold">{t(`chores.modes.${m}.title`)}</span>
                      <span className="mt-0.5 block text-xs text-muted">{t(`chores.modes.${m}.hint`)}</span>
                    </button>
                  ))}
                </div>
              )}
            />
            {mode === 'fixed' && (
              <Field label={t('chores.fixedPerson')} error={formState.errors.fixedAssigneeId?.message}>
                {(p) => (
                  <Select {...p} {...register('fixedAssigneeId')}>
                    <option value="">{t('chores.choosePerson')}</option>
                    {h.orderedMembers.map((m) => (
                      <option key={m.user_id} value={m.user_id}>
                        {h.fullNameOf(m.user_id)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            )}
            {mode && mode !== 'fixed' && h.activeMembers.length > 2 && (
              <Controller
                control={control}
                name="participantIds"
                render={({ field }) => {
                  const chosen = participantsToStore({ rotationMode: mode, participantIds: field.value });
                  return (
                    <div className="space-y-2 pt-2">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="text-sm font-medium">{t('chores.participants')}</p>
                        <span className="text-xs text-muted">
                          {chosen.length === 0 ? t('chores.participantsAll') : t('chores.participantsCount', { count: chosen.length, total: activeIds.length })}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          aria-pressed={chosen.length === 0}
                          onClick={() => field.onChange([])}
                          className={cn(
                            'rounded-full border px-3 py-1 text-sm font-medium transition-colors',
                            chosen.length === 0 ? 'border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-500/10 dark:text-brand-200' : 'border-line text-muted hover:bg-sunken',
                          )}
                        >
                          {t('chores.participantsAll')}
                        </button>
                      </div>
                      <MemberChips members={h.orderedMembers} value={chosen} onChange={field.onChange} labelOf={h.nameOf} />
                      <p className="text-xs text-muted">{t('chores.participantsHint')}</p>
                    </div>
                  );
                }}
              />
            )}
          </div>
        )}

        {preview.length > 0 && (
          <div className="rounded-xl bg-sunken px-4 py-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-subtle">{isOnce ? t('chores.once.preview') : t('chores.previewThisWeek')}</p>
            <ul className="flex flex-wrap gap-2">
              {preview.map((a) => {
                const m = h.memberById.get(a.assignee_id);
                return (
                  <li key={a.occurrence} className="flex items-center gap-1.5 rounded-full bg-surface py-1 pl-1 pr-2.5 text-xs">
                    {m && <Avatar name={m.profile.display_name} color={m.profile.avatar_color} size="xs" />}
                    <span className="font-medium first-letter:uppercase">{formatDate(a.due_date, h.intl, isOnce ? { weekday: 'short', day: 'numeric', month: 'short' } : { weekday: 'short' })}</span>
                    <span className="text-muted">{h.nameOf(a.assignee_id)}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <div className="border-t border-line/80 pt-3">
          <button
            type="button"
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen((v) => !v)}
            className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-2 py-2 text-sm font-medium text-muted hover:bg-sunken hover:text-ink"
          >
            <span>{t('chores.moreOptions')}</span>
            <ChevronDown className={cn('h-4 w-4 shrink-0 transition-transform duration-200', moreOpen && 'rotate-180')} aria-hidden />
          </button>
          <div className={moreOpen ? 'space-y-4 pt-3' : 'hidden'}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('common.category')}>
                {(p) => (
                  <Select {...p} {...register('categoryId')}>
                    <option value="">{t('common.noCategory')}</option>
                    {h.categoriesOf('chore').map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label={t('chores.effort')} hint={t('chores.effortHint')}>
                {(p) => (
                  <Select {...p} {...register('effort')}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <option key={n} value={String(n)}>
                        {n}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
            <Field label={t('chores.description')} optional error={formState.errors.description?.message}>
              {(p) => <Textarea {...p} rows={2} {...register('description')} />}
            </Field>
            <Field label={t('chores.checklist')} hint={t('chores.checklistHint')} optional>
              {(p) => <Textarea {...p} rows={3} placeholder={t('chores.checklistPlaceholder')} {...register('checklist')} />}
            </Field>
          </div>
        </div>
      </form>
    </Sheet>
  );
}
