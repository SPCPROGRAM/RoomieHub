import type { ShoppingItem, UUID } from './types';

/** One item read from the quick-add line or saved in a template. */
export interface QuickItem {
  name: string;
  quantity: number;
  unit: string | null;
}

const UNITS = new Map<string, string>([
  ['kg', 'kg'], ['kilo', 'kg'], ['kilos', 'kg'], ['k', 'kg'],
  ['g', 'g'], ['gr', 'g'], ['gramos', 'g'], ['grams', 'g'],
  ['l', 'L'], ['lt', 'L'], ['litro', 'L'], ['litros', 'L'], ['liter', 'L'], ['liters', 'L'],
  ['ml', 'ml'],
  ['lb', 'lb'], ['libra', 'lb'], ['libras', 'lb'],
  ['und', 'und'], ['unidad', 'und'], ['unidades', 'und'],
  ['paquete', 'paq'], ['paquetes', 'paq'], ['paq', 'paq'], ['pack', 'paq'],
  ['docena', 'docena'], ['docenas', 'docena'],
]);
const NUM = '(\\d{1,4}(?:[.,]\\d{1,2})?)';
const MAX_QTY = 9999;

function qty(raw: string): number {
  const n = Number(raw.replace(',', '.'));
  return Number.isFinite(n) && n > 0 && n <= MAX_QTY ? n : 1;
}

/** Unit from a word ("kilos" → "kg"); null when it isn't one. */
function unitOf(word: string | undefined): string | null {
  return word ? (UNITS.get(word.toLocaleLowerCase()) ?? null) : null;
}

/**
 * Read a line typed or dictated in one go: "leche x2, arroz 2 kg, 3 huevos y pan".
 * Separators: comma, semicolon, new line and the word "y"/"and" between items.
 * Quantity: "x2" / "2x" / a leading or trailing number, with an optional unit.
 */
export function parseQuickAdd(text: string): QuickItem[] {
  const parts = text
    // a comma between digits is a decimal mark ("1,5 kg"), not a separator
    .split(/(?<!\d),|,(?!\d)|[;\n]+|\s+(?:y|and)\s+/i)
    .map((p) => p.trim().replace(/\s+/g, ' '))
    .filter((p) => p && !/^(?:y|and)$/i.test(p));
  const out: QuickItem[] = [];
  for (const part of parts) {
    let name = part;
    let quantity = 1;
    let unit: string | null = null;
    let m: RegExpMatchArray | null;
    if ((m = name.match(new RegExp(`^(.*?)\\s*[x×]\\s*${NUM}$`, 'i'))) && m[1]) {
      name = m[1];
      quantity = qty(m[2]!);
    } else if ((m = name.match(new RegExp(`^${NUM}\\s*[x×]\\s+(.+)$`, 'i')))) {
      quantity = qty(m[1]!);
      name = m[2]!;
    } else if ((m = name.match(new RegExp(`^(.+?)\\s+${NUM}\\s*([a-zA-Záéíóú]+)?$`))) && (!m[3] || unitOf(m[3]))) {
      name = m[1]!;
      quantity = qty(m[2]!);
      unit = unitOf(m[3]);
    } else if ((m = name.match(new RegExp(`^${NUM}\\s*([a-zA-Záéíóú]+)?\\s+(?:de\\s+|of\\s+)?(.+)$`)))) {
      const u = unitOf(m[2]);
      quantity = qty(m[1]!);
      unit = u;
      name = u || !m[2] ? m[3]! : `${m[2]} ${m[3]}`;
    }
    name = name.replace(/^(?:de|of)\s+/i, '').trim().slice(0, 80);
    if (name) out.push({ name: name.charAt(0).toLocaleUpperCase() + name.slice(1), quantity, unit });
  }
  return out;
}

/** Same item regardless of case, accents and extra spaces ("Café " = "cafe"). */
export function itemKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Suggestions: what the house buys most often, leaving out what is already on the list.
 * Ties go to the most recent purchase.
 */
export function frequentItems(items: readonly Pick<ShoppingItem, 'name' | 'status' | 'purchased_at' | 'quantity' | 'unit' | 'category_id'>[], limit = 8) {
  const onList = new Set(items.filter((i) => i.status === 'pending').map((i) => itemKey(i.name)));
  const stats = new Map<string, { item: (typeof items)[number]; count: number; last: string }>();
  for (const i of items) {
    if (i.status !== 'purchased') continue;
    const key = itemKey(i.name);
    if (onList.has(key)) continue;
    const s = stats.get(key);
    const at = i.purchased_at ?? '';
    if (!s) stats.set(key, { item: i, count: 1, last: at });
    else {
      s.count++;
      if (at > s.last) Object.assign(s, { item: i, last: at });
    }
  }
  return [...stats.values()]
    .filter((s) => s.count >= 2)
    .sort((a, b) => b.count - a.count || b.last.localeCompare(a.last))
    .slice(0, limit)
    .map((s) => s.item);
}

