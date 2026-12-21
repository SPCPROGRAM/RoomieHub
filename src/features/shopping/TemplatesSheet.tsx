import { useState } from 'react';
import { Copy, ListPlus, Save, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { Input } from '@/components/ui/Field';
import { Sheet } from '@/components/ui/Sheet';
import { BUILTIN_TEMPLATES, missingFromList, type QuickItem } from '@/domain/shopping';
import type { Household } from '@/hooks/useHousehold';

/**
 * List templates (v0.7): two ready-made ones plus the ones the house saves. Applying one adds only
 * what isn't on the list already.
 */
export function TemplatesSheet({ h, open, onClose }: { h: Household; open: boolean; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const confirm = useConfirm();
  const [name, setName] = useState('');
  const lang = i18n.language.startsWith('en') ? 'en' : 'es';
  const saved = h.snap.shoppingTemplates ?? [];
  const pending = h.snap.shopping.filter((i) => i.status === 'pending');

  const apply = async (items: readonly QuickItem[]) => {
    const missing = missingFromList(items, h.snap.shopping);
    await h.run(
      (repo) =>
        repo.createShoppingItems(
          h.snap.apartment.id,
          missing.map((i) => ({ name: i.name, quantity: i.quantity, unit: i.unit, category_id: null, assigned_to: null, estimated_price: null, notes: null })),
        ),
      { success: missing.length ? t('shopping.templates.added', { count: missing.length }) : t('shopping.templates.nothingNew') },
    );
  };

  const saveCurrent = async () => {
    if (!name.trim() || pending.length === 0) return;
    const items = pending.slice(0, 100).map((i) => ({ name: i.name, quantity: i.quantity, unit: i.unit }));
    const r = await h.run((repo) => repo.createShoppingTemplate(h.snap.apartment.id, { name: name.trim().slice(0, 60), items }), { success: t('shopping.templates.saved') });
    if (r.ok) setName('');
  };

  const row = (key: string, title: string, items: readonly QuickItem[], actions?: React.ReactNode) => (
    <li key={key} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{title}</p>
        <p className="truncate text-xs text-muted">{items.map((i) => i.name).join(', ')}</p>
      </div>
      {actions}
      <Button size="sm" variant="soft" icon={<ListPlus className="h-4 w-4" />} disabled={!h.canWrite} onClick={() => void apply(items)} aria-label={t('shopping.templates.applyNamed', { name: title })}>
        {t('shopping.templates.apply')}
      </Button>
    </li>
  );

  return (
    <Sheet open={open} onClose={onClose} title={t('shopping.templates.title')} description={t('shopping.templates.hint')}>
      <div className="space-y-5">
        <ul className="space-y-2">
          {BUILTIN_TEMPLATES.map((tpl) => row(tpl.key, t(`shopping.templates.builtin.${tpl.key}`), tpl.items[lang]))}
          {saved.map((tpl) =>
            row(
              tpl.id,
              tpl.name,
              tpl.items,
              <>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-11 w-11"
                  disabled={!h.canWrite}
                  aria-label={t('shopping.templates.duplicate', { name: tpl.name })}
                  onClick={() => void h.run((repo) => repo.createShoppingTemplate(h.snap.apartment.id, { name: t('shopping.templates.copyOf', { name: tpl.name }).slice(0, 60), items: tpl.items }), { success: t('shopping.templates.saved') })}
                >
                  <Copy className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-11 w-11 hover:text-rose-600"
                  disabled={!h.canWrite}
                  aria-label={t('shopping.templates.delete', { name: tpl.name })}
                  onClick={async () => {
                    if (await confirm({ title: t('common.delete'), message: t('shopping.templates.deleteConfirm'), danger: true, confirmLabel: t('common.delete') })) {
                      await h.run((repo) => repo.deleteShoppingTemplate(tpl.id));
                    }
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </>,
            ),
          )}
        </ul>
        <div className="space-y-2 border-t border-line pt-4">
          <p className="text-sm font-medium">{t('shopping.templates.saveCurrent')}</p>
          {pending.length === 0 ? (
            <p className="text-xs text-muted">{t('shopping.templates.emptyList')}</p>
          ) : (
            <div className="flex gap-2">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('shopping.templates.namePlaceholder')} aria-label={t('shopping.templates.name')} maxLength={60} />
              <Button size="icon" className="h-11 w-11 shrink-0" disabled={!h.canWrite || !name.trim()} onClick={() => void saveCurrent()} aria-label={t('shopping.templates.save')}>
                <Save className="h-5 w-5" />
              </Button>
            </div>
          )}
        </div>
      </div>
    </Sheet>
  );
}
