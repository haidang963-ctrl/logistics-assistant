import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  build: { chunkSizeWarningLimit: 1200 },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.png', 'brand-mark.png', 'apple-touch-icon.png', 'sw-notify.js'],
      manifest: {
        name: 'Logistics Assistant',
        short_name: 'Logistics',
        description: 'Quản lý vận tải và điều phối',
        theme_color: '#152c4a',
        background_color: '#f4f6f9',
        display: 'standalone',
        // Cài trên laptop: thanh trên của app liền với nút thu nhỏ / phóng to / đóng của Windows
        display_override: ['window-controls-overlay', 'standalone'],
        start_url: '/',
        scope: '/',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // App shell is cached; booking data always comes live from Supabase.
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: '/index.html',
        // Phase 2B: open the right reminder when a system notification is tapped
        importScripts: ['sw-notify.js'],
        // Xem khi mất mạng (Dang 21/12): giữ bản sao lần đọc gần nhất của các bảng này (src/lib/offline.ts OFFLINE_TABLES).
        // Có mạng thì luôn lấy mới. Giữ cả giá mua, báo giá (Dang 28/12/2026). Không giữ lịch sử thay đổi. Đăng xuất là xoá.
        runtimeCaching: [{
          // Phải khớp từ đầu địa chỉ: máy chủ Supabase khác tên miền với app, workbox bỏ qua nếu chỉ khớp ở giữa (lỗi tới 28/12/2026)
          urlPattern: /^https?:\/\/[^/]+(?:\/sb)?\/rest\/v1\/(bookings|booking_units|reminders|brotex_containers_v|unit_trips|drivers|customers|suppliers|locations|vehicle_types|organization_members|organizations|profiles|notifications|quarantine_lots|port_fees|supplier_rates|customer_quotes|customer_quote_lines|unit_buy_prices)\?/,
          method: 'GET',
          handler: 'NetworkFirst',
          options: {
            cacheName: 'la-data',
            networkTimeoutSeconds: 10,
            matchOptions: { ignoreVary: true },
            cacheableResponse: { statuses: [200] },
            expiration: { maxEntries: 1500, maxAgeSeconds: 30 * 24 * 3600 },
          },
        }],
      },
    }),
  ],
})
