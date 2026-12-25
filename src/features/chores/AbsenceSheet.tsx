import { useEffect, useState } from 'react';
import { Plane } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/Field';
import { Sheet } from '@/components/ui/Sheet';
import { addDays, todayISO } from '@/domain/dates';
import type { Household } from '@/hooks/useHousehold';
import { cn } from '@/lib/cn';
import { useToast } from '@/providers/ToastProvider';
import { applyAbsences, previewAbsence } from './choreActions';

/** Saturday–Sunday of this week (or just Sunday if it is already Sunday). */
function thisWeekend(today: string): [string, string] {
  const isoDay = ((new Date(`${today}T12:00:00`).getDay() + 6) % 7) + 1; // 1 = Monday
  const saturday = isoDay <= 6 ? addDays(today, 6 - isoDay) : today;
  return [saturday, addDays(today, 7 - isoDay)];
}

export function AbsenceSheet({ h, open, onClose }: { h: Household; open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const today = todayISO(new Date(), h.tz);
  const [userId, setUserId] = useState(h.userId);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(addDays(today, 6));
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setUserId(h.userId);
    setFrom(today);
    setTo(addDays(today, 6));
    setNote('');
  }, [open, h.userId, today]);

  const invalid = !from || !to || to < from;
  const moving = invalid ? 0 : previewAbsence(h, { user_id: userId, starts_on: from, ends_on: to });
  const presets: { key: string; range: [string, string] }[] = [
    { key: 'weekend', range: thisWeekend(today) },
    { key: 'week', range: [today, addDays(today, 6)] },
    { key: 'twoWeeks', range: [today, addDays(today, 13)] },
  ];

  const save = async () => {
    if (invalid) return;
    setSaving(true);
    let moved = 0;
    const r = await h.run(async (repo) => {
      const created = await repo.addAbsence(h.snap.apartment.id, { user_id: userId, starts_on: from, ends_on: to, note: note.trim() || null });
      moved = await applyAbsences(repo, h, [...(h.snap.absences ?? []), created]);
    });
    setSaving(false);
    if (r.ok) {
      toast.success(moved > 0 ? t('away.saved', { count: moved }) : t('away.savedNone'));
      onClose();
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('away.title')}
      description={t('away.sheetDescription')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button icon={<Plane className="h-4 w-4" />} loading={saving} disabled={!h.canWrite || invalid} onClick={() => void save()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {h.isAdmin && h.activeMembers.length > 1 && (
          <Field label={t('away.who')}>
            {(p) => (
              <Select {...p} value={userId} onChange={(e) => setUserId(e.target.value)}>
                {h.orderedMembers.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {h.fullNameOf(m.user_id)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <div className="flex flex-wrap gap-2">
          {presets.map(({ key, range }) => {
            const on = from === range[0] && to === range[1];
            return (
              <button
                key={key}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  setFrom(range[0]);
                  setTo(range[1]);
                }}
                className={cn('pressable rounded-full border px-3 py-1.5 text-xs font-medium', on ? 'border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-500/10 dark:text-brand-200' : 'border-line text-muted hover:bg-sunken')}
              >
                {t(`away.presets.${key}`)}
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('away.from')}>{(p) => <Input {...p} type="date" value={from} min={today} onChange={(e) => setFrom(e.target.value)} />}</Field>
          <Field label={t('away.to')} error={invalid && from && to ? t('away.invalidRange') : undefined}>
            {(p) => <Input {...p} type="date" value={to} min={from || today} onChange={(e) => setTo(e.target.value)} />}
          </Field>
        </div>
        <Field label={t('away.note')} optional>
          {(p) => <Input {...p} value={note} maxLength={120} placeholder={t('away.notePlaceholder')} onChange={(e) => setNote(e.target.value)} />}
        </Field>
        {!invalid && (
          <p className={cn('rounded-xl px-4 py-3 text-sm', moving > 0 ? 'bg-sky-50 text-sky-900 dark:bg-sky-500/10 dark:text-sky-200' : 'bg-sunken text-muted')}>
            {moving > 0 ? t('away.preview', { count: moving }) : t('away.previewNone')}
          </p>
        )}
      </div>
    </Sheet>
  );
}
