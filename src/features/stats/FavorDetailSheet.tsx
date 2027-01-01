import { useState } from 'react';
import { Calendar, CheckCircle2, HandHeart } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { Sheet } from '@/components/ui/Sheet';
import { formatDate } from '@/domain/dates';
import type { FavorDebt, FavorEvent } from '@/domain/stats';
import type { Household } from '@/hooks/useHousehold';

/**
 * Why someone owes turns: lists every chore, date and reason in the fairness window,
 * and lets the creditor (or an admin) forgive one favor or settle the whole balance ("quedar a mano").
 */
export function FavorDetailSheet({
  h,
  debt,
  events,
  weeks,
  onClose,
}: {
  h: Household;
  debt: FavorDebt | null;
  events: readonly FavorEvent[];
  weeks: number;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const [busyId, setBusyId] = useState<string | null>(null);
  if (!debt) return null;

  const first = (id: string) => h.fullNameOf(id).replace(/\s*\(.*\)$/, '');
  const pairEvents = events.filter(
    (e) =>
      (e.helperId === debt.creditor && e.helpedId === debt.debtor) ||
      (e.helperId === debt.debtor && e.helpedId === debt.creditor),
  );
  const choreById = new Map(h.snap.chores.map((c) => [c.id, c]));
  const canForgiveEvent = (e: FavorEvent) => h.canWrite && (e.helperId === h.userId || h.isAdmin);
  const forgivableAll = pairEvents.filter((e) => e.helperId === debt.creditor && canForgiveEvent(e));

  const title =
    debt.creditor === h.userId
      ? t('favors.owesYou', { name: first(debt.debtor), count: debt.turns })
      : debt.debtor === h.userId
        ? t('favors.youOwe', { name: first(debt.creditor), count: debt.turns })
        : t('favors.owes', { debtor: first(debt.debtor), creditor: first(debt.creditor), count: debt.turns });

  const reasonFor = (e: FavorEvent) => {
    const helper = first(e.helperId);
    const helped = first(e.helpedId);
    if (e.reason === 'offered') {
      if (e.helperId === h.userId) return t('favors.detail.offeredYou', { name: helped });
      if (e.helpedId === h.userId) return t('favors.detail.offeredMine', { name: helper });
      return t('favors.detail.offeredOther', { helper, helped });
    }
    if (e.helperId === h.userId) return t('favors.detail.completedYou', { name: helped });
    if (e.helpedId === h.userId) return t('favors.detail.completedMine', { name: helper });
    return t('favors.detail.completedOther', { helper, helped });
  };

  const forgiveOne = async (e: FavorEvent) => {
    setBusyId(e.assignmentId);
    const r = await h.run((repo) => repo.forgiveFavors([e.assignmentId]), { success: t('favors.detail.forgivenOne') });
    setBusyId(null);
    if (r.ok && pairEvents.length <= 1) onClose();
  };

  const forgiveAll = async () => {
    if (forgivableAll.length === 0) return;
    const ok = await confirm({
      title: t('favors.detail.forgiveAllTitle'),
      message: t('favors.detail.forgiveAllConfirm', { name: first(debt.debtor), count: forgivableAll.length }),
      confirmLabel: t('favors.detail.forgiveAllConfirmBtn'),
    });
    if (!ok) return;
    setBusyId('all');
    const ids = forgivableAll.map((e) => e.assignmentId);
    const r = await h.run((repo) => repo.forgiveFavors(ids), {
      success: t('favors.detail.forgivenAll', { name: first(debt.debtor) }),
    });
    setBusyId(null);
    if (r.ok) onClose();
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      description={t('favors.detail.window', { count: weeks })}
      footer={
        forgivableAll.length > 0 ? (
          <Button
            variant="secondary"
            icon={<CheckCircle2 className="h-4 w-4" />}
            loading={busyId === 'all'}
            disabled={busyId !== null}
            onClick={() => void forgiveAll()}
          >
            {t('favors.detail.forgiveAll')}
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-4">
        <p className="text-xs text-muted">{t('favors.detail.how')}</p>
        {pairEvents.length === 0 ? (
          <p className="text-sm text-subtle">{t('favors.none')}</p>
        ) : (
          <ul className="space-y-2">
            {pairEvents.map((e) => {
              const helper = h.memberById.get(e.helperId);
              const chore = choreById.get(e.choreId);
              return (
                <li key={e.assignmentId} className="flex items-start gap-3 rounded-xl border border-line bg-surface px-3 py-2.5">
                  {helper ? (
                    <Avatar name={helper.profile.display_name} color={helper.profile.avatar_color} size="xs" />
                  ) : (
                    <HandHeart className="mt-0.5 h-4 w-4 shrink-0 text-(--accent-ink)" aria-hidden />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{chore?.title ?? '—'}</p>
                    <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
                      <Calendar className="h-3 w-3 shrink-0" aria-hidden />
                      <span>{formatDate(e.dueDate, h.intl, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
                    </p>
                    <p className="mt-0.5 text-xs text-subtle">{reasonFor(e)}</p>
                  </div>
                  {canForgiveEvent(e) && (
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={busyId === e.assignmentId}
                      disabled={busyId !== null}
                      onClick={() => void forgiveOne(e)}
                    >
                      {t('favors.detail.forgive')}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Sheet>
  );
}
