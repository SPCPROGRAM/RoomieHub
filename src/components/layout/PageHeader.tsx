import type { ReactNode } from 'react';
import { useLocation } from 'react-router';
import { navItemFor } from './navItems';

/** Page title with the section's icon in its accent colour, so every screen says where you are. */
export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  const { pathname } = useLocation();
  const Icon = navItemFor(pathname).icon;
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex min-w-0 items-center gap-3.5">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-(--accent) text-white shadow-[0_10px_24px_-10px_var(--accent-glow)] dark:text-canvas" aria-hidden>
          <Icon className="h-6 w-6" />
        </span>
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-[28px]">{title}</h1>
          {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 mt-8 flex items-center justify-between gap-3 first:mt-0">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-subtle">{children}</h2>
      {action}
    </div>
  );
}
