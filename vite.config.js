import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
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
        globPatterns: ['**/*.{js,css,html,svg,png,jpg,ico,woff2}'],
        navigateFallback: 'offline.html',
        navigateFallbackDenylist: [/\/api\//, /\/supabase\//],
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
});
