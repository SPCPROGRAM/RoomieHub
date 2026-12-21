import { describe, expect, it } from 'vitest';
import { BUILTIN_TEMPLATES, convertible, expenseParticipants, frequentItems, itemKey, missingFromList, parseQuickAdd, storeOrder } from '@/domain/shopping';

describe('quick add (one line, typed or dictated)', () => {
  it('reads several items with quantities and units', () => {
    expect(parseQuickAdd('leche x2, arroz 2 kg, 3 huevos y pan')).toEqual([
      { name: 'Leche', quantity: 2, unit: null },
      { name: 'Arroz', quantity: 2, unit: 'kg' },
      { name: 'Huevos', quantity: 3, unit: null },
      { name: 'Pan', quantity: 1, unit: null },
    ]);
  });

  it('understands "2x", "1,5 kilos de", English and odd spacing', () => {
    expect(parseQuickAdd('2x café;  1,5 kilos de papa\nmilk 2 liters')).toEqual([
      { name: 'Café', quantity: 2, unit: null },
      { name: 'Papa', quantity: 1.5, unit: 'kg' },
      { name: 'Milk', quantity: 2, unit: 'L' },
    ]);
  });

  it('keeps names that only contain numbers as part of the name', () => {
    expect(parseQuickAdd('pilas AA 4')).toEqual([{ name: 'Pilas AA', quantity: 4, unit: null }]);
    expect(parseQuickAdd('Coca-Cola 1.5 L')).toEqual([{ name: 'Coca-Cola', quantity: 1.5, unit: 'L' }]);
    expect(parseQuickAdd(' , ,y ')).toEqual([]);
  });

  it('caps absurd quantities and long names', () => {
    expect(parseQuickAdd('agua x99999')[0]!.quantity).toBe(1);
    expect(parseQuickAdd('a'.repeat(200))[0]!.name).toHaveLength(80);
  });
});

const item = (name: string, status: 'pending' | 'purchased', purchased_at: string | null = null, extra = {}) => ({
  name, status, purchased_at, quantity: 1, unit: null, category_id: null, created_at: '2026-12-01T00:00:00Z', owner_id: null, expense_id: null, ...extra,
});

describe('suggestions, store mode and conversion', () => {
  it('suggests what is bought often and is not on the list, most frequent first', () => {
    const list = [
      item('Leche', 'purchased', '2026-12-01'), item('leche ', 'purchased', '2026-12-08'), item('Leche', 'purchased', '2026-12-15'),
      item('Pan', 'purchased', '2026-12-02'), item('Pan', 'purchased', '2026-12-09'),
      item('Café', 'purchased', '2026-12-03'), item('cafe', 'purchased', '2026-12-04'), item('Café', 'pending'),
      item('Velas', 'purchased', '2026-12-05'),
    ];
    expect(frequentItems(list).map((i) => i.name)).toEqual(['Leche', 'Pan']);
    expect(itemKey('  Café  Molido ')).toBe('cafe molido');
  });

  it('store mode: what is left first, just-bought at the bottom, older purchases hidden', () => {
    const order = storeOrder([item('A', 'purchased', '2026-12-20T10:00:00Z'), item('B', 'pending'), item('C', 'purchased', '2026-12-01T00:00:00Z'), item('D', 'purchased', '2026-12-20T11:00:00Z')], '2026-12-20T00:00:00Z');
    expect(order.map((i) => i.name)).toEqual(['B', 'D', 'A']);
  });

  it('a purchase becomes an expense once; one owner pays alone, otherwise everyone shares', () => {
    expect(convertible([item('A', 'purchased', 'x'), item('B', 'purchased', 'x', { expense_id: 'e1' }), item('C', 'pending')]).map((i) => i.name)).toEqual(['A']);
    expect(expenseParticipants([{ owner_id: 'u2' }, { owner_id: 'u2' }], ['u1', 'u2', 'u3'])).toEqual(['u2']);
    expect(expenseParticipants([{ owner_id: 'u2' }, { owner_id: null }], ['u1', 'u2'])).toEqual(['u1', 'u2']);
    expect(expenseParticipants([{ owner_id: null }], ['u1', 'u2'])).toEqual(['u1', 'u2']);
  });

  it('applying a template adds only what is missing', () => {
    const pantry = BUILTIN_TEMPLATES.find((t) => t.key === 'pantry')!.items.es;
    const missing = missingFromList(pantry, [item('arroz', 'pending'), item('Leche', 'purchased', 'x')]);
    expect(missing.map((i) => i.name)).not.toContain('Arroz');
    expect(missing.map((i) => i.name)).toContain('Leche');
    expect(missingFromList([{ name: 'Sal', quantity: 1, unit: null }, { name: 'sal', quantity: 2, unit: null }], [])).toHaveLength(1);
    // both languages offer the same templates with the same number of items
    for (const t of BUILTIN_TEMPLATES) expect(t.items.es.length).toBe(t.items.en.length);
  });
});
