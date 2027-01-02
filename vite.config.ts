import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

export const alias = { '@domain': path('./packages/domain/index.ts'), '@': path('./apps/web/src') };

export default defineConfig({
  root: path('./apps/web'),
  envDir: path('.'),
  resolve: { alias },
  build: { outDir: path('./dist'), emptyOutDir: true, sourcemap: false },
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      manifest: {
        name: 'Splitify',
        short_name: 'Splitify',
        description: 'Split daily bills with the people you live with.',
        theme_color: '#f3f4f3',
        background_color: '#f3f4f3',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2,png}'],
        // Google sign-in lives below this path and must always reach the network.
        navigateFallbackDenylist: [/^\/__\//],
      },
    }),
  ],
});
