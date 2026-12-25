import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Camera, Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { MemberChips } from '@/components/shared/MemberChips';
import { MoneyInput } from '@/components/shared/MoneyInput';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Textarea } from '@/components/ui/Field';
import { Segmented } from '@/components/ui/Segmented';
import { Sheet } from '@/components/ui/Sheet';
import { Photo } from '@/features/maintenance/Photo';
import { compressImage } from '@/lib/image';
import { todayISO } from '@/domain/dates';
import { formatAmountPlain, PERCENT_SCALE, parseMoneyInput, parsePercentInput, splitProblem, splitWeighted, type SplitEntry } from '@/domain/money';
import { expenseSchema, type ExpenseValues } from '@/domain/schemas';
import type { Expense, SplitMode, UUID } from '@/domain/types';
import type { Household } from '@/hooks/useHousehold';

export interface ExpenseDraft {
  description?: string;
  amount?: number;
  maintenanceReportId?: UUID;
  categoryId?: UUID;
}

const MODES: SplitMode[] = ['equal', 'exact', 'percent', 'shares'];

/** What a person types for their part, in the units of the mode (pesos, %, parts). */
function parseWeight(mode: SplitMode, raw: string | undefined): number {
  const v = (raw ?? '').trim();
  if (mode === 'exact') return parseMoneyInput(v) ?? 0;
  if (mode === 'percent') return parsePercentInput(v) ?? 0;
  return /^\d{1,4}$/.test(v) ? Number(v) : 0;
}

function showWeight(mode: SplitMode, weight: number | null | undefined, intl: string): string {
  if (!weight) return mode === 'shares' ? '1' : '';
  if (mode === 'exact') return formatAmountPlain(weight, intl);
  if (mode === 'percent') return new Intl.NumberFormat(intl, { maximumFractionDigits: 2 }).format(weight / 100);
  return String(weight);
}

