import { useEffect, useRef, useState } from 'react'
import './otp.css'

// Onde cada caixa termina para formar o visto (em px, a partir do centro dela): pontos sobre o traço do visto
const VISTO = [[-34, 2], [-22, 13], [-10, 24], [6, 9], [22, -6], [38, -22]]

// Código de 6 números do WhatsApp. Um input de verdade fica por cima das caixas (colar, teclado numérico
// e o preenchimento automático de código do celular funcionam). estado: digitando | conferindo | erro | ok
export default function CodigoOtp({ valor, onChange, estado = 'digitando', onFimOk }) {
  const input = useRef(null)
  const [entrando, setEntrando] = useState(true) // pontos viram caixas só na primeira vez
  useEffect(() => {
    input.current?.focus()
    const t = setTimeout(() => setEntrando(false), 800)
    return () => clearTimeout(t)
  }, [])
  useEffect(() => {
    if (estado !== 'ok') return
    const reduzir = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const t = setTimeout(() => onFimOk?.(), reduzir ? 0 : 1650)
    return () => clearTimeout(t)
  }, [estado]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (estado === 'erro') input.current?.focus() }, [estado])

  const largura = window.innerWidth <= 360 ? 46 : 52 // caixa + espaço, igual ao CSS
  return (
    <div className={`otp${entrando && estado === 'digitando' ? ' otp--entrada' : ''} otp--${estado}`} onClick={() => input.current?.focus()}>
      <input ref={input} className="otp-input" value={valor} aria-label="Código de 6 números"
        inputMode="numeric" autoComplete="one-time-code" maxLength={6} disabled={estado === 'conferindo' || estado === 'ok'}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))} />
      {Array.from({ length: 6 }, (_, i) => {
        const [x, y] = VISTO[i]
        const dx = x - (i - 2.5) * largura
        return (
          <div key={i} aria-hidden="true" className={`otp-caixa${estado === 'digitando' && i === Math.min(valor.length, 5) ? ' ativa' : ''}`}
            style={{ '--i': i, '--dx': `${dx}px`, '--dy': `${y}px` }}>
            {valor[i] ? <span key={valor[i] + i} className="otp-digito">{valor[i]}</span> : null}
          </div>
        )
      })}
      <svg className="otp-visto" viewBox="0 0 92 64" aria-hidden="true"><path d="M12 34 L36 56 L84 10" /></svg>
    </div>
  )
}
