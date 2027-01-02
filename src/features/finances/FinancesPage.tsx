import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ArrowRight, Check, Clock, HandCoins, Paperclip, Pencil, Plus, Receipt, Search, Trash2, Wallet, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/components/layout/PageHeader';
import { CategoryTag } from '@/components/shared/CategoryTag';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/Feedback';
import { Input, Select } from '@/components/ui/Field';
import { Segmented } from '@/components/ui/Segmented';
import { formatDate, monthKey, todayISO } from '@/domain/dates';
import { balanceSummary, computeBalances, suggestSettlements, type Transfer } from '@/domain/money';
import { expensesInMonth } from '@/domain/stats';
import type { Expense } from '@/domain/types';
import { useHousehold } from '@/hooks/useHousehold';
import { cn } from '@/lib/cn';
import { BudgetBars } from './BudgetBars';
import { ExpenseFormSheet, type ExpenseDraft } from './ExpenseFormSheet';
import { MonthExport } from './MonthExport';
import { RecurringSection } from './RecurringSection';
import { SettlementFormSheet } from './SettlementFormSheet';

type Tab = 'expenses' | 'balances' | 'settlements' | 'recurring';
type Sort = 'amount' | 'name';

function monthLabel(month: string, intl: string) {
  return new Intl.DateTimeFormat(intl, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));
}

