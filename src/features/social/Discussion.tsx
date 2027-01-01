import { useState } from 'react';
import { MessageCircle, Send, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Textarea } from '@/components/ui/Field';
import { formatRelative } from '@/domain/dates';
import { COMMENT_MAX, commentsOn, reactionSummary } from '@/domain/social';
import type { CommentEntity, UUID } from '@/domain/types';
import type { Household } from '@/hooks/useHousehold';
import { cn } from '@/lib/cn';

/** Quick reactions on a turn, report or task: one tap adds, a second removes. */
export function Reactions({ h, entity, id }: { h: Household; entity: CommentEntity; id: UUID }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const summary = reactionSummary(h.snap.reactions, entity, id, h.userId);
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('social.reactions')}>
      {summary.map((r) => {
        const who = r.userIds.map((u) => h.nameOf(u)).join(', ');
        return (
          <button
            key={r.emoji}
            type="button"
            disabled={!h.canWrite || busy}
            aria-pressed={r.mine}
            aria-label={r.count ? t('social.reactionWho', { emoji: r.emoji, who }) : t('social.react', { emoji: r.emoji })}
            title={who || undefined}
            onClick={async () => {
              setBusy(true);
              await h.run((repo) => repo.toggleReaction(h.snap.apartment.id, entity, id, r.emoji));
              setBusy(false);
            }}
            className={cn(
              'inline-flex h-8 min-w-10 items-center justify-center gap-1 rounded-full border px-2.5 text-sm transition-colors active:scale-95 disabled:opacity-50',
              r.mine ? 'border-brand-300 bg-brand-50 text-brand-700 dark:border-brand-500/40 dark:bg-brand-500/10 dark:text-brand-300' : 'border-line hover:bg-sunken',
            )}
          >
            <span aria-hidden>{r.emoji}</span>
            {r.count > 0 && <span className="text-xs font-semibold tabular-nums">{r.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Comments thread with a box to write; authors (and admins) delete. */
export function Comments({ h, entity, id }: { h: Household; entity: CommentEntity; id: UUID }) {
  const { t } = useTranslation();
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const list = commentsOn(h.snap.comments, entity, id);
  const text = body.trim();

  const send = async () => {
    if (!text || text.length > COMMENT_MAX) return;
    setSending(true);
    const r = await h.run((repo) => repo.addComment(h.snap.apartment.id, entity, id, text));
    setSending(false);
    if (r.ok) setBody('');
  };

  return (
    <section aria-label={t('social.comments')} className="space-y-3">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
        <MessageCircle className="h-4 w-4 text-subtle" aria-hidden />
        {t('social.comments')}
        {list.length > 0 && <span className="text-xs font-medium text-muted">({list.length})</span>}
      </h3>
      {list.length === 0 ? (
        <p className="text-sm text-muted">{t('social.noComments')}</p>
      ) : (
        <ul className="space-y-2.5">
          {list.map((c) => {
            const author = h.memberById.get(c.author_id);
            const canDelete = h.canWrite && (c.author_id === h.userId || h.isAdmin);
            return (
              <li key={c.id} className="flex gap-2.5">
                <Avatar name={author?.profile.display_name ?? '?'} color={author?.profile.avatar_color} size="sm" />
                <div className="min-w-0 flex-1 rounded-xl bg-sunken px-3 py-2">
                  <p className="flex items-baseline gap-2 text-xs">
                    <span className="font-semibold text-ink">{h.nameOf(c.author_id)}</span>
                    <time dateTime={c.created_at} className="text-subtle">
                      {formatRelative(c.created_at, h.intl)}
                    </time>
                  </p>
                  <p className="mt-0.5 whitespace-pre-wrap break-words text-sm">{c.body}</p>
                </div>
                {canDelete && (
                  <button
                    type="button"
                    className="grid h-7 w-7 shrink-0 place-items-center self-center rounded-lg text-subtle hover:bg-sunken hover:text-rose-600"
                    aria-label={t('social.deleteComment')}
                    onClick={() => void h.run((repo) => repo.deleteComment(c.id), { success: t('social.commentDeleted') })}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {h.canWrite && (
        <div className="flex items-end gap-2">
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send();
            }}
            rows={2}
            maxLength={COMMENT_MAX}
            placeholder={t('social.writeComment')}
            aria-label={t('social.writeComment')}
            className="min-h-0 flex-1"
          />
          <Button size="icon" aria-label={t('social.send')} title={t('social.send')} disabled={!text} loading={sending} onClick={() => void send()}>
            <Send className="h-4 w-4" />
          </Button>
        </div>
      )}
    </section>
  );
}

/** Reactions + comments, as used in the turn, report and task sheets. */
export function Discussion({ h, entity, id }: { h: Household; entity: CommentEntity; id: UUID }) {
  return (
    <div className="space-y-4 border-t border-line pt-4">
      <Reactions h={h} entity={entity} id={id} />
      <Comments h={h} entity={entity} id={id} />
    </div>
  );
}
