import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Link2, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Feedback';
import { Field, Input, Select, Textarea, Toggle } from '@/components/ui/Field';
import { Segmented } from '@/components/ui/Segmented';
import { Sheet } from '@/components/ui/Sheet';
import { isAway } from '@/domain/absences';
import { choreSuggestions, conflictsWith, quickTimes, suggestLink } from '@/domain/adhoc';
import { dateInZone, formatDate, formatTimeInZone, timeInZone, zonedTimeToISO } from '@/domain/dates';
import type { Chore, UUID } from '@/domain/types';
import type { Household } from '@/hooks/useHousehold';
import { cn } from '@/lib/cn';
import { newId } from '@/lib/id';
import { PendingPhotos, PhotoButtons } from '@/features/maintenance/PhotoPicker';
import { preparePhoto } from '@/features/maintenance/photos';
import { tasksOf, timezoneOf } from './taskActions';

type Quick = 'now' | 'in30' | 'evening' | null;
const DURATIONS = [15, 30, 45, 60, 90, 120];

const chip = (active: boolean) =>
  cn(
    'pressable inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors',
    active ? 'border-(--accent) bg-(--accent-soft) text-(--accent-ink)' : 'border-line text-muted hover:bg-sunken',
  );

/** "Marcar tarea": what, when, who and state in a few taps (title is the only thing to type). */
export function AdhocTaskSheet({ h, open, onClose }: { h: Household; open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const tz = timezoneOf(h);
  const tasks = tasksOf(h);
  const [title, setTitle] = useState('');
  const [choreId, setChoreId] = useState<UUID | null>(null);
  const [quick, setQuick] = useState<Quick>('in30');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [assignee, setAssignee] = useState<UUID | null>(h.userId);
  const [state, setState] = useState<'planned' | 'done'>('planned');
  const [note, setNote] = useState('');
  const [duration, setDuration] = useState('');
  const [photos, setPhotos] = useState<File[]>([]);
  const [link, setLink] = useState(true);
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);

  const applyQuick = (q: Exclude<Quick, null>) => {
    const iso = quickTimes(new Date(), tz)[q];
    setQuick(q);
    setDate(dateInZone(iso, tz));
    setTime(timeInZone(iso, tz));
  };

  useEffect(() => {
    if (!open) return;
    setTitle('');
    setChoreId(null);
    setAssignee(h.userId);
    setState('planned');
    setNote('');
    setDuration('');
    setPhotos([]);
    setLink(true);
    setTouched(false);
    applyQuick('in30');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when the sheet opens
  }, [open]);

  const scheduledAt = date && time ? zonedTimeToISO(date, time, tz) : '';
  const q = quickTimes(new Date(), tz);
  const suggestions = useMemo(
    () => (choreId ? [] : choreSuggestions(h.snap.chores.filter((c) => c.frequency !== 'once' || c.due_on), title)),
    [h.snap.chores, title, choreId],
  );
  const turn = scheduledAt ? suggestLink({ chore_id: choreId, title, assignee_id: assignee, scheduled_at: scheduledAt }, h.snap.assignments, h.snap.chores, tasks, tz) : null;
  const turnTitle = turn ? (h.snap.chores.find((c) => c.id === turn.chore_id)?.title ?? title) : '';
  const conflicts = scheduledAt && state === 'planned' ? conflictsWith({ assignee_id: assignee, scheduled_at: scheduledAt, duration_min: duration ? Number(duration) : null }, tasks) : [];
  // whoever it is for is away from home that day (only a warning: plans change)
  const assigneeAway = state !== 'done' && assignee !== null && scheduledAt !== '' && isAway(h.snap.absences, assignee, dateInZone(scheduledAt, tz));
  const futureDone = state === 'done' && scheduledAt !== '' && new Date(scheduledAt).getTime() > Date.now() + 5 * 60_000;

  const titleError = touched && !title.trim() ? t('validation.required') : undefined;
  const whenError = touched && !scheduledAt ? t('validation.required') : futureDone ? t('tasks.futureDone') : undefined;
  const firstName = (id: UUID | null | undefined) => h.fullNameOf(id).replace(/\s*\(.*\)$/, '');

  const pickChore = (c: Chore) => {
    setTitle(c.title);
    setChoreId(c.id);
  };

  const save = async () => {
    setTouched(true);
    if (!title.trim() || !scheduledAt || futureDone) return;
    setSaving(true);
    const id = newId();
    const linked = turn && link ? turn.id : null;
    const r = await h.run(
      async (repo) => {
        await repo.createAdhocTask(h.snap.apartment.id, {
          id,
          title: title.trim().slice(0, 80),
          chore_id: choreId ?? turn?.chore_id ?? null,
          assignee_id: state === 'done' ? h.userId : assignee,
          scheduled_at: scheduledAt,
          duration_min: duration ? Number(duration) : null,
          note: note.trim().slice(0, 300) || null,
          linked_assignment_id: linked,
        });
        if (photos.length) {
          const paths: string[] = [];
          for (const f of photos.slice(0, 3)) paths.push(await repo.uploadPhoto(h.snap.apartment.id, id, await preparePhoto(f)));
          await repo.updateAdhocTask(id, { photo_paths: paths });
        }
        if (state === 'done') await repo.completeAdhocTask(id, new Date(Math.min(new Date(scheduledAt).getTime(), Date.now())).toISOString());
      },
      { success: state === 'done' ? t('tasks.savedDone') : t('tasks.saved') },
    );
    setSaving(false);
    if (r.ok) onClose();
  };

  const people = h.orderedMembers;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('tasks.new')}
      description={t('tasks.markHint')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button loading={saving} disabled={!h.canWrite} onClick={() => void save()}>
            {state === 'done' ? t('tasks.alreadyDone') : t('tasks.mark')}
          </Button>
        </>
      }
    >
      <form
        className="space-y-5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label={t('tasks.what')} error={titleError}>
          {(p) => (
            <Input
              {...p}
              value={title}
              maxLength={80}
              autoComplete="off"
              enterKeyHint="done"
              placeholder={t('tasks.whatPlaceholder')}
              onChange={(e) => {
                setTitle(e.target.value);
                setChoreId(null);
              }}
            />
          )}
        </Field>
        {suggestions.length > 0 && (
          <div role="group" aria-label={t('tasks.suggestions')} className="-mt-3 flex flex-wrap gap-2">
            {suggestions.map((c) => (
              <button key={c.id} type="button" className={chip(false)} onClick={() => pickChore(c)}>
                <Sparkles className="h-3.5 w-3.5" aria-hidden />
                {c.title}
              </button>
            ))}
          </div>
        )}

        <Segmented
          label={t('tasks.state')}
          value={state}
          onChange={(v) => {
            setState(v);
            if (v === 'done') applyQuick('now');
          }}
          options={[
            { value: 'planned', label: t('tasks.planned') },
            { value: 'done', label: t('tasks.alreadyDone') },
          ]}
        />

        <fieldset className="space-y-2.5">
          <legend className="mb-2 text-sm font-medium text-ink">{state === 'done' ? t('tasks.whenDone') : t('tasks.when')}</legend>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={chip(quick === 'now')} aria-pressed={quick === 'now'} onClick={() => applyQuick('now')}>
              {t('tasks.now')}
            </button>
            {state === 'planned' && (
              <>
                <button type="button" className={chip(quick === 'in30')} aria-pressed={quick === 'in30'} onClick={() => applyQuick('in30')}>
                  {t('tasks.in30')}
                </button>
                <button type="button" className={chip(quick === 'evening')} aria-pressed={quick === 'evening'} onClick={() => applyQuick('evening')}>
                  {q.eveningIsTomorrow ? t('tasks.eveningTomorrow') : t('tasks.evening')}
                </button>
              </>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('tasks.date')}>
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    setQuick(null);
                  }}
                />
              )}
            </Field>
            <Field label={t('tasks.time')}>
              {(p) => (
                <Input
                  {...p}
                  type="time"
                  value={time}
                  onChange={(e) => {
                    setTime(e.target.value);
                    setQuick(null);
                  }}
                />
              )}
            </Field>
          </div>
          {whenError ? (
            <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
              {whenError}
            </p>
          ) : (
            <p className="text-xs text-muted">{t('tasks.timezoneHint', { tz })}</p>
          )}
        </fieldset>

        {state === 'planned' && (
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-ink">{t('tasks.who')}</legend>
            <div className="flex flex-wrap gap-2">
              {people.map((m) => (
                <button key={m.user_id} type="button" className={chip(assignee === m.user_id)} aria-pressed={assignee === m.user_id} onClick={() => setAssignee(m.user_id)}>
                  {m.user_id === h.userId ? t('tasks.me') : firstName(m.user_id)}
                </button>
              ))}
              <button type="button" className={chip(assignee === null)} aria-pressed={assignee === null} onClick={() => setAssignee(null)}>
                {t('tasks.available')}
              </button>
            </div>
            {assignee === null && <p className="mt-1.5 text-xs text-muted">{t('tasks.availableHint')}</p>}
          </fieldset>
        )}

        {turn && (
          <Alert tone="info" icon={<Link2 className="h-4 w-4" />}>
            <p className="font-medium">
              {turn.assignee_id === (state === 'done' ? h.userId : assignee)
                ? t('tasks.linkQuestion', { title: turnTitle, day: formatDate(turn.due_date, h.intl, { weekday: 'short', day: 'numeric' }) })
                : t('tasks.linkQuestionOther', { name: firstName(turn.assignee_id), title: turnTitle, day: formatDate(turn.due_date, h.intl, { weekday: 'short', day: 'numeric' }) })}
            </p>
            <div className="mt-2">
              <Toggle
                checked={link}
                onChange={setLink}
                label={t('tasks.linkToggle')}
                description={turn.assignee_id !== (state === 'done' ? h.userId : assignee) && link ? t('tasks.linkFavor', { name: firstName(turn.assignee_id) }) : undefined}
              />
            </div>
          </Alert>
        )}

        {assigneeAway && (
          <Alert tone="warning" icon={<AlertTriangle className="h-4 w-4" />}>
            {assignee === h.userId ? t('tasks.youAway') : t('tasks.assigneeAway', { name: h.fullNameOf(assignee) })}
          </Alert>
        )}

        {conflicts.length > 0 && (
          <Alert tone="warning" icon={<AlertTriangle className="h-4 w-4" />}>
            {t('tasks.conflict', { list: conflicts.map((c) => `${c.title} (${formatTimeInZone(c.scheduled_at, h.intl, tz)})`).join(', ') })}
          </Alert>
        )}

        <details className="group rounded-xl border border-line px-3.5 py-2.5">
          <summary className="cursor-pointer text-sm font-medium text-muted">{t('tasks.more')}</summary>
          <div className="mt-3 space-y-4">
            <Field label={t('tasks.duration')} optional>
              {(p) => (
                <Select {...p} value={duration} onChange={(e) => setDuration(e.target.value)}>
                  <option value="">{t('tasks.durationNone')}</option>
                  {DURATIONS.map((d) => (
                    <option key={d} value={d}>
                      {t('tasks.minutes', { count: d })}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label={t('tasks.note')} optional>
              {(p) => <Textarea {...p} rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />}
            </Field>
            <div className="space-y-2">
              <p className="text-sm font-medium text-ink">{t('tasks.photo')}</p>
              <PhotoButtons onPick={(files) => setPhotos((cur) => [...cur, ...files].slice(0, 3))} disabled={photos.length >= 3} />
              <PendingPhotos files={photos} onRemove={(i) => setPhotos((cur) => cur.filter((_, j) => j !== i))} />
            </div>
          </div>
        </details>
      </form>
    </Sheet>
  );
}
