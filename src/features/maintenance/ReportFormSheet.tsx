import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Textarea } from '@/components/ui/Field';
import { Sheet } from '@/components/ui/Sheet';
import { todayISO } from '@/domain/dates';
import { reportSchema, type ReportValues } from '@/domain/schemas';
import type { MaintenanceReport } from '@/domain/types';
import type { Household } from '@/hooks/useHousehold';
import { clearDraft, readDraft, useFormDraft } from '@/hooks/useFormDraft';
import { addReportPhotos, MAX_PHOTOS } from './photos';
import { PendingPhotos, PhotoButtons } from './PhotoPicker';

export const reportDraftKey = (apartmentId: string) => `report.${apartmentId}`;

export const PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export const STATUSES = ['open', 'in_progress', 'resolved', 'closed'] as const;

export function ReportFormSheet({ h, open, onClose, report, onCreated }: { h: Household; open: boolean; onClose: () => void; report: MaintenanceReport | null; onCreated?: (r: MaintenanceReport) => void }) {
  const { t } = useTranslation();
  const form = useForm<ReportValues>({ resolver: zodResolver(reportSchema) });
  const { register, handleSubmit, reset, formState } = form;
  // new reports are auto-saved as a draft (survives Android killing the app in the background)
  const draftKey = reportDraftKey(h.snap.apartment.id);
  const [restored, setRestored] = useState(false);
  useFormDraft(draftKey, form, open && report === null);
  const [photos, setPhotos] = useState<File[]>([]);
  const room = MAX_PHOTOS - (report?.photo_paths.length ?? 0);

  useEffect(() => {
    if (!open) return;
    setPhotos([]);
    const draft = report ? null : readDraft<ReportValues>(draftKey);
    setRestored(Boolean(draft?.title || draft?.description));
    if (draft) return reset(draft);
    reset({
      title: report?.title ?? '',
      description: report?.description ?? '',
      location: report?.location ?? '',
      priority: report?.priority ?? 'medium',
      status: report?.status ?? 'open',
      occurredOn: report?.occurred_on ?? todayISO(new Date(), h.tz),
      responsibleId: report?.responsible_id ?? '',
    });
  }, [open, report, reset, draftKey, h.tz]);

  const cancel = () => {
    if (!report) clearDraft(draftKey);
    onClose();
  };

  const onSubmit = handleSubmit(async (v) => {
    const input = {
      title: v.title.trim(),
      description: v.description.trim() || null,
      location: v.location.trim() || null,
      priority: v.priority,
      status: v.status,
      occurred_on: v.occurredOn,
      responsible_id: v.responsibleId || null,
    };
    const r = await h.run(
      async (repo) => {
        if (report) {
          await repo.updateReport(report.id, input);
          if (photos.length) await addReportPhotos(repo, h, report, photos);
          return null;
        }
        const created = await repo.createReport(h.snap.apartment.id, input);
        if (photos.length) await addReportPhotos(repo, h, created, photos);
        return created;
      },
      { success: t('maintenance.saved') },
    );
    if (r.ok) {
      if (!report) clearDraft(draftKey);
      setPhotos([]);
      onClose();
      if (r.value) onCreated?.(r.value);
    }
  });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={report ? t('maintenance.editReport') : t('maintenance.newReport')}
      description={restored ? t('maintenance.draftRestored') : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={cancel}>
            {restored ? t('maintenance.discardDraft') : t('common.cancel')}
          </Button>
          <Button type="submit" form="report-form" loading={formState.isSubmitting} disabled={!h.canWrite}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form id="report-form" onSubmit={onSubmit} noValidate className="space-y-4">
        <Field label={t('maintenance.reportTitle')} error={formState.errors.title?.message}>
          {(p) => <Input {...p} placeholder={t('maintenance.reportTitlePlaceholder')} {...register('title')} />}
        </Field>
        <Field label={t('maintenance.description')} optional error={formState.errors.description?.message}>
          {(p) => <Textarea {...p} rows={4} {...register('description')} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('maintenance.location')} optional error={formState.errors.location?.message}>
            {(p) => <Input {...p} placeholder={t('maintenance.locationPlaceholder')} {...register('location')} />}
          </Field>
          <Field label={t('maintenance.occurredOn')} error={formState.errors.occurredOn?.message}>
            {(p) => <Input {...p} type="date" {...register('occurredOn')} />}
          </Field>
          <Field label={t('maintenance.priority')}>
            {(p) => (
              <Select {...p} {...register('priority')}>
                {PRIORITIES.map((x) => (
                  <option key={x} value={x}>
                    {t(`maintenance.priorities.${x}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('common.status')}>
            {(p) => (
              <Select {...p} {...register('status')}>
                {STATUSES.map((x) => (
                  <option key={x} value={x}>
                    {t(`maintenance.statuses.${x}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('maintenance.responsible')} className="sm:col-span-2">
            {(p) => (
              <Select {...p} {...register('responsibleId')}>
                <option value="">{t('common.nobody')}</option>
                {h.orderedMembers.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {h.fullNameOf(m.user_id)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <div className="space-y-3">
          <p className="text-sm font-medium">
            {t('maintenance.photos')} <span className="text-xs font-normal text-subtle">({t('common.optional')})</span>
          </p>
          {room > 0 && <PhotoButtons onPick={(files) => setPhotos((list) => [...list, ...files].slice(0, room))} disabled={!h.canWrite || formState.isSubmitting} />}
          <PendingPhotos files={photos} onRemove={(i) => setPhotos((list) => list.filter((_, j) => j !== i))} />
          <p className="text-xs text-subtle">{t('maintenance.photosHint')}</p>
        </div>
      </form>
    </Sheet>
  );
}
