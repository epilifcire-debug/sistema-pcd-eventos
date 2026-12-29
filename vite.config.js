import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url)))

// servido pelo próprio servidor na Shard (raiz do domínio); a API fica em /api
export default defineConfig({
  base: '/',
  server: { proxy: { '/api': 'http://localhost:3000' } },
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [
    react(),
    // public/404.html e privacidade.html não passam pelo Vite: troca %APP_VERSION% depois do build
    {
      name: 'versao-no-dist',
      apply: 'build',
      writeBundle(opts) {
        for (const nome of ['404.html', 'privacidade.html']) {
          const f = resolve(opts.dir || 'dist', nome)
          if (existsSync(f)) writeFileSync(f, readFileSync(f, 'utf8').replaceAll('%APP_VERSION%', version))
        }
        // o servidor confere se o dist/ commitado é da mesma versão do package.json
        writeFileSync(resolve(opts.dir || 'dist', 'versao.txt'), version + '\n')
      },
    },
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icon-192.png', 'icon-512.png', 'logos/*.png', 'tema.js'],
      manifest: {
        name: 'Sistema PCD Eventos',
        short_name: 'PCD Eventos',
        lang: 'pt-BR',
        description: 'Cadastro, conferência e relatórios de PCD em eventos',
        theme_color: '#1e0b3f',
        background_color: '#f4f3f7',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: {
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/privacidade/, /^\/health/],
        globPatterns: ['**/*.{js,css,html,png,svg,woff2}'],
        runtimeCaching: [],
      },
    }),
  ],
})
