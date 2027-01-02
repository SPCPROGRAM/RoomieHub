import { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Check, Send } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/Feedback';
import { Field, Input } from '@/components/ui/Field';
import { Sheet } from '@/components/ui/Sheet';
import { formatDate } from '@/domain/dates';
import type { ChoreAssignment, UUID } from '@/domain/types';
import type { Household } from '@/hooks/useHousehold';
import { cn } from '@/lib/cn';

export function SwapSheet({ h, source, onClose }: { h: Household; source: ChoreAssignment | null; onClose: () => void }) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<UUID[]>([]);
  const [reason, setReason] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    setSelected([]);
    setReason('');
    setSending(false);
  }, [source?.id]);

  const choreTitle = (id: string) => h.snap.chores.find((c) => c.id === id)?.title ?? '—';
  const alreadyPendingTargets = useMemo(() => {
    if (!source) return new Set<UUID>();
    return new Set(
      (h.snap.swapRequests ?? [])
        .filter((r) => r.status === 'pending' && r.from_assignment_id === source.id)
        .map((r) => r.to_assignment_id),
    );
  }, [h.snap.swapRequests, source]);

  const candidates = source
    ? h.snap.assignments
        .filter((a) => a.week_start === source.week_start && a.status === 'pending' && a.assignee_id !== source.assignee_id && a.id !== source.id)
        .sort((a, b) => a.due_date.localeCompare(b.due_date))
    : [];

  const toggle = (id: UUID) => {
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  };

  const uniqueRecipients = new Set(candidates.filter((c) => selected.includes(c.id)).map((c) => c.assignee_id)).size;

  const submit = async () => {
    if (!source || selected.length === 0) return;
    setSending(true);
    const r = await h.run((repo) => repo.requestSwap(source.id, selected, reason.trim() || null), {
      success: (ids) => t('chores.swapReq.sent', { count: Math.max(1, ids.length) }),
    });
    setSending(false);
    if (r.ok) onClose();
  };

  return (
    <Sheet
      open={source !== null}
      onClose={onClose}
      title={t('chores.swapReq.title')}
      description={
        source
          ? `${choreTitle(source.chore_id)} · ${formatDate(source.due_date, h.intl, { weekday: 'short', day: 'numeric' })}`
          : undefined
      }
    >
      <p className="mb-4 text-sm text-muted">{t('chores.swapReq.hint')}</p>
      {candidates.length === 0 ? (
        <EmptyState compact icon={<ArrowLeftRight className="h-5 w-5" />} title={t('chores.swapNone')} />
      ) : (
        <div className="space-y-4">
          <ul className="space-y-2">
            {candidates.map((c) => {
              const m = h.memberById.get(c.assignee_id);
              const pending = alreadyPendingTargets.has(c.id);
              const checked = selected.includes(c.id);
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    disabled={pending}
                    aria-pressed={checked}
                    onClick={() => toggle(c.id)}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors disabled:opacity-60',
                      checked
                        ? 'border-brand-500 bg-brand-50/70 dark:bg-brand-500/15'
                        : 'border-line bg-surface hover:border-brand-300 hover:bg-sunken/70',
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        'grid h-5 w-5 shrink-0 place-items-center rounded-md border transition-colors',
                        checked ? 'border-brand-600 bg-brand-600 text-white' : 'border-line bg-surface text-transparent',
                      )}
                    >
                      <Check className="h-3.5 w-3.5" strokeWidth={3} />
                    </span>
                    {m && <Avatar name={m.profile.display_name} color={m.profile.avatar_color} size="sm" />}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-ink">{choreTitle(c.chore_id)}</span>
                      <span className="text-xs text-muted">
                        {h.fullNameOf(c.assignee_id).replace(/\s*\(.*\)$/, '')} · {formatDate(c.due_date, h.intl, { weekday: 'short', day: 'numeric' })}
                      </span>
                    </span>
                    {pending && <Badge tone="warning">{t('chores.swapReq.alreadyPending')}</Badge>}
                  </button>
                </li>
              );
            })}
          </ul>

          <Field label={t('chores.swapReq.reasonLabel')}>
            {(p) => (
              <Input
                {...p}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t('chores.swapReq.reasonPlaceholder')}
                maxLength={240}
              />
            )}
          </Field>

          <Button
            block
            icon={<Send className="h-4 w-4" />}
            loading={sending}
            disabled={selected.length === 0 || !h.canWrite}
            onClick={() => void submit()}
          >
            {t('chores.swapReq.send', { count: Math.max(1, uniqueRecipients || selected.length) })}
          </Button>
        </div>
      )}
    </Sheet>
  );
}
