import { render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import i18n from '@/i18n';
import { AppProviders } from '@/App';
import { routes } from '@/router/routes';
import { DemoRepository } from '@/services/demoRepository';
import { DEMO_USERS, type DemoDB } from '@/services/demoSeed';

export const [VALENTINA, MATEO, SOFIA] = DEMO_USERS;

/** Render the real app (all providers + routes) on top of a fresh demo repository. */
export async function renderApp(path = '/', opts: { signedInAs?: string | null; lang?: 'es' | 'en'; setup?: (repo: DemoRepository) => void; /** Switch Finances and Groceries on in the demo apartment (off by default since v0.7). */ modules?: boolean; /** Keep existing demo localStorage state (useful when switching users mid-test). */ preserveState?: boolean } = {}) {
  await i18n.changeLanguage(opts.lang ?? 'es');
  localStorage.setItem('rh.mode', 'demo');
  const repo = new DemoRepository(localStorage);
  if (!opts.preserveState) repo.reset();
  if (opts.modules) {
    const apt = (repo as unknown as { db: DemoDB }).db.apartments[0]!;
    Object.assign(apt, { finances_enabled: true, shopping_enabled: true });
  }
  opts.setup?.(repo);
  const who = opts.signedInAs === undefined ? VALENTINA.id : opts.signedInAs;
  if (who) repo.signInAs(who);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const utils = render(
    <AppProviders repository={repo} withServiceWorker={false}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { ...utils, repo, router };
}
