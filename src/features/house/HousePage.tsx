import { useState } from 'react';
import { Copy, Eye, EyeOff, Pencil, Phone, Pin, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/Feedback';
import { NOTE_KINDS, phoneOf, visibleNotes } from '@/domain/board';
import { dateInZone, formatDate, todayISO } from '@/domain/dates';
import type { HouseNote, HouseNoteKind } from '@/domain/types';
import { useHousehold, type Household } from '@/hooks/useHousehold';
import { cn } from '@/lib/cn';
import { useToast } from '@/providers/ToastProvider';
import { timezoneOf } from '@/features/tasks/taskActions';
import { canEditNote, NOTE_ICONS, NoteFormSheet } from './NoteFormSheet';

async function copyText(text: string) {
  await navigator.clipboard.writeText(text);
}

function EditButton({ h, note, onEdit }: { h: Household; note: HouseNote; onEdit: (n: HouseNote) => void }) {
  const { t } = useTranslation();
  if (!canEditNote(h, note)) return null;
  return (
    <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" disabled={!h.canWrite} onClick={() => onEdit(note)} aria-label={`${t('common.edit')}: ${note.title}`}>
      <Pencil className="h-4 w-4" />
    </Button>
  );
}

/** WiFi: network name, the password hidden until asked, and one tap to copy it. */
function WifiCard({ h, note, onEdit }: { h: Household; note: HouseNote; onEdit: (n: HouseNote) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [shown, setShown] = useState(false);
  const copy = async () => {
    try {
      await copyText(note.body ?? '');
      toast.success(t('house.copied'));
    } catch {
      toast.info(note.body ?? '');
    }
  };
  return (
    <Card className="lift relative overflow-hidden p-4">
      <span className="pointer-events-none absolute -right-6 -top-8 h-24 w-24 rounded-full bg-(--accent-soft)" aria-hidden />
      <div className="relative flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-(--accent) text-white shadow-[0_8px_20px_-8px_var(--accent-glow)]" aria-hidden>
          <NOTE_ICONS.wifi className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-subtle">{t('house.kinds.wifi')}</p>
          <p className="truncate text-lg font-semibold">{note.title}</p>
          {note.body && (
            <p className="mt-1 flex items-center gap-2">
              <span className="tabular truncate font-mono text-sm" aria-label={t('house.bodyLabel.wifi')}>
                {shown ? note.body : '•'.repeat(Math.min(12, Math.max(8, note.body.length)))}
              </span>
            </p>
          )}
        </div>
        <EditButton h={h} note={note} onEdit={onEdit} />
      </div>
      {note.body && (
        <div className="relative mt-3 flex gap-2">
          <Button size="sm" variant="secondary" icon={shown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />} onClick={() => setShown((v) => !v)}>
            {shown ? t('house.hide') : t('house.show')}
          </Button>
          <Button size="sm" variant="soft" icon={<Copy className="h-4 w-4" />} onClick={() => void copy()}>
            {t('house.copyPassword')}
          </Button>
        </div>
      )}
    </Card>
  );
}

/** Changed after it was written (a minute of slack for the first save). */
const wasEdited = (note: HouseNote) => Date.parse(note.updated_at) - Date.parse(note.created_at) > 60_000;

function NoteRow({ h, note, onEdit }: { h: Household; note: HouseNote; onEdit: (n: HouseNote) => void }) {
  const { t } = useTranslation();
  const Icon = NOTE_ICONS[note.kind];
  const phone = note.kind === 'contact' ? phoneOf(note.body) : null;
  return (
    <li className={cn('flex items-start gap-3 rounded-2xl border bg-surface p-3.5', note.pinned ? 'border-(--accent)/40 shadow-[0_6px_18px_-12px_var(--accent-glow)]' : 'border-line')}>
      <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-(--accent-soft) text-(--accent-ink)" aria-hidden>
        <Icon className="h-4.5 w-4.5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
          <span className="min-w-0 break-words">{note.title}</span>
          {note.pinned && (
            <Badge tone="warning" icon={<Pin className="h-3 w-3" aria-hidden />}>
              {t('house.pinned')}
            </Badge>
          )}
        </p>
        {note.body && <p className="mt-0.5 whitespace-pre-line break-words text-sm text-muted">{note.body}</p>}
        <p className="mt-1 text-xs text-subtle">
          {h.fullNameOf(note.created_by)}
          {note.expires_on && ` · ${t('house.until', { date: formatDate(note.expires_on, h.intl, { weekday: 'short', day: 'numeric', month: 'short' }) })}`}
          {wasEdited(note) && (
            <>
              {' · '}
              <time dateTime={note.updated_at}>{t('house.edited', { date: formatDate(dateInZone(note.updated_at, timezoneOf(h)), h.intl, { day: 'numeric', month: 'short', year: 'numeric' }) })}</time>
            </>
          )}
        </p>
      </div>
      {phone && (
        <a href={`tel:${phone}`} className="touch-target pressable grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-500/10 dark:text-emerald-300" aria-label={t('house.call', { name: note.title })}>
          <Phone className="h-4 w-4" />
        </a>
      )}
      <EditButton h={h} note={note} onEdit={onEdit} />
    </li>
  );
}

export default function HousePage() {
  const { t } = useTranslation();
  const h = useHousehold();
  const today = todayISO(new Date(), h.tz);
  const [editing, setEditing] = useState<HouseNote | null>(null);
  const [formKind, setFormKind] = useState<HouseNoteKind>('notice');
  const [open, setOpen] = useState(false);
  const notes = visibleNotes(h.snap.notes, today);

  const openForm = (note: HouseNote | null, kind: HouseNoteKind = 'notice') => {
    setEditing(note);
    setFormKind(kind);
    setOpen(true);
  };
  const byKind = (k: HouseNoteKind) => notes.filter((n) => n.kind === k);

  return (
    <>
      <PageHeader
        title={t('house.title')}
        subtitle={t('house.subtitle')}
        actions={
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => openForm(null)} disabled={!h.canWrite}>
            {t('house.add')}
          </Button>
        }
      />

      {notes.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Pin className="h-6 w-6" />}
            title={t('house.empty')}
            hint={t('house.emptyHint')}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                {NOTE_KINDS.map((k) => {
                  const Icon = NOTE_ICONS[k];
                  return (
                    <Button key={k} variant="soft" size="sm" icon={<Icon className="h-4 w-4" />} disabled={!h.canWrite} onClick={() => openForm(null, k)}>
                      {t(`house.kinds.${k}`)}
                    </Button>
                  );
                })}
              </div>
            }
          />
        </Card>
      ) : (
        <div className="space-y-6">
          {byKind('wifi').length > 0 && (
            <div className="stagger grid gap-3 md:grid-cols-2">
              {byKind('wifi').map((n) => (
                <WifiCard key={n.id} h={h} note={n} onEdit={(x) => openForm(x)} />
              ))}
            </div>
          )}
          {(['notice', 'rule', 'contact'] as const).map((k) =>
            byKind(k).length === 0 ? null : (
              <section key={k} aria-labelledby={`house-${k}`}>
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <h2 id={`house-${k}`} className="text-sm font-semibold text-muted">
                    {t(`house.sections.${k}`)}
                  </h2>
                  <Button variant="ghost" size="sm" icon={<Plus className="h-4 w-4" />} disabled={!h.canWrite} onClick={() => openForm(null, k)}>
                    {t('house.addKind', { kind: t(`house.kinds.${k}`).toLowerCase() })}
                  </Button>
                </div>
                <ul className="stagger space-y-2">
                  {byKind(k).map((n) => (
                    <NoteRow key={n.id} h={h} note={n} onEdit={(x) => openForm(x)} />
                  ))}
                </ul>
              </section>
            ),
          )}
          {/* kinds not used yet: a quiet invitation to add them */}
          {NOTE_KINDS.some((k) => byKind(k).length === 0) && (
            <div className="flex flex-wrap gap-2 border-t border-line pt-4">
              {NOTE_KINDS.filter((k) => byKind(k).length === 0).map((k) => {
                const Icon = NOTE_ICONS[k];
                return (
                  <Button key={k} variant="secondary" size="sm" icon={<Icon className="h-4 w-4" />} disabled={!h.canWrite} onClick={() => openForm(null, k)}>
                    {t('house.addKind', { kind: t(`house.kinds.${k}`).toLowerCase() })}
                  </Button>
                );
              })}
            </div>
          )}
        </div>
      )}

      <NoteFormSheet h={h} open={open} onClose={() => setOpen(false)} note={editing} initialKind={formKind} />
    </>
  );
}
