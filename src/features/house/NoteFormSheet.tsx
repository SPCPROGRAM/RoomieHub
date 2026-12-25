import { useEffect, useState } from 'react';
import { BookOpen, Megaphone, Phone, Trash2, Wifi, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { Field, Input, Textarea, Toggle } from '@/components/ui/Field';
import { Sheet } from '@/components/ui/Sheet';
import { NOTE_KINDS } from '@/domain/board';
import { addDays, todayISO } from '@/domain/dates';
import type { HouseNote, HouseNoteKind } from '@/domain/types';
import type { Household } from '@/hooks/useHousehold';
import { cn } from '@/lib/cn';

export const NOTE_ICONS: Record<HouseNoteKind, LucideIcon> = { wifi: Wifi, notice: Megaphone, rule: BookOpen, contact: Phone };

/** Who may change a note: its author or the admin (the database enforces the same rule). */
export function canEditNote(h: Household, note: HouseNote) {
  return note.created_by === h.userId || h.isAdmin;
}

export function NoteFormSheet({ h, open, onClose, note, initialKind = 'notice' }: { h: Household; open: boolean; onClose: () => void; note: HouseNote | null; initialKind?: HouseNoteKind }) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const today = todayISO(new Date(), h.tz);
  const [kind, setKind] = useState<HouseNoteKind>(initialKind);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [pinned, setPinned] = useState(false);
  const [expires, setExpires] = useState('');
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!open) return;
    setKind(note?.kind ?? initialKind);
    setTitle(note?.title ?? '');
    setBody(note?.body ?? '');
    setPinned(note?.pinned ?? false);
    setExpires(note?.expires_on ?? '');
    setTouched(false);
  }, [open, note, initialKind]);

  const titleError = touched && !title.trim() ? t('validation.required') : undefined;
  const expiresError = touched && kind === 'notice' && expires !== '' && expires < today && expires !== note?.expires_on ? t('house.expiresPast') : undefined;

  const save = async () => {
    setTouched(true);
    if (!title.trim() || expiresError) return;
    setSaving(true);
    const input = {
      kind,
      title: title.trim().slice(0, 80),
      body: body.trim().slice(0, 1000) || null,
      pinned: kind === 'notice' || kind === 'rule' ? pinned : false,
      expires_on: kind === 'notice' && expires ? expires : null,
    };
    const r = await h.run(
      async (repo) => {
        if (note) await repo.updateNote(note.id, input);
        else await repo.createNote(h.snap.apartment.id, input);
      },
      { success: t('house.saved') },
    );
    setSaving(false);
    if (r.ok) onClose();
  };

  const remove = async () => {
    if (!note) return;
    if (!(await confirm({ title: t('house.delete'), message: note.title, danger: true, confirmLabel: t('common.delete') }))) return;
    const r = await h.run((repo) => repo.deleteNote(note.id), { success: t('house.deleted') });
    if (r.ok) onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={note ? t('house.edit') : t('house.new')}
      footer={
        <>
          {note && (
            <Button variant="ghost" className="mr-auto text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-500/10" icon={<Trash2 className="h-4 w-4" />} disabled={!h.canWrite} onClick={() => void remove()}>
              {t('common.delete')}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button loading={saving} disabled={!h.canWrite} onClick={() => void save()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form
        className="space-y-5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div role="radiogroup" aria-label={t('house.kind')} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {NOTE_KINDS.map((k) => {
            const Icon = NOTE_ICONS[k];
            const active = k === kind;
            return (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setKind(k)}
                className={cn(
                  'pressable flex flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-xs font-semibold transition-colors',
                  active ? 'border-(--accent) bg-(--accent-soft) text-(--accent-ink)' : 'border-line text-muted hover:bg-sunken',
                )}
              >
                <Icon className="h-5 w-5" aria-hidden />
                {t(`house.kinds.${k}`)}
              </button>
            );
          })}
        </div>

        <Field label={t(`house.titleLabel.${kind}`)} error={titleError}>
          {(p) => <Input {...p} value={title} maxLength={80} placeholder={t(`house.titlePlaceholder.${kind}`)} onChange={(e) => setTitle(e.target.value)} />}
        </Field>

        {kind === 'wifi' || kind === 'contact' ? (
          <Field label={t(`house.bodyLabel.${kind}`)} optional={kind === 'contact'}>
            {(p) => <Input {...p} value={body} maxLength={200} autoComplete="off" placeholder={t(`house.bodyPlaceholder.${kind}`)} inputMode={kind === 'contact' ? 'tel' : undefined} onChange={(e) => setBody(e.target.value)} />}
          </Field>
        ) : (
          <Field label={t(`house.bodyLabel.${kind}`)} optional>
            {(p) => <Textarea {...p} rows={3} value={body} maxLength={1000} placeholder={t(`house.bodyPlaceholder.${kind}`)} onChange={(e) => setBody(e.target.value)} />}
          </Field>
        )}

        {kind === 'notice' && (
          <div className="space-y-2">
            <Field label={t('house.expires')} optional hint={t('house.expiresHint')} error={expiresError}>
              {(p) => <Input {...p} type="date" min={today} value={expires} onChange={(e) => setExpires(e.target.value)} />}
            </Field>
            <div className="flex flex-wrap gap-2">
              {[
                { key: 'tomorrow', date: addDays(today, 1) },
                { key: 'inAWeek', date: addDays(today, 7) },
                { key: 'never', date: '' },
              ].map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  aria-pressed={expires === chip.date}
                  onClick={() => setExpires(chip.date)}
                  className={cn(
                    'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                    expires === chip.date ? 'border-(--accent) bg-(--accent-soft) text-(--accent-ink)' : 'border-line text-muted hover:bg-sunken',
                  )}
                >
                  {t(`house.expiresChips.${chip.key}`)}
                </button>
              ))}
            </div>
          </div>
        )}

        {(kind === 'notice' || kind === 'rule') && <Toggle checked={pinned} onChange={setPinned} label={t('house.pin')} description={t('house.pinHint')} />}
      </form>
    </Sheet>
  );
}
