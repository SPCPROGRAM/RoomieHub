import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Check, History, LayoutList, Pencil, Plus, Receipt, RotateCcw, ShoppingBasket, ShoppingCart, Sparkles, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/components/layout/PageHeader';
import { CategoryTag } from '@/components/shared/CategoryTag';
import { MoneyInput } from '@/components/shared/MoneyInput';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Card, CardBody } from '@/components/ui/Card';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/Feedback';
import { Field, Input, Select, Textarea } from '@/components/ui/Field';
import { Segmented } from '@/components/ui/Segmented';
import { Sheet } from '@/components/ui/Sheet';
import { formatRelative } from '@/domain/dates';
import { formatAmountPlain, parseMoneyInput } from '@/domain/money';
import { shoppingSchema, type ShoppingValues } from '@/domain/schemas';
import { convertible, frequentItems, parseQuickAdd } from '@/domain/shopping';
import type { ShoppingItem } from '@/domain/types';
import { useHousehold, type Household } from '@/hooks/useHousehold';
import { cn } from '@/lib/cn';
import { haptic } from '@/lib/haptics';
import { PurchaseExpenseSheet } from './PurchaseExpenseSheet';
import { StoreMode } from './StoreMode';
import { TemplatesSheet } from './TemplatesSheet';
import { VoiceButton } from './VoiceButton';

function formatQty(q: number, intl: string) {
  return new Intl.NumberFormat(intl, { maximumFractionDigits: 2 }).format(q);
}

