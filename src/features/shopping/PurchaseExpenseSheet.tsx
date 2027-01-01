import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MemberChips } from '@/components/shared/MemberChips';
import { MoneyInput } from '@/components/shared/MoneyInput';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/Field';
import { Sheet } from '@/components/ui/Sheet';
import { formatAmountPlain, parseMoneyInput } from '@/domain/money';
import { convertible, expenseParticipants } from '@/domain/shopping';
import type { UUID } from '@/domain/types';
import type { Household } from '@/hooks/useHousehold';

const DAY = 24 * 60 * 60 * 1000;

/**
 * Purchases → one expense (v0.7), only while Finanzas is on. Starts with what I bought in the last
 * day; each purchase can go into one expense only, so nothing is counted twice.
 */
export function PurchaseExpenseSheet({ h, open, onClose }: { h: Household; open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const items = useMemo(() => convertible(h.snap.shopping).sort((a, b) => (b.purchased_at ?? '').localeCompare(a.purchased_at ?? '')), [h.snap.shopping]);
  const [selected, setSelected] = useState<Set<UUID>>(new Set());
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [participants, setParticipants] = useState<UUID[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const active = h.snap.members.filter((m) => m.left_at === null);

  const pick = (ids: Set<UUID>) => {
    setSelected(ids);
    const chosen = items.filter((i) => ids.has(i.id));
    const estimate = chosen.reduce((s, i) => s + (i.estimated_price ?? 0), 0);
    setAmount(estimate ? formatAmountPlain(estimate, h.intl) : '');
    setParticipants(expenseParticipants(chosen, active.map((m) => m.user_id)));
  };

  useEffect(() => {
    if (!open) return;
    const since = Date.now() - DAY;
    const mine = items.filter((i) => i.purchased_by === h.userId && i.purchased_at && Date.parse(i.purchased_at) >= since);
    pick(new Set((mine.length ? mine : items.filter((i) => i.purchased_by === h.userId)).map((i) => i.id)));
    setDescription(t('shopping.toExpense.defaultName'));
    setCategoryId(h.categoriesOf('expense').find((c) => /mercado|comida|food|grocer/i.test(c.name))?.id ?? '');
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when it opens
  }, [open]);

  const save = async () => {
    const total = parseMoneyInput(amount);
    if (selected.size === 0) return setError(t('errors.invalid_items'));
    if (!total) return setError(t('finances.recurring.errors.amount'));
    if (participants.length === 0) return setError(t('finances.split.errors.participants_required'));
    setError(null);
    setSaving(true);
    const r = await h.run(
      (repo) =>
        repo.shoppingToExpense(h.snap.apartment.id, {
          items: [...selected],
          description: description.trim() || t('shopping.toExpense.defaultName'),
          amount: total,
          paid_by: h.userId,
          participants,
          category_id: categoryId || null,
        }),
      { success: t('shopping.toExpense.done') },
    );
    setSaving(false);
    if (r.ok) onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('shopping.toExpense.title')}
      description={t('shopping.toExpense.hint')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void save()} loading={saving} disabled={!h.canWrite || selected.size === 0}>
            {t('shopping.toExpense.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <fieldset>
          <legend className="mb-2 text-sm font-medium">{t('shopping.toExpense.which', { count: selected.size })}</legend>
          <ul className="max-h-56 space-y-1 overflow-y-auto rounded-xl border border-line p-2">
            {items.map((i) => (
              <li key={i.id}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-sunken">
                  <input
                    type="checkbox"
                    className="h-5 w-5 accent-(--accent)"
                    checked={selected.has(i.id)}
                    onChange={(e) => {
                      const next = new Set(selected);
                      if (e.target.checked) next.add(i.id);
                      else next.delete(i.id);
                      pick(next);
                    }}
                  />
                  <span className="min-w-0 flex-1 truncate text-sm">{i.name}</span>
                  <span className="text-xs text-muted">{h.nameOf(i.purchased_by)}</span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
        <Field label={t('finances.description')}>{(p) => <Input {...p} value={description} maxLength={120} onChange={(e) => setDescription(e.target.value)} />}</Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label={t('shopping.toExpense.amount')}>{(p) => <MoneyInput {...p} currency={h.snap.apartment.currency} locale={h.intl} value={amount} onChange={(e) => setAmount(e.target.value)} />}</Field>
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
        </div>
        <Field label={t('finances.splitBetween')}>{() => <MemberChips members={active} value={participants} onChange={setParticipants} labelOf={h.nameOf} />}</Field>
        <p className="text-xs text-subtle">{t('shopping.toExpense.paidByYou')}</p>
        {error && (
          <p className="text-sm font-medium text-rose-600 dark:text-rose-400" role="alert">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}
