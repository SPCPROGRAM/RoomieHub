import { BarChart3, CalendarDays, Home, Info, ListChecks, Pin, Settings, ShoppingBasket, Wallet, Wrench, type LucideIcon } from 'lucide-react';
import { features } from '@/config/features';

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

const moneyOn = features.finances || features.shopping;

const ALL: (NavItem & { enabled: boolean })[] = [
  { to: '/', labelKey: 'nav.dashboard', icon: Home, section: 'home', primary: true, enabled: true },
  { to: '/chores', labelKey: 'nav.chores', icon: ListChecks, section: 'chores', primary: true, enabled: true },
  { to: '/finances', labelKey: 'nav.finances', icon: Wallet, section: 'finances', primary: true, enabled: features.finances },
  { to: '/shopping', labelKey: 'nav.shopping', icon: ShoppingBasket, section: 'shopping', primary: true, enabled: features.shopping },
  // with the money modules hidden, calendar and damage reports move into the bottom bar
  { to: '/calendar', labelKey: 'nav.calendar', icon: CalendarDays, section: 'calendar', primary: !moneyOn, enabled: true },
  { to: '/maintenance', labelKey: 'nav.maintenance', icon: Wrench, section: 'maintenance', primary: !moneyOn, enabled: true },
  { to: '/house', labelKey: 'nav.house', icon: Pin, section: 'house', primary: false, enabled: true },
  { to: '/stats', labelKey: 'nav.stats', icon: BarChart3, section: 'stats', primary: false, enabled: true },
  { to: '/settings', labelKey: 'nav.settings', icon: Settings, section: 'settings', primary: false, enabled: true },
  { to: '/about', labelKey: 'nav.about', icon: Info, section: 'about', primary: false, enabled: true },
];

export const NAV_ITEMS: NavItem[] = ALL.filter((i) => i.enabled).map(({ enabled: _enabled, ...item }) => item);

/** The nav item a path belongs to ('/chores/x' → chores); unknown paths count as home. */
export function navItemFor(pathname: string): NavItem {
  return NAV_ITEMS.find((i) => i.to !== '/' && (pathname === i.to || pathname.startsWith(`${i.to}/`))) ?? NAV_ITEMS[0]!;
}