function ItemSheet({ h, open, onClose, item, onDelete }: { h: Household; open: boolean; onClose: () => void; item: ShoppingItem | null; onDelete?: (item: ShoppingItem) => Promise<boolean> }) {
  const { t } = useTranslation();
  const { register, handleSubmit, reset, formState } = useForm<ShoppingValues>({ resolver: zodResolver(shoppingSchema) });
  const [owner, setOwner] = useState('');

  useEffect(() => {
    if (!open) return;
    setOwner(item?.owner_id ?? '');
    reset({
      name: item?.name ?? '',
      quantity: item ? String(item.quantity) : '1',
      unit: item?.unit ?? '',
      categoryId: item?.category_id ?? '',
      assignedTo: item?.assigned_to ?? '',
      estimatedPrice: item?.estimated_price ? formatAmountPlain(item.estimated_price, h.intl) : '',
      notes: item?.notes ?? '',
    });
  }, [open, item, reset, h.intl]);

  const onSubmit = handleSubmit(async (v) => {
    const input = {
      name: v.name.trim(),
      quantity: Number(v.quantity.replace(',', '.')),
      unit: v.unit.trim() || null,
      category_id: v.categoryId || null,
      assigned_to: v.assignedTo || null,
      estimated_price: v.estimatedPrice ? parseMoneyInput(v.estimatedPrice) : null,
      notes: v.notes.trim() || null,
      owner_id: owner || null,
    };
    const r = await h.run((repo) => (item ? repo.updateShoppingItem(item.id, input) : repo.createShoppingItem(h.snap.apartment.id, input)), { success: t('shopping.saved') });
    if (r.ok) onClose();
  });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={item ? t('shopping.editItem') : t('shopping.newItem')}
      footer={
        <>
          {item && onDelete && (
            <Button
              variant="ghost"
              className="mr-auto text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-500/10"
              icon={<Trash2 className="h-4 w-4" />}
              disabled={!h.canWrite}
              onClick={async () => {
                if (await onDelete(item)) onClose();
              }}
            >
              {t('common.delete')}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="shopping-form" loading={formState.isSubmitting} disabled={!h.canWrite}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form id="shopping-form" onSubmit={onSubmit} noValidate className="space-y-4">
        <Field label={t('shopping.name')} error={formState.errors.name?.message}>
          {(p) => <Input {...p} placeholder={t('shopping.namePlaceholder')} {...register('name')} />}
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label={t('shopping.quantity')} error={formState.errors.quantity?.message}>
            {(p) => <Input {...p} inputMode="decimal" {...register('quantity')} />}
          </Field>
          <Field label={t('shopping.unit')} optional error={formState.errors.unit?.message}>
            {(p) => <Input {...p} placeholder={t('shopping.unitPlaceholder')} {...register('unit')} />}
          </Field>
          <Field label={t('common.category')}>
            {(p) => (
              <Select {...p} {...register('categoryId')}>
                <option value="">{t('common.noCategory')}</option>
                {h.categoriesOf('shopping').map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('shopping.assignedTo')}>
            {(p) => (
              <Select {...p} {...register('assignedTo')}>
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
        <Field label={t('shopping.owner')} hint={t('shopping.ownerHint')}>
          {(p) => (
            <Select {...p} value={owner} onChange={(e) => setOwner(e.target.value)}>
              <option value="">{t('shopping.forTheHouse')}</option>
              {h.orderedMembers.map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {h.fullNameOf(m.user_id)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('shopping.estimatedPrice')} optional error={formState.errors.estimatedPrice?.message}>
          {(p) => <MoneyInput {...p} currency={h.snap.apartment.currency} locale={h.intl} {...register('estimatedPrice')} />}
        </Field>
        <Field label={t('shopping.notes')} optional error={formState.errors.notes?.message}>
          {(p) => <Textarea {...p} {...register('notes')} />}
        </Field>
      </form>
    </Sheet>
  );
}

export default function ShoppingPage() {
  const { t } = useTranslation();
  const h = useHousehold();
  const confirm = useConfirm();
  const [tab, setTab] = useState<'pending' | 'history'>('pending');
  const [editing, setEditing] = useState<ShoppingItem | null>(null);
  const [open, setOpen] = useState(false);
  const [quick, setQuick] = useState('');
  const [store, setStore] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [toExpenseOpen, setToExpenseOpen] = useState(false);
  const parsed = parseQuickAdd(quick);
  const suggestions = frequentItems(h.snap.shopping, 6);
  const canConvert = h.modules.finances && convertible(h.snap.shopping).length > 0;

  const pending = h.snap.shopping.filter((i) => i.status === 'pending');
  const purchased = h.snap.shopping.filter((i) => i.status === 'purchased').sort((a, b) => (b.purchased_at ?? '').localeCompare(a.purchased_at ?? ''));
  const estimate = pending.reduce((s, i) => s + (i.estimated_price ?? 0), 0);

  // group pending items by category for faster shopping in the store
  const groups = new Map<string, ShoppingItem[]>();
  for (const item of pending) {
    const key = item.category_id ?? '';
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }

  // "leche x2, arroz 2 kg, pan" → three products at once (v0.7)
  const quickAdd = async () => {
    const items = parseQuickAdd(quick);
    if (items.length === 0) return;
    const r = await h.run(
      (repo) =>
        repo.createShoppingItems(
          h.snap.apartment.id,
          items.map((i) => ({ name: i.name, quantity: i.quantity, unit: i.unit, category_id: null, assigned_to: null, estimated_price: null, notes: null })),
        ),
      items.length > 1 ? { success: t('shopping.templates.added', { count: items.length }) } : undefined,
    );
    if (r.ok) setQuick('');
  };

  const addAgain = (item: ShoppingItem) =>
    h.run((repo) =>
      repo.createShoppingItem(h.snap.apartment.id, {
        name: item.name,
        quantity: item.quantity,
        unit: item.unit,
        category_id: item.category_id,
        assigned_to: null,
        estimated_price: item.estimated_price,
        notes: null,
        owner_id: item.owner_id ?? null,
      }),
    );

  const remove = async (item: ShoppingItem) => {
    if (await confirm({ title: t('common.delete'), message: t('shopping.deleteConfirm'), danger: true, confirmLabel: t('common.delete') })) {
      const r = await h.run((repo) => repo.deleteShoppingItem(item.id));
      return r.ok;
    }
    return false;
  };

  const row = (item: ShoppingItem) => {
    const assignee = item.assigned_to ? h.memberById.get(item.assigned_to) : undefined;
    const done = item.status === 'purchased';
    const content = (
      <>
        <p className={cn('truncate font-medium', done && 'text-muted')}>
          {item.name}
          <span className="tabular ml-2 text-sm font-normal text-muted">
            {formatQty(item.quantity, h.intl)} {item.unit ?? ''}
          </span>
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-muted">
          {item.owner_id && <span className="font-medium">{t('shopping.ownerOf', { name: h.nameOf(item.owner_id) })}</span>}
          {done && item.expense_id && (
            <span className="inline-flex items-center gap-1">
              <Receipt className="h-3 w-3" aria-hidden />
              {t('shopping.inExpense')}
            </span>
          )}
          {done ? (
            <span>{t('shopping.purchasedBy', { name: h.nameOf(item.purchased_by), when: item.purchased_at ? formatRelative(item.purchased_at, h.intl) : '' })}</span>
          ) : (
            <>
              {item.estimated_price ? <span className="tabular">{h.money(item.estimated_price)}</span> : null}
              {item.notes && <span className="truncate">{item.notes}</span>}
            </>
          )}
        </div>
      </>
    );
    return (
      <li key={item.id} className="group flex items-center gap-3 py-2.5">
        <button
          type="button"
          aria-label={done ? t('shopping.markPending') : t('shopping.markPurchased')}
          aria-pressed={done}
          onClick={() => {
            haptic('tap');
            void h.mark({ kind: 'setPurchased', itemId: item.id, purchased: !done });
          }}
          className={cn(
            'touch-target grid h-7 w-7 shrink-0 place-items-center rounded-lg border-2 transition-all active:scale-90 disabled:opacity-40',
            done ? 'border-brand-500 bg-brand-500 text-white' : 'border-line text-transparent hover:border-brand-400 hover:text-brand-400',
          )}
        >
          <Check className="h-4 w-4" strokeWidth={3} />
        </button>
        {!done && h.canWrite ? (
          <button
            type="button"
            onClick={() => {
              setEditing(item);
              setOpen(true);
            }}
            className="min-h-11 min-w-0 flex-1 rounded-lg py-1 text-left hover:text-ink"
          >
            {content}
          </button>
        ) : (
          <div className="min-w-0 flex-1 py-1">{content}</div>
        )}
        {!done && assignee && <Avatar name={assignee.profile.display_name} color={assignee.profile.avatar_color} size="sm" />}
        {done ? (
          <div className="flex gap-0.5">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 touch:h-11 touch:w-11"
              disabled={!h.canWrite}
              title={t('shopping.buyAgain')}
              aria-label={t('shopping.buyAgain')}
              onClick={() => void addAgain(item)}
            >
              <RotateCcw className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="icon" className="hidden h-8 w-8 hover:text-rose-600 sm:inline-flex" disabled={!h.canWrite} onClick={() => void remove(item)} aria-label={t('common.delete')}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ) : (
          <div className="hidden gap-0.5 sm:flex sm:opacity-0 sm:transition-opacity sm:group-hover:opacity-100 sm:focus-within:opacity-100">
            <Button variant="ghost" size="icon" className="h-8 w-8" disabled={!h.canWrite} onClick={() => { setEditing(item); setOpen(true); }} aria-label={t('common.edit')}>
              <Pencil className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="icon" className="h-8 w-8 hover:text-rose-600" disabled={!h.canWrite} onClick={() => void remove(item)} aria-label={t('common.delete')}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        )}
      </li>
    );
  };

  return (
    <>
      <PageHeader
        title={t('shopping.title')}
        subtitle={t('shopping.subtitle')}
        actions={
          <Button variant={store || pending.length > 0 ? 'primary' : 'secondary'} icon={<ShoppingCart className="h-4 w-4" />} aria-pressed={store} onClick={() => setStore((v) => !v)}>
            {t('shopping.store.enter')}
          </Button>
        }
      />
      {!store && (
        <div className="-mt-2 mb-5 flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" icon={<LayoutList className="h-4 w-4" />} onClick={() => setTemplatesOpen(true)}>
            {t('shopping.templates.title')}
          </Button>
          <Button size="sm" variant="ghost" icon={<Plus className="h-4 w-4" />} disabled={!h.canWrite} onClick={() => { setEditing(null); setOpen(true); }}>
            {t('shopping.addWithDetails')}
          </Button>
        </div>
      )}
      {store ? (
        <StoreMode h={h} onExit={() => setStore(false)} />
      ) : (
      <>
      <form
        className="mb-5 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void quickAdd();
        }}
      >
        <Input value={quick} onChange={(e) => setQuick(e.target.value)} placeholder={t('shopping.quickAdd')} aria-label={t('shopping.quickAdd')} aria-describedby="quick-add-preview" maxLength={400} disabled={!h.canWrite} />
        <VoiceButton disabled={!h.canWrite} onText={(text) => setQuick((q) => (q.trim() ? `${q.trim()}, ${text}` : text))} />
        <Button type="submit" size="icon" className="h-11 w-11 shrink-0" disabled={!h.canWrite || parsed.length === 0} aria-label={t('common.add')}>
          <Plus className="h-5 w-5" />
        </Button>
      </form>
      <p id="quick-add-preview" className="-mt-3 mb-4 min-h-4 text-xs text-muted" aria-live="polite">
        {parsed.length > 1 || parsed.some((i) => i.quantity !== 1 || i.unit)
          ? t('shopping.quickPreview', { list: parsed.map((i) => `${i.name} ${i.unit ? `${formatQty(i.quantity, h.intl)} ${i.unit}` : `×${formatQty(i.quantity, h.intl)}`}`).join(' · ') })
          : t('shopping.quickHint')}
      </p>
      {suggestions.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center gap-2" aria-label={t('shopping.suggestions')} role="group">
          <Sparkles className="h-4 w-4 text-subtle" aria-hidden />
          {suggestions.map((s) => (
            <button
              key={s.name}
              type="button"
              disabled={!h.canWrite}
              onClick={() => void addAgain(s as ShoppingItem)}
              className="pressable min-h-9 touch:min-h-11 rounded-full border border-line px-3 text-sm hover:bg-sunken disabled:opacity-50"
              aria-label={t('shopping.addSuggestion', { name: s.name })}
            >
              + {s.name}
            </button>
          ))}
        </div>
      )}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Segmented
          label={t('shopping.title')}
          value={tab}
          onChange={setTab}
          options={[
            { value: 'pending', label: t('shopping.pending'), count: pending.length },
            { value: 'history', label: t('shopping.history'), count: purchased.length },
          ]}
        />
        {tab === 'pending' && estimate > 0 && <span className="tabular text-sm text-muted">{t('shopping.estimatedTotal', { amount: h.money(estimate) })}</span>}
      </div>

      {tab === 'pending' &&
        (pending.length === 0 ? (
          <Card>
            <EmptyState icon={<ShoppingBasket className="h-6 w-6" />} title={t('shopping.empty')} hint={t('shopping.emptyHint')} />
          </Card>
        ) : (
          <div className="space-y-4">
            {[...groups].map(([catId, items]) => (
              <Card key={catId || 'none'}>
                <CardBody className="py-2">
                  <CategoryTag category={catId ? h.categoryById.get(catId) : null} className="mt-2 font-semibold uppercase tracking-wider" />
                  <ul className="divide-y divide-line">{items.map(row)}</ul>
                </CardBody>
              </Card>
            ))}
          </div>
        ))}

      {tab === 'history' && (
        <Card>
          <CardBody className="py-2">
            {purchased.length === 0 ? (
              <EmptyState compact icon={<History className="h-5 w-5" />} title={t('shopping.noHistory')} />
            ) : (
              <>
                <ul className="divide-y divide-line">{purchased.slice(0, 100).map(row)}</ul>
                {canConvert && (
                  <div className="border-t border-line py-3">
                    <Button variant="soft" size="sm" icon={<Receipt className="h-4 w-4" />} onClick={() => setToExpenseOpen(true)} disabled={!h.canWrite}>
                      {t('shopping.registerExpense')}
                    </Button>
                  </div>
                )}
              </>
            )}
          </CardBody>
        </Card>
      )}

      </>
      )}

      <ItemSheet h={h} open={open} onClose={() => setOpen(false)} item={editing} onDelete={remove} />
      <TemplatesSheet h={h} open={templatesOpen} onClose={() => setTemplatesOpen(false)} />
      {h.modules.finances && <PurchaseExpenseSheet h={h} open={toExpenseOpen} onClose={() => setToExpenseOpen(false)} />}
    </>
  );
}
