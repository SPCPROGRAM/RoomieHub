import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import vercel from './vercel.json' with { type: 'json' };

// `vite preview` serves the same security headers as Vercel (minus HTTPS-only ones), so the e2e
// tests catch Content-Security-Policy violations before they reach production.
const previewHeaders = Object.fromEntries(
  (vercel.headers.find((h) => h.source === '/(.*)')?.headers ?? [])
    .filter((h) => h.key !== 'Strict-Transport-Security')
    .map((h) => [h.key, h.value.replace(/; upgrade-insecure-requests/, '')]),
);

export default defineConfig({
  preview: { headers: previewHeaders },
  define: { __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '1.0.0') },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // 'prompt' lets the user decide when to reload into a new version (see UpdatePrompt).
      registerType: 'prompt',
      includeAssets: ['favicon.ico', 'favicon.svg', 'apple-touch-icon-180x180.png'],
      manifest: {
        id: '/',
        name: 'RoomieHub',
        short_name: 'RoomieHub',
        description: 'Tu gente. Un hogar. Todo organizado.',
        lang: 'es',
        dir: 'ltr',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        theme_color: '#f6f6f3',
        background_color: '#f6f6f3',
        categories: ['lifestyle', 'productivity', 'finance'],
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          // v0.7: the three long-press actions on the Android icon (the manifest has one language: Spanish)
          { name: 'Marcar tarea', short_name: 'Marcar', description: 'Marcar una tarea con hora exacta', url: '/?mark=1', icons: [{ src: 'pwa-192x192.png', sizes: '192x192' }] },
          { name: 'Mis tareas de hoy', short_name: 'Mis tareas', url: '/chores?mine=1', icons: [{ src: 'pwa-192x192.png', sizes: '192x192' }] },
          { name: 'Reportar daño', short_name: 'Daño', url: '/maintenance?new=1', icons: [{ src: 'pwa-192x192.png', sizes: '192x192' }] },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
        // push notifications + click handling (public/push-sw.js)
        importScripts: ['push-sw.js'],
        // API traffic (Supabase) is never cached by the service worker: data offline
        // comes from the app's own read-only snapshot, so nothing stale is shown as fresh.
        navigateFallbackDenylist: [/^\/api\//],
      },
      devOptions: { enabled: false },
    }),
  ],
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 800,
    rolldownOptions: {
      output: {
        // Vendor code in stable chunks (manualChunks in Rollup terms): it changes far less often than
        // the app, so phones keep it cached across releases. Each one loads only when something uses it.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 30 },
            { name: 'router', test: /node_modules[\\/]react-router[\\/]/, priority: 20 },
            { name: 'i18n', test: /node_modules[\\/](i18next|react-i18next)[\\/]/, priority: 20 },
            { name: 'supabase', test: /node_modules[\\/](@supabase|iceberg-js)[\\/]/, priority: 20 },
            { name: 'forms', test: /node_modules[\\/](zod|react-hook-form|@hookform)[\\/]/, priority: 20 },
          ],
        },
      },
    },
  },
});
