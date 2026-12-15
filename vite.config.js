import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url)))

// base './' funciona no GitHub Pages (subpasta) e em domínio próprio
export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [
    react(),
    // public/404.html não passa pelo Vite: troca %APP_VERSION% depois do build
    {
      name: 'versao-no-404',
      apply: 'build',
      writeBundle(opts) {
        const f = resolve(opts.dir || 'dist', '404.html')
        if (existsSync(f)) writeFileSync(f, readFileSync(f, 'utf8').replaceAll('%APP_VERSION%', version))
      },
    },
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icon-192.png', 'icon-512.png', 'logos/*.png'],
      manifest: {
        name: 'Sistema PCD Eventos',
        short_name: 'PCD Eventos',
        lang: 'pt-BR',
        description: 'Cadastro, conferência e relatórios de PCD em eventos',
        theme_color: '#8338ec',
        background_color: '#f3f4f6',
        display: 'standalone',
        start_url: './',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: { navigateFallback: null, runtimeCaching: [] },
    }),
  ],
})
