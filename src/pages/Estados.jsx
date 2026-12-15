import { Component, useEffect, useState } from 'react'
import { RefreshCw, Home, Sparkles } from 'lucide-react'

// Telas de estado com a identidade do Sistema PCD: 404, erro e aviso de nova versão.

const FUNDO = { background: 'linear-gradient(135deg,#8338ec,#ff006e,#ffbe0b)' }

function Moldura({ titulo, texto, children, codigo }) {
  return (
    <div className="grid min-h-screen place-items-center p-4" style={FUNDO}>
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-xl dark:bg-gray-800">
        <img src="./logos/point.png" alt="Point do Ingresso" className="mx-auto mb-3 h-20 w-20 object-contain" />
        {codigo && <div className="mb-1 text-5xl font-black tracking-tight text-purple-600">{codigo}</div>}
        <h1 className="mb-2 text-lg font-bold text-gray-900 dark:text-white">{titulo}</h1>
        <p className="mb-5 text-sm text-gray-500 dark:text-gray-400">{texto}</p>
        <div className="flex flex-wrap justify-center gap-2">{children}</div>
        <a href="https://www.efcsys.com" target="_blank" rel="noreferrer" className="mt-6 block text-xs text-gray-400 hover:text-gray-600">by: efcsys</a>
        <span className="block text-[10px] text-gray-400 opacity-70">v{__APP_VERSION__}</span>
      </div>
    </div>
  )
}

const btn = 'inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition active:scale-[.98]'

// 404 dentro do app (endereço com # que não existe)
export function NaoEncontrado() {
  return (
    <div className="mx-auto max-w-md py-10 text-center">
      <div className="text-6xl font-black text-purple-600">404</div>
      <h2 className="mt-2 text-xl font-bold">Página não encontrada</h2>
      <p className="mt-1 text-sm text-gray-500">Esse endereço não existe no Sistema PCD.</p>
      <a href="#" className={btn + ' mt-5 bg-gradient-to-r from-purple-600 to-pink-500 text-white'}>
        <Home className="h-4 w-4" /> Voltar ao início
      </a>
      <span className="mt-4 block text-[10px] text-gray-400 opacity-70">v{__APP_VERSION__}</span>
    </div>
  )
}

// Tela de erro: segura qualquer falha das telas para não ficar branco
export class LimiteDeErro extends Component {
  constructor(props) {
    super(props)
    this.state = { erro: null }
  }
  static getDerivedStateFromError(erro) {
    return { erro }
  }
  componentDidCatch(erro, info) {
    console.error('Sistema PCD — erro na tela:', erro, info?.componentStack)
  }
  render() {
    if (!this.state.erro) return this.props.children
    return (
      <Moldura titulo="Algo deu errado nesta tela" texto="Seus dados estão seguros. Recarregue para continuar; se o problema voltar, avise o administrador.">
        <button onClick={() => window.location.reload()} className={btn + ' bg-gradient-to-r from-purple-600 to-pink-500 text-white'}>
          <RefreshCw className="h-4 w-4" /> Recarregar
        </button>
        <button onClick={() => { window.location.hash = ''; window.location.reload() }} className={btn + ' bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-100'}>
          <Home className="h-4 w-4" /> Início
        </button>
      </Moldura>
    )
  }
}

// Aviso de nova versão do PWA: atualiza só quando a pessoa tocar (não interrompe uma conferência)
export function AvisoAtualizacao() {
  const [atualizar, setAtualizar] = useState(null)
  useEffect(() => {
    let vivo = true
    import('virtual:pwa-register')
      .then(({ registerSW }) => {
        const updateSW = registerSW({ onNeedRefresh: () => vivo && setAtualizar(() => updateSW) })
      })
      .catch(() => {}) // sem suporte a service worker: segue como site normal
    return () => { vivo = false }
  }, [])
  if (!atualizar) return null
  return (
    <div className="fixed inset-x-0 bottom-0 z-[70] p-3 pb-[max(env(safe-area-inset-bottom),12px)] no-print">
      <div className="mx-auto flex max-w-md items-center gap-3 rounded-2xl p-3 text-white shadow-2xl" style={FUNDO}>
        <Sparkles className="h-6 w-6 shrink-0" />
        <div className="min-w-0 flex-1 text-sm">
          <div className="font-semibold">Nova versão do Sistema PCD</div>
          <div className="text-xs opacity-90">Atualize quando não estiver no meio de uma conferência.</div>
        </div>
        <button onClick={() => atualizar(true)} className="shrink-0 rounded-lg bg-white px-3 py-2 text-sm font-semibold text-purple-700">Atualizar</button>
        <button onClick={() => setAtualizar(null)} className="shrink-0 rounded-lg px-2 py-2 text-xs opacity-90" aria-label="Depois">Depois</button>
      </div>
    </div>
  )
}
