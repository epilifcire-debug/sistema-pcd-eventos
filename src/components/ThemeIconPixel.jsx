import { useEffect, useRef, useState } from 'react'
import { cx } from '../lib/utils'
import './theme-switch-pixel.css'

/**
 * "Pixel Ícone" (efcsys-skills → skills/efeitos-site): botão de tema só com o ícone.
 * O sol em pixel art se desfaz e se remonta como lua no mesmo lugar (e o contrário).
 */

const STORAGE_KEY = 'tema' // mesma chave do public/tema.js (anti-piscar)
const GRID = 16
const C = 7.5
const COR_CLARO = [29, 28, 34]
const COR_ESCURO = [255, 255, 255]

function bitmap(fn) {
  const pts = []
  for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) if (fn(x, y)) pts.push([x, y])
  return pts
}

const SOL = bitmap((x, y) => {
  const dx = x - C, dy = y - C, d = Math.hypot(dx, dy)
  if (d <= 3.2) return true
  const raio = Math.abs(dx) < 0.6 || Math.abs(dy) < 0.6 || Math.abs(Math.abs(dx) - Math.abs(dy)) < 0.6
  return raio && d >= 5 && d <= 7
})

const LUA = bitmap((x, y) => {
  const crescente = Math.hypot(x - 6.5, y - 8.5) <= 5.2 && Math.hypot(x - 9.5, y - 6) > 4.3
  const estrela = (x === 13 && y >= 1 && y <= 5) || (y === 3 && x >= 11 && x <= 15)
  return crescente || estrela || (x === 11 && y === 7)
})

function temaInicialEscuro() {
  try {
    const t = localStorage.getItem(STORAGE_KEY)
    return t === 'dark' || t === 'escuro' // 'escuro' = valor da versão anterior do app
  } catch {
    return false
  }
}

function aplicarTema(escuro) {
  document.documentElement.classList.toggle('dark', escuro)
  // cor do topo do celular acompanha o tema do app (as duas tags, clara e escura)
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', escuro ? '#1b1230' : '#ffffff'))
  try { localStorage.setItem(STORAGE_KEY, escuro ? 'dark' : 'light') } catch { /* modo privado */ }
}

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
const lerp = (a, b, t) => a + (b - a) * t

export default function ThemeIconPixel({ className }) {
  const [escuro, setEscuro] = useState(temaInicialEscuro)
  const canvasRef = useRef(null)
  const raf = useRef(0)

  function desenhar(pontos, cor) {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!ctx) return
    const cel = canvas.width / GRID
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = `rgb(${cor.join(',')})`
    for (const [x, y, a] of pontos) {
      ctx.globalAlpha = a
      ctx.fillRect(x * cel, y * cel, cel * 0.9, cel * 0.9)
    }
    ctx.globalAlpha = 1
  }

  useEffect(() => {
    aplicarTema(escuro)
    const canvas = canvasRef.current
    if (canvas) canvas.width = canvas.height = Math.round(22 * Math.min(window.devicePixelRatio || 1, 3))
    desenhar((escuro ? LUA : SOL).map(([x, y]) => [x, y, 1]), escuro ? COR_ESCURO : COR_CLARO)
    return () => cancelAnimationFrame(raf.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function animar(de, para, paraEscuro) {
    cancelAnimationFrame(raf.current)
    const c0 = paraEscuro ? COR_CLARO : COR_ESCURO
    const c1 = paraEscuro ? COR_ESCURO : COR_CLARO
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      desenhar(para.map(([x, y]) => [x, y, 1]), c1)
      return
    }
    const n = Math.max(de.length, para.length)
    const parts = Array.from({ length: n }, (_, i) => {
      const ang = Math.random() * Math.PI * 2
      const r = 3 + Math.random() * 6
      return {
        a: de[i % de.length], b: para[i % para.length], s: [C + Math.cos(ang) * r, C + Math.sin(ang) * r],
        atraso: Math.random() * 0.25, some: i >= para.length, surge: i >= de.length,
      }
    })
    const inicio = performance.now()
    const frame = (agora) => {
      const T = Math.min(1, (agora - inicio) / 900)
      const cor = c0.map((v, i) => Math.round(lerp(v, c1[i], ease(T))))
      desenhar(parts.map((p) => {
        const t = Math.min(1, Math.max(0, (T - p.atraso) / 0.75))
        const ida = t < 0.5
        const k = ease(ida ? t * 2 : (t - 0.5) * 2)
        const [o, d] = ida ? [p.a, p.s] : [p.s, p.b]
        return [lerp(o[0], d[0], k), lerp(o[1], d[1], k), p.some ? 1 - t : p.surge ? t : 1]
      }), cor)
      if (T < 1) raf.current = requestAnimationFrame(frame)
    }
    raf.current = requestAnimationFrame(frame)
  }

  function alternar() {
    const novo = !escuro
    setEscuro(novo)
    aplicarTema(novo)
    animar(novo ? SOL : LUA, novo ? LUA : SOL, novo)
  }

  return (
    <button type="button" role="switch" aria-checked={escuro} aria-label="Modo escuro"
      title={escuro ? 'Mudar para o modo claro' : 'Mudar para o modo escuro'}
      onClick={alternar} className={cx('theme-switch theme-switch--icone', className)} data-escuro={escuro}>
      <span className="theme-switch__knob">
        <canvas ref={canvasRef} aria-hidden="true" style={{ width: 22, height: 22, imageRendering: 'pixelated' }} />
      </span>
    </button>
  )
}
