import { useEffect, useRef, useState } from 'react'
import { X, User, Loader2 } from 'lucide-react'
import { urlFoto, urlFotoCache } from '../lib/api'
import { cx } from '../lib/utils'

export const Card = ({ className, children, ...p }) => (
  <div className={cx('bg-white dark:bg-gray-800 rounded-painel border border-gray-200 dark:border-gray-700', className)} {...p}>{children}</div>
)

const varBotao = {
  primario: 'bg-tinta text-white hover:bg-purple-800 dark:bg-purple-300 dark:text-gray-900 dark:hover:bg-purple-200',
  secundario: 'bg-white border border-gray-200 text-tinta hover:bg-gray-50 dark:bg-gray-800 dark:border-gray-700 dark:text-gray-100 dark:hover:bg-gray-700',
  verde: 'bg-tinta text-white hover:bg-purple-800 dark:bg-purple-300 dark:text-gray-900',
  laranja: 'bg-tinta text-white hover:bg-purple-800 dark:bg-purple-300 dark:text-gray-900',
  perigo: 'bg-white border border-red-700 text-red-700 hover:bg-red-50 dark:bg-gray-800 dark:border-red-300 dark:text-red-300',
  fantasma: 'hover:bg-gray-100 dark:hover:bg-gray-700 text-tinta dark:text-gray-200',
  contorno: 'border border-gray-200 bg-white hover:bg-gray-50 text-tinta dark:border-gray-700 dark:bg-gray-800 dark:hover:bg-gray-700 dark:text-gray-100',
}
export function Botao({ v = 'primario', className, carregando, children, ...p }) {
  return (
    <button
      className={cx(
        'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md px-4 py-2 text-[15px] font-semibold transition-colors disabled:opacity-50 disabled:pointer-events-none',
        varBotao[v], className
      )}
      disabled={carregando || p.disabled}
      {...p}
    >
      {carregando && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  )
}

export const inputCls =
  'w-full min-h-[44px] rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2.5 text-base text-tinta outline-none focus:ring-2 focus:ring-purple-600 disabled:opacity-50 dark:text-gray-100'

export function Campo({ label, obrigatorio, erro, className, children, ...p }) {
  return (
    <label className={cx('block', className)}>
      {label && (
        <span className="mb-2 block text-sm font-medium text-tinta dark:text-gray-200">
          {label} {obrigatorio && <span className="text-red-700 dark:text-red-300">*</span>}
        </span>
      )}
      {children || <input className={inputCls} {...p} />}
      {erro && <span className="mt-1 block text-sm text-red-700 dark:text-red-300">{erro}</span>}
    </label>
  )
}

export const Selecao = ({ className, children, ...p }) => (
  <select className={cx(inputCls, className)} {...p}>{children}</select>
)

export function Modal({ aberto, onFechar, titulo, children, largura = 'max-w-2xl' }) {
  useEffect(() => {
    if (!aberto) return
    const esc = (e) => e.key === 'Escape' && onFechar?.()
    window.addEventListener('keydown', esc)
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', esc); document.body.style.overflow = '' }
  }, [aberto, onFechar])
  if (!aberto) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-gray-950/60 p-0 sm:p-4" onClick={onFechar}>
      <div
        role="dialog" aria-modal="true" aria-label={titulo}
        className={cx('w-full bg-white dark:bg-gray-800 rounded-t-ingresso sm:rounded-ingresso border border-gray-200 dark:border-gray-700 max-h-[92vh] overflow-y-auto animate-[subir_.2s_ease-out]', largura)}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-5 py-3">
          <h3 className="text-[19px] font-semibold text-tinta dark:text-white">{titulo}</h3>
          <button onClick={onFechar} className="grid h-11 w-11 place-items-center rounded-md hover:bg-gray-100 dark:hover:bg-gray-700" aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  )
}

export function Confirmar({ aberto, titulo, texto, onSim, onNao, perigo = true, textoSim = 'Confirmar' }) {
  const [ok, setOk] = useState(false)
  return (
    <Modal aberto={aberto} onFechar={onNao} titulo={titulo} largura="max-w-md">
      <p className="text-sm text-gray-600 dark:text-gray-300">{texto}</p>
      <div className="mt-5 flex justify-end gap-2">
        <Botao v="secundario" onClick={onNao}>Cancelar</Botao>
        <Botao v={perigo ? 'perigo' : 'primario'} carregando={ok} onClick={async () => { setOk(true); try { await onSim() } finally { setOk(false) } }}>
          {textoSim}
        </Botao>
      </div>
    </Modal>
  )
}

// Situação: ponto colorido + texto na cor "-ink" do design system (sem etiqueta pastel)
const corBadge = {
  roxo: ['bg-purple-600', 'text-purple-600 dark:text-purple-300'],
  verde: ['bg-green-500', 'text-green-700 dark:text-green-300'],
  laranja: ['bg-orange-500', 'text-orange-700 dark:text-orange-300'],
  cinza: ['bg-gray-400', 'text-gray-500 dark:text-gray-400'],
  vermelho: ['bg-red-500', 'text-red-700 dark:text-red-300'],
  azul: ['bg-purple-600', 'text-purple-600 dark:text-purple-300'],
}
export const Badge = ({ cor = 'roxo', className, children }) => (
  <span className={cx('inline-flex items-center gap-1.5 text-sm font-medium', corBadge[cor][1], className)}>
    <span className={cx('h-2 w-2 shrink-0 rounded-full', corBadge[cor][0])} aria-hidden="true" />{children}
  </span>
)

