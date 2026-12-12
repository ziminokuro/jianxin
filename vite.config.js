import { notices } from './tools/notices.mjs'
import { offlineShell } from './tools/offline.mjs'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
const upstream = 'http://127.0.0.1:' + (process.env.PORT || 8787)
export default defineConfig({
  plugins: [vue(), notices(), offlineShell()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/katex/')) return 'katex'
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: Object.fromEntries(
      ['/client/ws', '/onebot/v11/ws', '/api', '/media'].map((path) => [
        path,
        { target: upstream, ws: true },
      ]),
    ),
  },
})
