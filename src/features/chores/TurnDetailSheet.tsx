import { useState } from 'react';
import { Camera, Hand, HandHelping, ListChecks } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/Feedback';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { isAway, isEmptyHouseOn, isSoloOn } from '@/domain/absences';
import { formatDate } from '@/domain/dates';
import { checklistProgress } from '@/domain/social';
import type { Chore, ChoreAssignment } from '@/domain/types';
import type { Household } from '@/hooks/useHousehold';
import { cn } from '@/lib/cn';
import { Photo } from '@/features/maintenance/Photo';
import { PhotoButtons } from '@/features/maintenance/PhotoPicker';
import { preparePhoto } from '@/features/maintenance/photos';
import { Discussion } from '@/features/social/Discussion';

/**
 * Everything about one turn that does not fit in its row: offer it to anyone (or take one that is
 * offered), tick its steps, attach a photo when done, and talk about it.
 */
export function TurnDetailSheet({ h, assignment, chore, onClose }: { h: Household; assignment: ChoreAssignment | null; chore: Chore | undefined; onClose: () => void }) {
  const { t } = useTranslation();
  const [uploading, setUploading] = useState(false);
  if (!assignment) return null;
  // always read the live row: offers and steps change while the sheet is open
  const a = h.snap.assignments.find((x) => x.id === assignment.id) ?? assignment;
  const pending = a.status === 'pending';
  const mine = a.assignee_id === h.userId;
  const offered = pending && !!a.offered_at;
  const steps = chore?.checklist ?? [];
  const done = new Set(a.checklist_done ?? []);
  const progress = checklistProgress(steps, a.checklist_done);
  const completion = h.snap.completions.find((c) => c.assignment_id === a.id);
  const myCompletion = completion?.completed_by === h.userId;
  const imAway = isAway(h.snap.absences, h.userId, a.due_date);
  const memberIds = h.activeMembers.map((m) => m.user_id);
  const noRoomieHome = isSoloOn(memberIds, h.snap.absences, a.due_date) || isEmptyHouseOn(memberIds, h.snap.absences, a.due_date);
  const firstName = (id: string) => h.fullNameOf(id).replace(/\s*\(.*\)$/, '');

  const offer = (value: boolean) =>
    h.run((repo) => repo.offerAssignment(a.id, value), { success: value ? t('turn.offered') : t('turn.offerWithdrawn') });

  const take = () => h.run((repo) => repo.takeAssignment(a.id), { success: t('turn.taken', { name: firstName(a.offered_by ?? a.assignee_id) }) });

  const addPhoto = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    setUploading(true);
    await h.run(async (repo) => {
      const path = await repo.uploadPhoto(h.snap.apartment.id, a.id, await preparePhoto(file));
      const previous = completion?.photo_path;
      await repo.setCompletionPhoto(a.id, path);
      if (previous) await repo.deletePhoto(previous).catch(() => undefined);
    }, { success: t('turn.photoAdded') });
    setUploading(false);
  };

  const removePhoto = async (path: string) => {
    await h.run(async (repo) => {
      await repo.setCompletionPhoto(a.id, null);
      await repo.deletePhoto(path).catch(() => undefined);
    });
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={chore?.title ?? '—'}
      description={`${formatDate(a.due_date, h.intl, { weekday: 'long', day: 'numeric', month: 'long' })} · ${h.nameOf(a.assignee_id)}`}
    >
      <div className="space-y-5">
        {/* offer / take */}
        {pending && chore?.archived_at === null && (
          <section className="space-y-2">
            {offered && !mine ? (
              <Alert
                tone="info"
                icon={<HandHelping className="h-4 w-4" />}
                action={
                  <Button size="sm" disabled={!h.canWrite || imAway} onClick={() => void take()}>
                    {t('turn.take')}
                  </Button>
                }
              >
                {imAway ? t('turn.offeredAway', { name: firstName(a.assignee_id) }) : t('turn.offeredBy', { name: firstName(a.assignee_id) })}
              </Alert>
            ) : mine && (offered || !noRoomieHome) ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-3 py-2.5">
                <p className="text-sm text-muted">{offered ? t('turn.youOffered') : t('turn.offerHint')}</p>
                <Button size="sm" variant={offered ? 'secondary' : 'soft'} icon={<Hand className="h-4 w-4" />} disabled={!h.canWrite} onClick={() => void offer(!offered)}>
                  {offered ? t('turn.withdraw') : t('turn.offer')}
                </Button>
              </div>
            ) : null}
          </section>
        )}

        {/* checklist */}
        {steps.length > 0 && (
          <section className="space-y-2" aria-label={t('turn.checklist')}>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
              <ListChecks className="h-4 w-4 text-subtle" aria-hidden />
              {t('turn.checklist')}
              <Badge tone={progress.done === progress.total ? 'success' : 'neutral'}>
                {t('turn.progress', { done: progress.done, total: progress.total })}
              </Badge>
            </h3>
            <ul className="space-y-1">
              {steps.map((step, i) => (
                <li key={`${i}-${step}`}>
                  <label className={cn('flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 py-2 hover:bg-sunken', !pending && 'cursor-default')}>
                    <input
                      type="checkbox"
                      className="h-5 w-5 accent-emerald-600"
                      checked={done.has(i)}
                      disabled={!h.canWrite || !pending}
                      onChange={(e) => void h.run((repo) => repo.setChecklistItem(a.id, i, e.target.checked))}
                    />
                    <span className={cn('text-sm', done.has(i) && 'text-muted line-through')}>{step}</span>
                  </label>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* evidence photo */}
        {a.status === 'done' && completion && (completion.photo_path || myCompletion) && (
          <section className="space-y-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
              <Camera className="h-4 w-4 text-subtle" aria-hidden />
              {t('turn.evidence')}
            </h3>
            {completion.photo_path ? (
              <div className="w-32">
                <Photo path={completion.photo_path} canRemove={myCompletion && h.canWrite} onRemove={() => void removePhoto(completion.photo_path!)} />
              </div>
            ) : (
              <>
                <p className="text-sm text-muted">{t('turn.evidenceHint')}</p>
                <PhotoButtons onPick={(files) => void addPhoto(files)} disabled={!h.canWrite} loading={uploading} />
              </>
            )}
          </section>
        )}

        <Discussion h={h} entity="assignment" id={a.id} />
      </div>
    </Sheet>
  );
}