// Foto vinda do bucket privado (URL assinada, carregada sob demanda)
export function Foto({ path, nome, className = 'h-12 w-12', onClick }) {
  const [url, setUrl] = useState(() => urlFotoCache(path))
  useEffect(() => {
    let vivo = true
    if (!path) return setUrl(null)
    urlFoto(path).then((u) => vivo && setUrl(u))
    return () => { vivo = false }
  }, [path])
  return url ? (
    <img src={url} alt={nome || 'Foto'} loading="lazy" onClick={onClick}
      className={cx('rounded-full object-cover bg-gray-200 shrink-0', onClick && 'cursor-zoom-in', className)} />
  ) : (
    <div className={cx('rounded-full bg-purple-50 dark:bg-gray-700 grid place-items-center shrink-0 text-purple-600 dark:text-purple-300', className)}>
      <User className="h-1/2 w-1/2" />
    </div>
  )
}

// Lista de 20 em 20: só os 20 primeiros aparecem (e só as fotos deles baixam); quando o fim chega na tela, entram mais 20.
// `chave` volta para os 20 primeiros quando a busca ou o filtro muda.
export function useAosPoucos(lista, chave, passo = 20) {
  const [n, setN] = useState(passo)
  const fim = useRef(null)
  useEffect(() => setN(passo), [chave, passo])
  const falta = lista.length - n
  useEffect(() => {
    const el = fim.current
    if (!el || falta <= 0 || !('IntersectionObserver' in window)) return
    const obs = new IntersectionObserver(([e]) => e.isIntersecting && setN((x) => x + passo), { rootMargin: '300px' })
    obs.observe(el)
    return () => obs.disconnect()
  }, [falta, passo])
  const maisBotao = falta > 0 && (
    <div ref={fim} className="p-3 text-center">
      <Botao v="secundario" onClick={() => setN((x) => x + passo)}>Carregar mais ({falta})</Botao>
    </div>
  )
  return [lista.slice(0, n), maisBotao]
}

// Esqueleto no formato de uma lista de cartões (foto + duas linhas), enquanto a primeira carga não chega.
// Só aparece se demorar mais de 150 ms; leitor de tela ouve só o texto.
export function EsqueletoLista({ linhas = 5, texto = 'Carregando…' }) {
  const [mostrar, setMostrar] = useState(false)
  useEffect(() => { const t = setTimeout(() => setMostrar(true), 150); return () => clearTimeout(t) }, [])
  return (
    <div aria-busy="true">
      <span className="sr-only">{texto}</span>
      {mostrar && (
        <Card className="divide-y divide-gray-100 dark:divide-gray-700" aria-hidden="true">
          {Array.from({ length: linhas }, (_, i) => (
            <div key={i} className="flex items-center gap-3 p-4">
              <div className="sk h-12 w-12 shrink-0 !rounded-full" />
              <div className="flex-1 space-y-2"><div className="sk h-4 w-2/5" /><div className="sk h-3 w-1/4" /></div>
            </div>
          ))}
        </Card>
      )}
    </div>
  )
}

export const Vazio = ({ children }) => (
  <div className="py-12 text-center text-[15px] text-gray-500 dark:text-gray-400">{children}</div>
)

// Número que rola do valor anterior até o novo em 300 ms (tabular, sem pular de largura).
// Com "reduzir movimento", ou quando não é número, mostra direto.
export function Numero({ valor }) {
  const [mostra, setMostra] = useState(valor)
  const atual = useRef(valor)
  useEffect(() => {
    const de = Number(atual.current), ate = Number(valor)
    atual.current = valor
    if (!Number.isFinite(de) || !Number.isFinite(ate) || de === ate || matchMedia('(prefers-reduced-motion: reduce)').matches) return setMostra(valor)
    let quadro, t0
    const passo = (agora) => {
      t0 ??= agora
      const t = Math.min(1, (agora - t0) / 300)
      setMostra(Math.round(de + (ate - de) * (1 - (1 - t) ** 3)))
      if (t < 1) quadro = requestAnimationFrame(passo)
    }
    quadro = requestAnimationFrame(passo)
    return () => cancelAnimationFrame(quadro)
  }, [valor])
  return <span className="tabular-nums">{mostra}</span>
}

export function Contador({ rotulo, valor, cor = 'text-tinta dark:text-white' }) {
  return (
    <Card className="p-4">
      <div className={cx('font-cartaz text-[40px] font-bold leading-none', cor)}><Numero valor={valor} /></div>
      <div className="mt-1 text-sm text-gray-500 dark:text-gray-400">{rotulo}</div>
    </Card>
  )
}

export function Titulo({ icone: I, children, acao }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <h1 className="font-cartaz text-[40px] font-semibold leading-none text-tinta dark:text-white">
        {children}
      </h1>
      {acao}
    </div>
  )
}
