import preact from '@preact/preset-vite';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import { VitePWA } from 'vite-plugin-pwa';

const IS_GH_PAGES =
  Boolean(
    (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
      ?.GITHUB_ACTIONS,
  );
const BASE = IS_GH_PAGES ? '/jp-los/' : '/';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_');
  const devHost = env.VITE_DEV_HOST?.trim() || '0.0.0.0';

  return {
    base: BASE,
    server: {
      host: devHost,
      port: 3000,
      hmr: process.env.DISABLE_HMR === 'true' || Boolean(process.env.K_SERVICE) ? false : undefined,
    },
    preview: {
      host: devHost,
      port: 3000,
    },
  plugins: [
    preact(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: [
        'favicon.svg',
        'icon.svg',
        'apple-touch-icon.png',
        'icon-192.png',
        'icon-512.png',
        'icon-512-maskable.png',
      ],
      manifest: {
        name: '静 · Life OS (JP28)',
        short_name: 'Life OS',
        description: 'Автономная личная система для переезда в Японию: деньги, дела, японский, .NET, хроника',
        lang: 'ru',
        start_url: BASE,
        scope: BASE,
        display: 'standalone',
        orientation: 'any',
        background_color: '#0E1311',
        theme_color: '#0E1311',
        share_target: {
          action: BASE,
          method: 'GET',
          params: {
            title: 'share_title',
            text: 'share_text',
            url: 'share_url',
          },
        },
        icons: [
          { src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          {
            src: 'icon-512-maskable.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // В precache попадает только оболочка, иконки и лёгкий сабсет IBM Plex Sans.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Тяжёлый Noto Serif JP и декоративные кадры не входят в precache.
        globIgnores: ['bg/**', 'fonts/noto-serif-jp/**'],
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern: ({ url }) =>
              url.pathname.startsWith(`${BASE}fonts/noto-serif-jp/`) ||
              url.pathname.startsWith(`${BASE}bg/`),
            handler: 'CacheFirst',
            options: {
              cacheName: 'jp-los-runtime-static',
              expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
    test: {
      include: ['tests/**/*.test.ts'],
      environment: 'node',
    },
  };
});