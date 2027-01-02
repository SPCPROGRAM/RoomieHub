import { BarChart3, CalendarDays, Home, Info, ListChecks, Pin, Settings, ShoppingBasket, Wallet, Wrench, type LucideIcon } from 'lucide-react';
import type { Modules } from '@/domain/modules';

/** Each section has its own accent colour (see index.css, [data-section]). */
export type Section = 'home' | 'chores' | 'finances' | 'shopping' | 'calendar' | 'maintenance' | 'house' | 'stats' | 'settings' | 'about';

export interface NavItem {
  to: string;
  labelKey: string;
  icon: LucideIcon;
  section: Section;
  /** Shown directly in the mobile bottom bar (others go under "More"). */
  primary: boolean;
}

const ALL: (NavItem & { module?: keyof Modules })[] = [
  { to: '/', labelKey: 'nav.dashboard', icon: Home, section: 'home', primary: true },
  { to: '/chores', labelKey: 'nav.chores', icon: ListChecks, section: 'chores', primary: true },
  { to: '/finances', labelKey: 'nav.finances', icon: Wallet, section: 'finances', primary: false, module: 'finances' },
  { to: '/shopping', labelKey: 'nav.shopping', icon: ShoppingBasket, section: 'shopping', primary: false, module: 'shopping' },
  { to: '/calendar', labelKey: 'nav.calendar', icon: CalendarDays, section: 'calendar', primary: false },
  { to: '/maintenance', labelKey: 'nav.maintenance', icon: Wrench, section: 'maintenance', primary: false },
  { to: '/house', labelKey: 'nav.house', icon: Pin, section: 'house', primary: false },
  { to: '/stats', labelKey: 'nav.stats', icon: BarChart3, section: 'stats', primary: false },
  { to: '/settings', labelKey: 'nav.settings', icon: Settings, section: 'settings', primary: false },
  { to: '/about', labelKey: 'nav.about', icon: Info, section: 'about', primary: false },
];

/**
 * The navigation for an apartment: optional modules appear only while switched on.
 * Mobile bottom bar shows 3 primary links + centered "+" + "Hogar" hub (5 slots total):
 * Inicio · Tareas · [+] · Finanzas (or Mercado, or Calendario when money modules are off) · Hogar.
 */
export function navItems(modules: Modules): NavItem[] {
  const thirdPrimary = modules.finances ? '/finances' : modules.shopping ? '/shopping' : '/calendar';
  return ALL.filter((i) => !i.module || modules[i.module]).map(({ module: _m, ...item }) => ({
    ...item,
    primary: item.primary || item.to === thirdPrimary,
  }));
}

const EVERY = navItems({ finances: true, shopping: true });

/** The nav item a path belongs to ('/chores/x' → chores); unknown paths count as home. */
export function navItemFor(pathname: string): NavItem {
  return EVERY.find((i) => i.to !== '/' && (pathname === i.to || pathname.startsWith(`${i.to}/`))) ?? EVERY[0]!;
}