/** "Estoy en la tienda": what is left first, what was just bought at the bottom (dimmed). */
export function storeOrder<T extends Pick<ShoppingItem, 'status' | 'purchased_at' | 'created_at'>>(items: readonly T[], since: string): T[] {
  const left = items.filter((i) => i.status === 'pending');
  const justBought = items.filter((i) => i.status === 'purchased' && (i.purchased_at ?? '') >= since).sort((a, b) => (b.purchased_at ?? '').localeCompare(a.purchased_at ?? ''));
  return [...left, ...justBought];
}

/** Purchases that can still become an expense (bought, not yet in one). */
export function convertible<T extends Pick<ShoppingItem, 'status' | 'expense_id'>>(items: readonly T[]): T[] {
  return items.filter((i) => i.status === 'purchased' && !i.expense_id);
}

/** Who shares an expense made from these purchases: the owner when all are one person's, else everyone. */
export function expenseParticipants(items: readonly Pick<ShoppingItem, 'owner_id'>[], everyone: readonly UUID[]): UUID[] {
  const owners = new Set(items.map((i) => i.owner_id ?? null));
  const [only] = [...owners];
  return owners.size === 1 && only ? [only] : [...everyone];
}

/** Items of a template that aren't on the list yet (applying it twice adds nothing new). */
export function missingFromList(template: readonly QuickItem[], items: readonly Pick<ShoppingItem, 'name' | 'status'>[]): QuickItem[] {
  const onList = new Set(items.filter((i) => i.status === 'pending').map((i) => itemKey(i.name)));
  const seen = new Set<string>();
  return template.filter((t) => {
    const k = itemKey(t.name);
    if (onList.has(k) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Templates every apartment has, ready to use (the names are translated in the UI). */
export const BUILTIN_TEMPLATES: { key: 'pantry' | 'cleaning'; items: Record<'es' | 'en', QuickItem[]> }[] = [
  {
    key: 'pantry',
    items: {
      es: [
        { name: 'Arroz', quantity: 2, unit: 'kg' },
        { name: 'Aceite', quantity: 1, unit: 'L' },
        { name: 'Huevos', quantity: 30, unit: 'und' },
        { name: 'Leche', quantity: 6, unit: 'L' },
        { name: 'Café', quantity: 1, unit: 'lb' },
        { name: 'Azúcar', quantity: 1, unit: 'kg' },
        { name: 'Sal', quantity: 1, unit: null },
        { name: 'Pasta', quantity: 2, unit: 'paq' },
        { name: 'Granos', quantity: 1, unit: 'kg' },
      ],
      en: [
        { name: 'Rice', quantity: 2, unit: 'kg' },
        { name: 'Oil', quantity: 1, unit: 'L' },
        { name: 'Eggs', quantity: 30, unit: 'und' },
        { name: 'Milk', quantity: 6, unit: 'L' },
        { name: 'Coffee', quantity: 1, unit: 'lb' },
        { name: 'Sugar', quantity: 1, unit: 'kg' },
        { name: 'Salt', quantity: 1, unit: null },
        { name: 'Pasta', quantity: 2, unit: 'paq' },
        { name: 'Beans', quantity: 1, unit: 'kg' },
      ],
    },
  },
  {
    key: 'cleaning',
    items: {
      es: [
        { name: 'Papel higiénico', quantity: 12, unit: 'und' },
        { name: 'Jabón de platos', quantity: 1, unit: null },
        { name: 'Detergente', quantity: 1, unit: 'kg' },
        { name: 'Bolsas de basura', quantity: 1, unit: 'paq' },
        { name: 'Desinfectante', quantity: 1, unit: 'L' },
        { name: 'Esponjas', quantity: 3, unit: 'und' },
      ],
      en: [
        { name: 'Toilet paper', quantity: 12, unit: 'und' },
        { name: 'Dish soap', quantity: 1, unit: null },
        { name: 'Laundry detergent', quantity: 1, unit: 'kg' },
        { name: 'Trash bags', quantity: 1, unit: 'paq' },
        { name: 'Disinfectant', quantity: 1, unit: 'L' },
        { name: 'Sponges', quantity: 3, unit: 'und' },
      ],
    },
  },
];
