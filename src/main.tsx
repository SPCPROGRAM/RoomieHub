import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { i18nReady } from './i18n';
import './index.css';
import { AppProviders } from './App';
import { routes } from './router/routes';
import { installGlobalErrorLog } from './lib/errorLog';

installGlobalErrorLog();

const router = createBrowserRouter(routes);

// English is fetched before the first render when it is the language in use (Spanish is in the bundle)
void i18nReady.finally(() =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AppProviders>
        <RouterProvider router={router} />
      </AppProviders>
    </StrictMode>,
  ),
);
