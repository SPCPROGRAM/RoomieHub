import { useEffect, useState } from 'react';
import { Pause, Pencil, Play, Plus, Repeat, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { MemberChips } from '@/components/shared/MemberChips';
import { MoneyInput } from '@/components/shared/MoneyInput';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/Feedback';
import { Field, Input, Select } from '@/components/ui/Field';
import { Sheet } from '@/components/ui/Sheet';
import { dateInZone, DEFAULT_TIMEZONE, formatDate } from '@/domain/dates';
import { formatAmountPlain, parseMoneyInput, upcomingOccurrences } from '@/domain/money';
import type { RecurringExpense, UUID } from '@/domain/types';
import type { Household } from '@/hooks/useHousehold';
import type { RecurringInput } from '@/services/repository';

/**
 * Recurring expenses (v0.7): a template that creates the same expense every month or week.
 * Editing it changes only the next ones; the expenses already created stay as they were.
 * The template is split equally (the simplest option; a single expense can still be split by hand).
 */
export function RecurringSection({ h }: { h: Household }) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<RecurringExpense | null>(null);
  const list = h.snap.recurring ?? [];

  const togglePause = (r: RecurringExpense) =>
    h.run((repo) => repo.updateRecurring(r.id, { paused: !r.paused }), { success: t(r.paused ? 'finances.recurring.resumed' : 'finances.recurring.paused') });

  const remove = async (r: RecurringExpense) => {
    if (await confirm({ title: t('common.delete'), message: t('finances.recurring.deleteConfirm'), danger: true, confirmLabel: t('common.delete') })) {
      await h.run((repo) => repo.deleteRecurring(r.id), { success: t('finances.deleted') });
    }
  };

  return (
    <Card>
      <CardHeader
        title={t('finances.recurring.title')}
        icon={<Repeat className="h-4.5 w-4.5" />}
        action={
          <Button size="sm" variant="soft" icon={<Plus className="h-4 w-4" />} disabled={!h.canWrite} onClick={() => { setEditing(null); setOpen(true); }}>
            {t('finances.recurring.new')}
          </Button>
        }
      />
      <CardBody>
        {list.length === 0 ? (
          <EmptyState compact icon={<Repeat className="h-5 w-5" />} title={t('finances.recurring.empty')} hint={t('finances.recurring.emptyHint')} />
        ) : (
          <ul className="divide-y divide-line">
            {list.map((r) => {
              const next = upcomingOccurrences(r, 3);
              return (
                <li key={r.id} className="flex flex-wrap items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">
                      {r.description}
                      {r.paused && <span className="ml-2 rounded-full bg-sunken px-2 py-0.5 text-xs font-medium text-muted">{t('finances.recurring.pausedBadge')}</span>}
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      {t(`finances.recurring.every.${r.frequency}`)} · {r.paid_by === h.userId ? t('finances.youPaid') : t('finances.paidByName', { name: h.nameOf(r.paid_by) })} · {t('finances.recurring.people', { count: r.participants.length })}
                    </p>
                    <p className="mt-0.5 text-xs text-subtle">
                      {next.length > 0 ? t('finances.recurring.next', { dates: next.map((d) => formatDate(d, h.intl)).join(', ') }) : t('finances.recurring.noNext')}
                    </p>
                  </div>
                  <span className="tabular font-semibold">{h.money(r.amount)}</span>
                  <div className="flex gap-0.5">
                    <Button variant="ghost" size="icon" className="h-11 w-11" disabled={!h.canWrite} onClick={() => void togglePause(r)} aria-label={t(r.paused ? 'finances.recurring.resume' : 'finances.recurring.pause')}>
                      {r.paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                    </Button>
                    <Button variant="ghost" size="icon" className="h-11 w-11" disabled={!h.canWrite} onClick={() => { setEditing(r); setOpen(true); }} aria-label={t('common.edit')}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-11 w-11 hover:text-rose-600" disabled={!h.canWrite} onClick={() => void remove(r)} aria-label={t('common.delete')}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-4 text-xs text-subtle">{t('finances.recurring.note')}</p>
      </CardBody>
      <RecurringFormSheet h={h} open={open} onClose={() => setOpen(false)} editing={editing} />
    </Card>
  );
}

function RecurringFormSheet({ h, open, onClose, editing }: { h: Household; open: boolean; onClose: () => void; editing: RecurringExpense | null }) {
  const { t } = useTranslation();
  const today = dateInZone(new Date(), h.snap.apartment.timezone ?? DEFAULT_TIMEZONE);
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [paidBy, setPaidBy] = useState<UUID>(h.userId);
  const [categoryId, setCategoryId] = useState('');
  const [frequency, setFrequency] = useState<RecurringExpense['frequency']>('monthly');
  const [anchor, setAnchor] = useState(today);
  const [participants, setParticipants] = useState<UUID[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDescription(editing?.description ?? '');
    setAmount(editing ? formatAmountPlain(editing.amount, h.intl) : '');
    setPaidBy(editing?.paid_by ?? h.userId);
    setCategoryId(editing?.category_id ?? '');
    setFrequency(editing?.frequency ?? 'monthly');
    setAnchor(editing?.anchor_on ?? today);
    setParticipants(editing?.participants ?? h.orderedMembers.map((m) => m.user_id));
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when it opens
  }, [open, editing]);

  const scheduleChanged = !editing || editing.anchor_on !== anchor || editing.frequency !== frequency;

  const save = async () => {
    const total = parseMoneyInput(amount);
    if (!description.trim()) return setError(t('finances.recurring.errors.description'));
    if (!total) return setError(t('finances.recurring.errors.amount'));
    if (participants.length === 0) return setError(t('finances.split.errors.participants_required'));
    // a new start date can't be in the past (the server says the same)
    if (editing && scheduleChanged && anchor < today) return setError(t('finances.recurring.errors.past'));
    setError(null);
    setSaving(true);
    const input: RecurringInput = {
      description: description.trim(),
      amount: total,
      paid_by: paidBy,
      category_id: categoryId || null,
      split_mode: 'equal',
      participants,
      weights: null,
      frequency,
      anchor_on: anchor,
    };
    const r = await h.run(
      async (repo) => {
        if (editing) await repo.updateRecurring(editing.id, scheduleChanged ? input : { ...input, anchor_on: undefined, frequency: undefined });
        else await repo.createRecurring(h.snap.apartment.id, input);
        return repo.generateRecurring(h.snap.apartment.id);
      },
      { success: t('finances.recurring.saved') },
    );
    setSaving(false);
    if (r.ok) onClose();
  };

  const members = h.snap.members.filter((m) => m.left_at === null);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={editing ? t('finances.recurring.edit') : t('finances.recurring.new')}
      description={t('finances.recurring.formHint')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void save()} loading={saving} disabled={!h.canWrite}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={t('finances.description')}>{(p) => <Input {...p} value={description} maxLength={120} onChange={(e) => setDescription(e.target.value)} />}</Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label={t('finances.amount')}>{(p) => <MoneyInput {...p} currency={h.snap.apartment.currency} locale={h.intl} value={amount} onChange={(e) => setAmount(e.target.value)} />}</Field>
          <Field label={t('finances.recurring.frequency')}>
            {(p) => (
              <Select {...p} value={frequency} onChange={(e) => setFrequency(e.target.value as RecurringExpense['frequency'])}>
                <option value="monthly">{t('finances.recurring.every.monthly')}</option>
                <option value="weekly">{t('finances.recurring.every.weekly')}</option>
              </Select>
            )}
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field label={t('finances.paidBy')}>
            {(p) => (
              <Select {...p} value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
                {members.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {h.fullNameOf(m.user_id)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('finances.recurring.startsOn')}>{(p) => <Input {...p} type="date" value={anchor} onChange={(e) => setAnchor(e.target.value)} />}</Field>
        </div>
        <Field label={t('common.category')} optional>
          {(p) => (
            <Select {...p} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">—</option>
              {h.categoriesOf('expense').map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('finances.splitBetween')}>{() => <MemberChips members={members} value={participants} onChange={setParticipants} labelOf={h.nameOf} />}</Field>
        <p className="text-xs text-subtle">
          {(() => {
            const next = upcomingOccurrences({ anchor_on: anchor, frequency, cycles: scheduleChanged ? 0 : (editing?.cycles ?? 0), paused: false }, 3);
            return t('finances.recurring.next', { dates: next.map((d) => formatDate(d, h.intl)).join(', ') });
          })()}
        </p>
        {error && (
          <p className="text-sm font-medium text-rose-600 dark:text-rose-400" role="alert">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}
