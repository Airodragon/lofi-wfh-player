import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const siteUrl = (process.env.VITE_SITE_URL ?? 'https://lofi-wfh.vercel.app').replace(/\/$/, '')

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'html-seo-env',
      transformIndexHtml(html) {
        return html.replaceAll('__SITE_URL__', siteUrl)
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
        ws: true,
      },
    },
  },
})
