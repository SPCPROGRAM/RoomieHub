import { useTranslation } from 'react-i18next';
import { ExportButtons } from '@/components/shared/ExportButtons';
import { formatDate } from '@/domain/dates';
import { expenseExportRows, suggestSettlements, type Transfer } from '@/domain/money';
import type { Expense } from '@/domain/types';
import type { Household } from '@/hooks/useHousehold';

/**
 * Export the month (v0.7): a CSV for Excel/Sheets and a printable page that the phone saves as PDF
 * ("Guardar como PDF" in the print dialog). Both say who paid, who owes and how much.
 */
export function MonthExport({ h, expenses, title, fileKey, balances }: { h: Household; expenses: readonly Expense[]; title: string; fileKey: string; balances: Map<string, number> }) {
  const { t } = useTranslation();
  const ids = new Set(expenses.map((e) => e.id));
  const rows = () =>
    expenseExportRows(
      expenses,
      h.snap.shares.filter((s) => ids.has(s.expense_id)),
      {
        header: [t('finances.export.date'), t('finances.description'), t('common.category'), t('finances.paidBy'), t('finances.export.total'), t('finances.export.owes'), t('finances.export.share')],
        nameOf: h.fullNameOf,
        categoryOf: (id) => (id ? (h.categoryById.get(id)?.name ?? '') : ''),
      },
    );

  return <ExportButtons rows={rows} fileName={`roomiehub-${fileKey}.csv`} disabled={expenses.length === 0} print={() => <PrintView h={h} title={title} rows={rows()} transfers={suggestSettlements(balances)} />} />;
}

function PrintView({ h, title, rows, transfers }: { h: Household; title: string; rows: (string | number)[][]; transfers: Transfer[] }) {
  const { t } = useTranslation();
  const [header, ...body] = rows;
  return (
    <>
      <h1 className="text-xl font-semibold">
        {h.snap.apartment.name} · {title}
      </h1>
      <table className="mt-4 w-full border-collapse text-sm">
        <thead>
          <tr>
            {header!.map((c, i) => (
              <th key={i} className="border-b border-black py-1 pr-2 text-left">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className="border-b border-neutral-300 py-1 pr-2">
                  {j === 0 ? formatDate(String(c), h.intl) : typeof c === 'number' ? h.money(c) : c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <h2 className="mt-6 font-semibold">{t('finances.suggested')}</h2>
      {transfers.length === 0 ? (
        <p className="text-sm">{t('finances.allSettled')}</p>
      ) : (
        <ul className="text-sm">
          {transfers.map((tr) => (
            <li key={`${tr.from}-${tr.to}`}>{t('finances.export.transfer', { from: h.fullNameOf(tr.from), to: h.fullNameOf(tr.to), amount: h.money(tr.amount) })}</li>
          ))}
        </ul>
      )}
    </>
  );
}
