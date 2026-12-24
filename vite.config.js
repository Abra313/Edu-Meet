import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['edu-meet-logo.png', 'onboarding-welcome.png', 'onboarding-platform.png', 'onboarding-classroom.png', 'google-play-badge.png', 'app-store-badge.svg'],
      manifest: {
        name: 'Edu-Meet',
        short_name: 'Edu-Meet',
        description: 'Edu-Meet school management system for administrators, teachers, students, and parents.',
        theme_color: '#0C2B58',
        background_color: '#F3F7FC',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        icons: [
          { src: '/edu-meet-logo.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
          { src: '/edu-meet-logo.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: {
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
        globPatterns: ['**/*.{js,css,html,svg,png,jpg,ico,woff2,pdf}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        navigateFallback: 'offline.html',
        navigateFallbackDenylist: [/\/api\//, /\/supabase\//],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.hostname.includes('supabase.co'),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'edu-meet-supabase-cache',
              networkTimeoutSeconds: 8,
              cacheableResponse: { statuses: [0, 200] },
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
          {
            urlPattern: ({ request }) => request.destination === 'image',
            handler: 'CacheFirst',
            options: {
              cacheName: 'edu-meet-images',
              cacheableResponse: { statuses: [0, 200] },
              expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
        ],
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
});
