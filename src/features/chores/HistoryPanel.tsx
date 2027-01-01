import { useMemo, useState } from 'react';
import { ListChecks, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ExportButtons } from '@/components/shared/ExportButtons';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Card, CardBody } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/Feedback';
import { Field, Input } from '@/components/ui/Field';
import { addDays, dateInZone, formatDate } from '@/domain/dates';
import { choreHistory, historyExportRows } from '@/domain/history';
import type { Household } from '@/hooks/useHousehold';

/** On screen the newest turns; the export always carries every turn in the range. */
const SHOWN = 100;

/** Chores → Historial (v0.7): search, a date range, and export to CSV / PDF. */
export function HistoryPanel({ h }: { h: Household }) {
  const { t } = useTranslation();
  const tz = h.snap.apartment.timezone;
  const today = dateInZone(new Date(), tz);
  const [from, setFrom] = useState(() => addDays(today, -30));
  const [to, setTo] = useState(today);
  const [query, setQuery] = useState('');

  const entries = useMemo(
    () => choreHistory(h.snap.completions, h.snap.assignments, h.snap.chores, { from, to, query, timeZone: tz, nameOf: h.fullNameOf }),
    [h.snap.completions, h.snap.assignments, h.snap.chores, from, to, query, tz, h.fullNameOf],
  );
  const L = (k: string) => t(`chores.historyExport.${k}`);
  const rows = () =>
    historyExportRows(entries, { header: [L('date'), L('time'), L('task'), L('doneBy'), L('status'), L('note')], nameOf: h.fullNameOf, late: L('late'), onTime: L('onTime') });
  const range = t('chores.historyExport.range', { from: formatDate(from, h.intl, { dateStyle: 'medium' }), to: formatDate(to, h.intl, { dateStyle: 'medium' }) });
  const nothingYet = h.snap.completions.length === 0;

  return (
    <Card>
      <CardBody className="space-y-4">
        {!nothingYet && (
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute inset-y-0 left-3 my-auto h-4 w-4 text-subtle" aria-hidden />
              <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('chores.search')} aria-label={t('chores.search')} className="pl-9" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('chores.historyFrom')}>
                {(p) => <Input {...p} type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />}
              </Field>
              <Field label={t('chores.historyTo')}>
                {(p) => <Input {...p} type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />}
              </Field>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted" aria-live="polite">
                {t('chores.historyCount', { count: entries.length })}
              </p>
              <div className="flex gap-1">
                <ExportButtons
                  rows={rows}
                  fileName={`roomiehub-historial-${from}-${to}.csv`}
                  disabled={entries.length === 0}
                  print={() => <HistoryPrint title={`${h.snap.apartment.name} · ${L('title')}`} range={range} rows={rows()} />}
                />
              </div>
            </div>
          </>
        )}
        {entries.length === 0 ? (
          <EmptyState compact icon={<ListChecks className="h-5 w-5" />} title={nothingYet ? t('chores.noHistory') : t('chores.noMatch')} />
        ) : (
          <ul className="divide-y divide-line">
            {entries.slice(0, SHOWN).map((e) => {
              const m = h.memberById.get(e.doneBy);
              return (
                <li key={e.id} className="flex items-center gap-3 py-3">
                  {m && <Avatar name={m.profile.display_name} color={m.profile.avatar_color} size="sm" />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{e.choreTitle}</p>
                    <p className="text-xs text-muted">
                      {t('chores.completedBy', { name: h.fullNameOf(e.doneBy) })} · {formatDate(e.date, h.intl, { dateStyle: 'medium' })} {e.time}
                    </p>
                    {e.note && <p className="mt-0.5 truncate text-xs text-subtle">{e.note}</p>}
                  </div>
                  {e.late && <Badge tone="warning">{t('chores.status.overdue')}</Badge>}
                </li>
              );
            })}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}

function HistoryPrint({ title, range, rows }: { title: string; range: string; rows: string[][] }) {
  const [header, ...body] = rows;
  return (
    <>
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="text-sm">{range}</p>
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
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
