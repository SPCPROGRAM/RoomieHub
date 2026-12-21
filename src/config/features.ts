/**
 * Master switches (v0.7). Finances and Groceries are now switched on per apartment
 * (apartments.finances_enabled / shopping_enabled, Ajustes → Módulos): these only exist as an
 * emergency brake. With `false` a module disappears everywhere, whatever each apartment chose.
 * Nothing is deleted either way.
 */
export const features = {
  /** Expenses, balances, settlements, payment events, repair costs, spending statistics. */
  finances: true,
  /** Grocery / shopping list. */
  shopping: true,
} as const;