export function ExpenseFormSheet({ h, open, onClose, expense, draft }: { h: Household; open: boolean; onClose: () => void; expense: Expense | null; draft?: ExpenseDraft }) {
  const { t } = useTranslation();
  const { register, handleSubmit, reset, control, watch, formState } = useForm<ExpenseValues>({ resolver: zodResolver(expenseSchema) });
  // v0.7: how it is split and what each person was given (raw text, per mode)
  const [mode, setMode] = useState<SplitMode>('equal');
  const [weights, setWeights] = useState<Record<UUID, string>>({});
  const [receipt, setReceipt] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [splitError, setSplitError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const participants = expense ? h.snap.shares.filter((s) => s.expense_id === expense.id).map((s) => s.user_id) : h.orderedMembers.map((m) => m.user_id);
    const ordered = h.snap.members.map((m) => m.user_id).filter((id) => participants.includes(id));
    reset({
      description: expense?.description ?? draft?.description ?? '',
      amount: expense ? formatAmountPlain(expense.amount, h.intl) : draft?.amount ? formatAmountPlain(draft.amount, h.intl) : '',
      paidBy: expense?.paid_by ?? h.userId,
      spentOn: expense?.spent_on ?? todayISO(new Date(), h.tz),
      categoryId: expense?.category_id ?? draft?.categoryId ?? '',
      participants: ordered,
      notes: expense?.notes ?? '',
      maintenanceReportId: expense?.maintenance_report_id ?? draft?.maintenanceReportId ?? '',
    });
    const m = expense?.split_mode ?? 'equal';
    setMode(m);
    setWeights(expense ? Object.fromEntries(h.snap.shares.filter((s) => s.expense_id === expense.id).map((s) => [s.user_id, showWeight(m, s.weight, h.intl)])) : {});
    setReceipt(expense?.receipt_path ?? null);
    setSplitError(null);
  }, [open, expense, draft, reset, h.snap.shares, h.snap.members, h.orderedMembers, h.userId, h.intl, h.tz]);

  const amount = parseMoneyInput(watch('amount') ?? '');
  const participants = watch('participants') ?? [];
  const entries: SplitEntry[] = participants.map((userId) => ({ userId, weight: mode === 'equal' ? 1 : parseWeight(mode, weights[userId] ?? (mode === 'shares' ? '1' : '')) }));
  const problem = amount ? splitProblem(amount, mode, entries) : null;
  const preview = amount && participants.length > 0 && !problem ? splitWeighted(amount, mode, entries) : [];
  const entered = entries.reduce((sum, e) => sum + e.weight, 0);
  // what is missing or left over, in words ("faltan $ 20.000", "sobran 10 %")
  const gap = mode === 'exact' && amount ? amount - entered : mode === 'percent' ? PERCENT_SCALE - entered : 0;
  const gapText = gap === 0 ? null : mode === 'exact' ? h.money(Math.abs(gap)) : `${new Intl.NumberFormat(h.intl, { maximumFractionDigits: 2 }).format(Math.abs(gap) / 100)} %`;

  const pickReceipt = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    const r = await h.run(async (repo) => repo.uploadPhoto(h.snap.apartment.id, 'receipts', await compressImage(file)), { silent: false });
    if (r.ok) setReceipt(r.value);
    setUploading(false);
  };
  // members who left still appear when editing an old expense they were part of
  const selectable = expense ? h.snap.members.filter((m) => m.left_at === null || participants.includes(m.user_id) || m.user_id === expense.paid_by) : h.orderedMembers;

  const onSubmit = handleSubmit(async (v) => {
    const total = parseMoneyInput(v.amount)!;
    const ws = v.participants.map((id) => parseWeight(mode, weights[id] ?? (mode === 'shares' ? '1' : '')));
    const bad = splitProblem(total, mode, v.participants.map((userId, i) => ({ userId, weight: mode === 'equal' ? 1 : ws[i]! })));
    if (bad) return setSplitError(t(`finances.split.errors.${bad}`));
    setSplitError(null);
    const input = {
      split_mode: mode,
      weights: mode === 'equal' ? null : ws,
      receipt_path: receipt,
      description: v.description.trim(),
      amount: parseMoneyInput(v.amount)!,
      paid_by: v.paidBy,
      spent_on: v.spentOn,
      category_id: v.categoryId || null,
      participants: v.participants,
      notes: v.notes.trim() || null,
      maintenance_report_id: v.maintenanceReportId || null,
    };
    // resolves only after the server confirmed; nothing is shown as saved before that
    const r = await h.run<unknown>((repo) => (expense ? repo.updateExpense(expense.id, input) : repo.createExpense(h.snap.apartment.id, input)), { success: t('finances.saved') });
    if (r.ok) onClose();
  });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={expense ? t('finances.editExpense') : t('finances.newExpense')}
      footer={
        <>
          {formState.isSubmitting && <span className="mr-auto self-center text-xs text-muted">{t('finances.pendingConfirmation')}</span>}
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="expense-form" loading={formState.isSubmitting} disabled={!h.canWrite}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form id="expense-form" onSubmit={onSubmit} noValidate className="space-y-4">
        <Field label={t('finances.description')} error={formState.errors.description?.message}>
          {(p) => <Input {...p} placeholder={t('finances.descriptionPlaceholder')} {...register('description')} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('finances.amount')} hint={t('finances.amountHint')} error={formState.errors.amount?.message}>
            {(p) => <MoneyInput {...p} currency={h.snap.apartment.currency} locale={h.intl} {...register('amount')} />}
          </Field>
          <Field label={t('finances.spentOn')} error={formState.errors.spentOn?.message}>
            {(p) => <Input {...p} type="date" {...register('spentOn')} />}
          </Field>
          <Field label={t('finances.paidBy')} error={formState.errors.paidBy?.message}>
            {(p) => (
              <Select {...p} {...register('paidBy')}>
                {selectable.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {h.fullNameOf(m.user_id)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('common.category')}>
            {(p) => (
              <Select {...p} {...register('categoryId')}>
                <option value="">{t('common.noCategory')}</option>
                {h.categoriesOf('expense').map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <Field label={t('finances.splitBetween')} error={formState.errors.participants?.message}>
          {() => (
            <Controller
              control={control}
              name="participants"
              render={({ field }) => <MemberChips members={selectable} value={field.value ?? []} onChange={field.onChange} labelOf={h.nameOf} invalid={Boolean(formState.errors.participants)} />}
            />
          )}
        </Field>
        <Segmented label={t('finances.split.label')} value={mode} onChange={setMode} options={MODES.map((m) => ({ value: m, label: t(`finances.split.modes.${m}`) }))} />
        {mode !== 'equal' && participants.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs text-muted">{t(`finances.split.hints.${mode}`)}</p>
            {participants.map((id) => (
              <label key={id} className="flex items-center gap-3">
                <span className="min-w-0 flex-1 truncate text-sm">{h.fullNameOf(id)}</span>
                <span className="relative w-36">
                  <Input
                    inputMode={mode === 'percent' ? 'decimal' : 'numeric'}
                    aria-label={t('finances.split.valueFor', { name: h.fullNameOf(id) })}
                    value={weights[id] ?? (mode === 'shares' ? '1' : '')}
                    onChange={(e) => setWeights((w) => ({ ...w, [id]: e.target.value }))}
                    className="tabular pr-12 text-right"
                  />
                  <span className="pointer-events-none absolute inset-y-0 right-3 grid place-items-center text-xs text-muted" aria-hidden>
                    {mode === 'exact' ? h.snap.apartment.currency : mode === 'percent' ? '%' : t('finances.split.parts')}
                  </span>
                </span>
              </label>
            ))}
            {gapText && (
              <p className="text-sm font-medium text-amber-700 dark:text-amber-300" role="status">
                {t(gap > 0 ? 'finances.split.missing' : 'finances.split.over', { amount: gapText })}
              </p>
            )}
          </div>
        )}
        {splitError && (
          <p className="text-sm font-medium text-rose-600 dark:text-rose-400" role="alert">
            {splitError}
          </p>
        )}
        {preview.length > 0 && (
          <div className="rounded-xl bg-sunken px-4 py-3">
            <ul className="space-y-1 text-sm">
              {preview.map((s) => (
                <li key={s.userId} className="flex justify-between">
                  <span className="text-muted">{t('finances.shareOf', { name: h.nameOf(s.userId) })}</span>
                  <span className="tabular font-medium">{h.money(s.amount)}</span>
                </li>
              ))}
            </ul>
            {mode !== 'exact' && preview.reduce((s, p) => s + p.amount, 0) === amount && amount! % participants.length !== 0 && (
              <p className="mt-2 flex gap-1.5 text-xs text-subtle">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                {t('finances.residueNote')}
              </p>
            )}
          </div>
        )}
        {h.snap.reports.length > 0 && (
          <Field label={t('finances.linkedReport')} optional>
            {(p) => (
              <Select {...p} {...register('maintenanceReportId')}>
                <option value="">{t('common.none')}</option>
                {h.snap.reports.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <Field label={t('common.notes')} optional error={formState.errors.notes?.message}>
          {(p) => <Textarea {...p} {...register('notes')} />}
        </Field>
        <div>
          <p className="mb-2 text-sm font-medium">
            {t('finances.receipt')} <span className="font-normal text-muted">· {t('common.optional')}</span>
          </p>
          {receipt ? (
            <div className="w-28">
              <Photo path={receipt} canRemove={h.canWrite} onRemove={() => setReceipt(null)} />
            </div>
          ) : (
            <label className="pressable inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-line px-4 text-sm font-medium text-muted hover:bg-sunken">
              <Camera className="h-4 w-4" aria-hidden />
              {uploading ? t('common.loading') : t('finances.addReceipt')}
              <input type="file" accept="image/*" className="sr-only" disabled={!h.canWrite || uploading} onChange={(e) => void pickReceipt(e.target.files?.[0])} />
            </label>
          )}
        </div>
      </form>
    </Sheet>
  );
}