export default function FinancesPage() {
  const { t } = useTranslation();
  const h = useHousehold();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>('expenses');
  const [month, setMonth] = useState(() => monthKey(todayISO(new Date(), h.tz)));
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [draft, setDraft] = useState<ExpenseDraft | undefined>();
  const [settleOpen, setSettleOpen] = useState(false);
  const [suggestion, setSuggestion] = useState<Transfer | null>(null);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('amount');

  // deep links: /finances?new=1 (PWA shortcut) and ?report=<id>&amount=… from repairs
  useEffect(() => {
    if (params.get('new') === '1' || params.get('report')) {
      const report = params.get('report');
      setDraft(report ? { maintenanceReportId: report, description: h.snap.reports.find((r) => r.id === report)?.title, categoryId: h.categoriesOf('expense').find((c) => /repar|repair/i.test(c.name))?.id } : undefined);
      setEditing(null);
      setExpenseOpen(true);
      setParams({}, { replace: true });
    }
  }, [params, setParams, h.snap.reports, h]);

  const balances = useMemo(
    () => computeBalances(h.snap.members.map((m) => m.user_id), h.snap.expenses, h.snap.shares, h.snap.settlements),
    [h.snap.members, h.snap.expenses, h.snap.shares, h.snap.settlements],
  );
  const transfers = useMemo(() => suggestSettlements(balances), [balances]);
  const months = useMemo(() => {
    const set = new Set(h.snap.expenses.map((e) => monthKey(e.spent_on)));
    set.add(monthKey(todayISO(new Date(), h.tz)));
    return [...set].sort().reverse();
  }, [h.snap.expenses, h.tz]);
  const shown = month === 'all' ? h.snap.expenses : expensesInMonth(h.snap.expenses, month);
  const shownIds = new Set(shown.map((e) => e.id));
  const monthTotal = shown.reduce((s, e) => s + e.amount, 0);
  const myShare = h.snap.shares.filter((s) => s.user_id === h.userId && shownIds.has(s.expense_id)).reduce((s, x) => s + x.amount, 0);
  const myPaid = shown.filter((e) => e.paid_by === h.userId).reduce((s, e) => s + e.amount, 0);
  const myBalance = balances.get(h.userId) ?? 0;
  const mine = balanceSummary(myBalance);
  // payments someone says they made to me, waiting for me to confirm (v0.7)
  const toConfirm = h.snap.settlements.filter((s) => s.status === 'pending' && s.to_user === h.userId).length;
  const respond = (id: string, accept: boolean) =>
    h.run((repo) => repo.respondSettlement(id, accept), { success: t(accept ? 'finances.pending.accepted' : 'finances.pending.rejected') });
  const needle = query.trim().toLocaleLowerCase();
  const balanceRows = h.snap.members
    .filter((m) => m.left_at === null || (balances.get(m.user_id) ?? 0) !== 0)
    .filter((m) => !needle || h.fullNameOf(m.user_id).toLocaleLowerCase().includes(needle))
    .sort((a, b) =>
      sort === 'amount'
        ? Math.abs(balances.get(b.user_id) ?? 0) - Math.abs(balances.get(a.user_id) ?? 0) || h.fullNameOf(a.user_id).localeCompare(h.fullNameOf(b.user_id))
        : h.fullNameOf(a.user_id).localeCompare(h.fullNameOf(b.user_id)),
    );

  // Pairwise breakdown against each active roomie (derived from simplified transfers)
  const peerBalances = useMemo(() => {
    const others = h.activeMembers.filter((m) => m.user_id !== h.userId);
    return others.map((m) => {
      const incoming = transfers.find((tr) => tr.from === m.user_id && tr.to === h.userId)?.amount ?? 0;
      const outgoing = transfers.find((tr) => tr.from === h.userId && tr.to === m.user_id)?.amount ?? 0;
      return {
        userId: m.user_id,
        name: h.fullNameOf(m.user_id).replace(/\s*\(.*\)$/, '').split(' ')[0] ?? '',
        net: incoming - outgoing,
      };
    });
  }, [h, transfers]);

  const openNew = () => {
    setEditing(null);
    setDraft(undefined);
    setExpenseOpen(true);
  };

  const removeExpense = async (e: Expense) => {
    if (await confirm({ title: t('common.delete'), message: t('finances.deleteConfirm'), danger: true, confirmLabel: t('common.delete') })) {
      await h.run((repo) => repo.deleteExpense(e.id), { success: t('finances.deleted') });
    }
  };

  return (
    <>
      <PageHeader
        title={t('finances.title')}
        subtitle={t('finances.subtitle')}
        actions={
          <>
            <Button variant="secondary" icon={<HandCoins className="h-4 w-4" />} disabled={!h.canWrite} onClick={() => { setSuggestion(null); setSettleOpen(true); }}>
              {t('finances.newSettlement')}
            </Button>
            <Button icon={<Plus className="h-4 w-4" />} disabled={!h.canWrite} onClick={openNew}>
              {t('finances.newExpense')}
            </Button>
          </>
        }
      />

      {/* Calm Balance General hero card + compact month stats */}
      <div className="mb-6 grid gap-3 lg:grid-cols-[1.35fr_1fr]">
        <Card className="p-5">
          <p className="text-xs font-medium text-muted">{t('finances.generalBalance')}</p>
          <p
            className={cn(
              'tabular mt-1 text-2xl font-bold tracking-tight sm:text-3xl',
              myBalance > 0 && 'text-sage-700 dark:text-sage-300',
              myBalance < 0 && 'text-terra-600 dark:text-terra-300',
            )}
          >
            {myBalance > 0
              ? t('dashboard.owedAmount', { amount: h.money(myBalance) })
              : myBalance < 0
                ? t('dashboard.oweAmount', { amount: h.money(Math.abs(myBalance)) })
                : t('dashboard.settled')}
          </p>
          {peerBalances.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
              {peerBalances.map((p, idx) => (
                <span key={p.userId} className="inline-flex items-center gap-1.5">
                  {idx > 0 && <span aria-hidden className="text-line">·</span>}
                  <span className={cn('tabular', p.net !== 0 && 'font-semibold text-ink')}>
                    {p.net > 0
                      ? t('finances.owesYouInline', { name: p.name, amount: h.money(p.net) })
                      : p.net < 0
                        ? t('finances.youOweInline', { name: p.name, amount: h.money(Math.abs(p.net)) })
                        : t('finances.evenWithInline', { name: p.name })}
                  </span>
                </span>
              ))}
            </div>
          )}
          <Button
            variant="secondary"
            block
            className="mt-4"
            disabled={!h.canWrite}
            onClick={() => {
              setSuggestion(transfers.find((tr) => tr.from === h.userId || tr.to === h.userId) ?? null);
              setSettleOpen(true);
            }}
          >
            {t('finances.settleAccounts')}
          </Button>
        </Card>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-1">
          <Card className="p-4">
            <p className="text-xs font-medium text-muted">{month === 'all' ? t('common.total') : t('finances.monthTotal')}</p>
            <p className="tabular mt-1 text-xl font-bold tracking-tight sm:text-2xl">{h.money(monthTotal)}</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs font-medium text-muted">{t('finances.yourShare')}</p>
            <p className="tabular mt-1 text-xl font-bold tracking-tight sm:text-2xl">{h.money(myShare)}</p>
            <p className="tabular mt-0.5 text-xs text-subtle">
              {t('finances.youPaid')}: {h.money(myPaid)}
            </p>
          </Card>
        </div>
      </div>

      <Segmented
        label={t('finances.title')}
        value={tab}
        onChange={setTab}
        className="mb-5"
        options={[
          { value: 'expenses', label: t('finances.expenses') },
          { value: 'balances', label: t('finances.balances') },
          { value: 'settlements', label: t('finances.settlements'), count: toConfirm || h.snap.settlements.length },
          { value: 'recurring', label: t('finances.recurring.tab'), count: h.snap.recurring?.length ?? 0 },
        ]}
      />

      {tab === 'expenses' && (
        <Card>
          <CardHeader
            title={month === 'all' ? t('finances.allMonths') : t('finances.monthOf', { month: monthLabel(month, h.intl) })}
            action={
              <div className="flex flex-wrap items-center justify-end gap-1">
              <MonthExport h={h} expenses={shown} title={month === 'all' ? t('finances.allMonths') : monthLabel(month, h.intl)} fileKey={month} balances={balances} />
              <div className="w-52">
                <Select value={month} onChange={(e) => setMonth(e.target.value)} aria-label={t('finances.filterMonth')} className="h-9 text-sm">
                  <option value="all">{t('finances.allMonths')}</option>
                  {months.map((m) => (
                    <option key={m} value={m}>
                      {monthLabel(m, h.intl)}
                    </option>
                  ))}
                </Select>
              </div>
              </div>
            }
          />
          <CardBody>
            {month !== 'all' && <BudgetBars h={h} expenses={shown} />}
            {shown.length === 0 ? (
              <EmptyState
                icon={<Receipt className="h-6 w-6" />}
                title={t('finances.empty')}
                hint={t('finances.emptyHint')}
                action={
                  <Button icon={<Plus className="h-4 w-4" />} onClick={openNew} disabled={!h.canWrite}>
                    {t('finances.newExpense')}
                  </Button>
                }
              />
            ) : (
              <ul className="divide-y divide-line">
                {shown.map((e) => {
                  const payer = h.memberById.get(e.paid_by);
                  const cat = e.category_id ? h.categoryById.get(e.category_id) : null;
                  const expShares = h.snap.shares.filter((s) => s.expense_id === e.id);
                  const myPart = expShares.find((s) => s.user_id === h.userId)?.amount;
                  const splitCount = expShares.length;
                  return (
                    <li key={e.id} className="group flex items-center gap-3 py-3.5">
                      <span
                        className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200"
                        style={cat?.color ? { backgroundColor: `${cat.color}20`, color: cat.color } : undefined}
                        aria-hidden
                      >
                        <Receipt className="h-4.5 w-4.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-ink">{e.description}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted">
                          <span className="inline-flex items-center gap-1">
                            {payer && <Avatar name={payer.profile.display_name} color={payer.profile.avatar_color} size="xs" />}
                            {e.paid_by === h.userId ? t('finances.youPaid') : t('finances.paidByName', { name: h.nameOf(e.paid_by) })}
                          </span>
                          <span>{formatDate(e.spent_on, h.intl)}</span>
                          <CategoryTag category={cat} />
                          {e.split_mode !== 'equal' && <span>{t(`finances.split.modes.${e.split_mode}`)}</span>}
                          {e.receipt_path && (
                            <span className="inline-flex items-center gap-1">
                              <Paperclip className="h-3 w-3" aria-hidden />
                              {t('finances.receipt')}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="tabular font-bold text-ink">{h.money(e.amount)}</p>
                        {splitCount > 1 && (
                          <p className="tabular text-[11px] text-subtle">
                            {t('finances.splitAmong', { count: splitCount })}
                            {myPart !== undefined ? ` · ${t('finances.eachAmount', { amount: h.money(myPart) })}` : ''}
                          </p>
                        )}
                      </div>
                      <div className="flex gap-0.5 sm:opacity-0 sm:transition-opacity sm:group-hover:opacity-100 sm:focus-within:opacity-100">
                        <Button variant="ghost" size="icon" className="h-8 w-8" disabled={!h.canWrite} onClick={() => { setEditing(e); setDraft(undefined); setExpenseOpen(true); }} aria-label={t('common.edit')}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-8 w-8 hover:text-rose-600" disabled={!h.canWrite} onClick={() => void removeExpense(e)} aria-label={t('common.delete')}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardBody>
        </Card>
      )}

      {tab === 'balances' && (
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="grid grid-cols-2 gap-3 lg:col-span-2">
            <Card className="p-4">
              <p className="text-xs font-medium text-muted">{t('dashboard.youOwe')}</p>
              <p className={cn('tabular mt-1 text-xl font-semibold', mine.owe > 0 && 'text-rose-600 dark:text-rose-400')}>{h.money(mine.owe)}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs font-medium text-muted">{t('dashboard.owedToYou')}</p>
              <p className={cn('tabular mt-1 text-xl font-semibold', mine.owed > 0 && 'text-emerald-600 dark:text-emerald-400')}>{h.money(mine.owed)}</p>
            </Card>
          </div>
          <Card>
            <CardHeader title={t('finances.balances')} icon={<Wallet className="h-4.5 w-4.5" />} />
            <CardBody>
              {h.snap.members.length > 5 && (
                <div className="mb-4 flex gap-2">
                  <div className="relative min-w-0 flex-1">
                    <Search className="pointer-events-none absolute inset-y-0 left-3 my-auto h-4 w-4 text-subtle" aria-hidden />
                    <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('finances.searchName')} aria-label={t('finances.searchName')} className="pl-9" />
                  </div>
                  <Select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label={t('finances.sortBy')} className="w-36">
                    <option value="amount">{t('finances.sort.amount')}</option>
                    <option value="name">{t('finances.sort.name')}</option>
                  </Select>
                </div>
              )}
              {balanceRows.length === 0 && <p className="text-sm text-muted">{t('finances.noMatch')}</p>}
              <ul className="space-y-3">
                {balanceRows
                  .map((m) => {
                    const b = balances.get(m.user_id) ?? 0;
                    return (
                      <li key={m.user_id} className="flex items-center gap-3">
                        <Avatar name={m.profile.display_name} color={m.profile.avatar_color} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{h.fullNameOf(m.user_id)}</span>
                          <span className="text-xs text-muted">{b > 0 ? t('finances.balancePositive') : b < 0 ? t('finances.balanceNegative') : t('finances.balanceZero')}</span>
                        </span>
                        <span className={cn('tabular font-semibold', b > 0 && 'text-emerald-600 dark:text-emerald-400', b < 0 && 'text-rose-600 dark:text-rose-400')}>
                          {b > 0 ? '+' : b < 0 ? '−' : ''}
                          {h.money(Math.abs(b))}
                        </span>
                      </li>
                    );
                  })}
              </ul>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={t('finances.suggested')} icon={<HandCoins className="h-4.5 w-4.5" />} />
            <CardBody>
              {transfers.length === 0 ? (
                <EmptyState compact icon={<HandCoins className="h-5 w-5" />} title={t('finances.allSettled')} />
              ) : (
                <ul className="space-y-2">
                  {transfers.map((tr) => (
                    <li key={`${tr.from}-${tr.to}`} className="flex items-center gap-3 rounded-xl border border-line px-3 py-3">
                      <span className="min-w-0 flex-1 text-sm">
                        <span className="flex items-center gap-1.5 font-medium">
                          {h.nameOf(tr.from)} <ArrowRight className="h-3.5 w-3.5 text-subtle" aria-hidden /> {h.nameOf(tr.to)}
                        </span>
                        <span className="tabular text-muted">{h.money(tr.amount)}</span>
                      </span>
                      <Button size="sm" variant="soft" disabled={!h.canWrite} onClick={() => { setSuggestion(tr); setSettleOpen(true); }}>
                        {t('finances.registerSuggestion')}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-4 text-xs text-subtle">{t('finances.settlementNote')}</p>
            </CardBody>
          </Card>
        </div>
      )}

      {tab === 'recurring' && <RecurringSection h={h} />}

      {tab === 'settlements' && (
        <Card>
          <CardBody>
            {toConfirm > 0 && <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">{t('finances.pending.toConfirm', { count: toConfirm })}</p>}
            {h.snap.settlements.length === 0 ? (
              <EmptyState compact icon={<HandCoins className="h-5 w-5" />} title={t('finances.noSettlements')} />
            ) : (
              <ul className="divide-y divide-line">
                {h.snap.settlements.map((s) => (
                  <li key={s.id} className="flex items-center gap-3 py-3">
                    <span className="grid h-9 w-9 place-items-center rounded-full bg-sunken text-muted">
                      <HandCoins className="h-4 w-4" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 text-sm font-medium">
                        {h.nameOf(s.from_user)} <ArrowRight className="h-3.5 w-3.5 text-subtle" aria-hidden /> {h.nameOf(s.to_user)}
                      </p>
                      <p className="text-xs text-muted">
                        {formatDate(s.settled_on, h.intl, { dateStyle: 'medium' })}
                        {s.note && ` · ${s.note}`}
                      </p>
                    </div>
                    <span className="tabular font-semibold">{h.money(s.amount)}</span>
                    {s.status === 'pending' && s.to_user !== h.userId && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                        <Clock className="h-3 w-3" aria-hidden />
                        {t('finances.pending.badge')}
                      </span>
                    )}
                    {s.status === 'rejected' && <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-medium text-rose-800 dark:bg-rose-500/15 dark:text-rose-300">{t('finances.pending.rejectedBadge')}</span>}
                    {s.status === 'pending' && s.to_user === h.userId && (
                      <span className="flex gap-1">
                        <Button size="sm" variant="soft" icon={<Check className="h-4 w-4" />} disabled={!h.canWrite} onClick={() => void respond(s.id, true)}>
                          {t('finances.pending.accept')}
                        </Button>
                        <Button size="sm" variant="ghost" icon={<X className="h-4 w-4" />} disabled={!h.canWrite} onClick={() => void respond(s.id, false)}>
                          {t('finances.pending.reject')}
                        </Button>
                      </span>
                    )}
                    {s.created_by === h.userId && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 hover:text-rose-600"
                        disabled={!h.canWrite}
                        aria-label={t('common.delete')}
                        onClick={async () => {
                          if (await confirm({ title: t('common.delete'), message: t('finances.deleteSettlementConfirm'), danger: true, confirmLabel: t('common.delete') })) {
                            await h.run((repo) => repo.deleteSettlement(s.id), { success: t('finances.deleted') });
                          }
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      )}

      <ExpenseFormSheet h={h} open={expenseOpen} onClose={() => setExpenseOpen(false)} expense={editing} draft={draft} />
      <SettlementFormSheet h={h} open={settleOpen} onClose={() => setSettleOpen(false)} suggestion={suggestion} />
    </>
  );
}
