/** @type {import('tailwindcss').Config} */
// Cores do design system Point do Ingresso (tinta roxa, violeta, turquesa, laranja, rosa).
// As escalas padrão do Tailwind foram trocadas para todas as telas herdarem a identidade.
const roxo = { 50: '#f1ecfd', 100: '#e6dcfc', 200: '#cbb6fa', 300: '#a27bff', 400: '#8a5cf0', 500: '#7038e6', 600: '#5b21d6', 700: '#4a17b3', 800: '#3a1290', 900: '#1e0b3f', 950: '#140a2c' }
const turquesa = { 50: '#e7f7f3', 100: '#c9efe6', 200: '#97dfcd', 300: '#5fdcc2', 400: '#2cc3a6', 500: '#12a58c', 600: '#0e8a75', 700: '#0a6e5d', 800: '#085649', 900: '#063f36', 950: '#032720' }
const laranja = { 50: '#fff4e6', 100: '#ffe3c2', 200: '#ffc98a', 300: '#ffb869', 400: '#ff9e3d', 500: '#f7860f', 600: '#d9700a', 700: '#9a4b06', 800: '#7a3b05', 900: '#5c2c04', 950: '#3a1b02' }
const rosa = { 50: '#fdeaf1', 100: '#fbd0e0', 200: '#f7a3c1', 300: '#ff86b0', 400: '#ff4d8d', 500: '#e8246e', 600: '#c7175d', 700: '#ad1150', 800: '#8c0d41', 900: '#6b0a32', 950: '#45061f' }
const cinza = { 50: '#faf9fc', 100: '#f4f3f7', 200: '#e2dfea', 300: '#cfcadb', 400: '#9a93ad', 500: '#5b5470', 600: '#4a4360', 700: '#2f2547', 800: '#1b1230', 900: '#110a22', 950: '#0b0617' }

export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        gray: cinza, purple: roxo, violet: roxo, blue: roxo, indigo: roxo,
        green: turquesa, emerald: turquesa, teal: turquesa,
        orange: laranja, amber: laranja, yellow: laranja,
        red: rosa, pink: rosa,
        tinta: '#1e0b3f', papel: '#f4f3f7', linha: '#e2dfea',
      },
      fontFamily: {
        sans: ['Onest', 'system-ui', 'sans-serif'],
        cartaz: ['"Big Shoulders Display"', '"Arial Narrow"', 'sans-serif'],
      },
      borderRadius: { painel: '10px', ingresso: '16px' },
    },
  },
  plugins: [],
  // hover só em mouse: no celular o estilo de hover não fica preso depois do toque
  future: { hoverOnlyWhenSupported: true },
}
