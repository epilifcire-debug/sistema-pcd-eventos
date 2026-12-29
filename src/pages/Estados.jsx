import { Component, useEffect, useState } from 'react'
import { RefreshCw, Home, Copy, Check } from 'lucide-react'
import { abrirApp } from '../lib/transicoes-login'
import { rampa } from '../lib/rampa'

// Telas de estado com a identidade do Sistema PCD (ingresso com canhoto): 404, erro e aviso de nova versão.

function Ingresso({ codigo, legenda, titulo, texto, children }) {
  return (
    <div className="ingresso-destaca flex overflow-hidden rounded-ingresso border border-gray-200 bg-white text-left shadow-[0_1px_2px_rgba(30,11,63,0.06)] dark:border-gray-700 dark:bg-gray-800">
      <div className="canhoto flex w-[110px] shrink-0 flex-col items-center justify-center gap-1 bg-tinta text-white">
        <span className="font-cartaz text-[56px] font-bold leading-[0.9]">{codigo}</span>
        <span className="text-[13px] opacity-80">{legenda}</span>
      </div>
      <div className="serrilha-v" />
      <div className="flex flex-1 flex-col justify-center gap-3 p-6">
        <h1 className="font-cartaz text-[32px] font-semibold leading-none text-tinta dark:text-white">{titulo}</h1>
        <p className="text-[15px] leading-relaxed text-gray-500 dark:text-gray-400">{texto}</p>
        <div className="flex flex-wrap gap-2">{children}</div>
        <div className="text-xs text-gray-500 dark:text-gray-400">
          <a href="https://www.efcsys.com" target="_blank" rel="noreferrer" className="hover:text-tinta">by: efcsys</a>
          <span className="ml-1.5">v{__APP_VERSION__}</span>
        </div>
      </div>
    </div>
  )
}

const btn = 'inline-flex min-h-[48px] items-center gap-2 rounded-md px-5 text-[15px] font-semibold'
const btnPrim = btn + ' bg-tinta text-white hover:bg-purple-800 dark:bg-purple-300 dark:text-gray-900'
const btnSec = btn + ' border border-gray-200 bg-white text-tinta dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100'

// 404 dentro do app (endereço com # que não existe)
export function NaoEncontrado() {
  return (
    <div className="mx-auto max-w-xl py-8">
      <Ingresso codigo="404" legenda="sem entrada" titulo="Esta página não existe"
        texto="O endereço pode ter mudado ou foi digitado com erro. Os cadastros continuam no lugar.">
        <a href="#" className={btnPrim}><Home className="h-4 w-4" /> Voltar ao início</a>
      </Ingresso>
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
    abrirApp(rampa, { anima: false }) // a camada da abertura não pode ficar por cima da tela de erro
  }
  render() {
    if (!this.state.erro) return this.props.children
    return (
      <div className="grid min-h-dvh place-items-center bg-gray-100 p-4 dark:bg-gray-900">
        <div className="w-full max-w-xl">
          <Ingresso codigo="!" legenda="parou aqui" titulo="Algo deu errado nesta tela"
            texto="Seus dados estão seguros. Recarregue para continuar. Se o problema voltar, avise o administrador.">
            <button onClick={() => window.location.reload()} className={btnPrim}><RefreshCw className="h-4 w-4" /> Recarregar a página</button>
            <button onClick={() => { window.location.hash = ''; window.location.reload() }} className={btnSec}><Home className="h-4 w-4" /> Ir para o início</button>
          </Ingresso>
          <DetalhesSuporte erro={this.state.erro} />
        </div>
      </div>
    )
  }
}

// Detalhe técnico recolhido, para mandar ao suporte (nunca o stack aberto na tela)
function DetalhesSuporte({ erro }) {
  const [copiado, setCopiado] = useState(false)
  const texto = [`Sistema PCD v${__APP_VERSION__}`, `Tela: ${window.location.hash || '#'}`, `Quando: ${new Date().toLocaleString('pt-BR')}`, `Erro: ${erro?.message || String(erro)}`].join('\n')
  async function copiar() {
    try { await navigator.clipboard.writeText(texto); setCopiado(true); setTimeout(() => setCopiado(false), 2000) } catch { /* sem permissão: o texto continua visível */ }
  }
  return (
    <details className="mt-3 rounded-painel border border-gray-200 bg-white px-4 py-3 text-sm dark:border-gray-700 dark:bg-gray-800">
      <summary className="min-h-[32px] cursor-pointer font-medium text-gray-600 dark:text-gray-300">Detalhes para o suporte</summary>
      <pre className="mt-2 whitespace-pre-wrap break-words text-xs text-gray-500 dark:text-gray-400">{texto}</pre>
      <button onClick={copiar} className="mt-2 inline-flex min-h-[40px] items-center gap-2 rounded-md border border-gray-200 px-3 font-medium dark:border-gray-700">
        {copiado ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />} {copiado ? 'Copiado' : 'Copiar detalhes'}
      </button>
    </details>
  )
}

// Aviso de nova versão do PWA: atualiza só quando a pessoa tocar (não interrompe uma conferência)
export function AvisoAtualizacao() {
  const [atualizar, setAtualizar] = useState(null)
  const [nova, setNova] = useState('')
  const [trocando, setTrocando] = useState(false)
  useEffect(() => {
    let vivo = true
    import('virtual:pwa-register')
      .then(({ registerSW }) => {
        const updateSW = registerSW({
          onNeedRefresh: () => {
            if (!vivo) return
            setAtualizar(() => updateSW)
            // versão que está esperando (o servidor manda o versao.txt sem cache); sem resposta, mostra só a atual
            fetch('/versao.txt', { cache: 'no-store' }).then((r) => (r.ok ? r.text() : '')).then((v) => vivo && setNova(v.trim())).catch(() => {})
          },
        })
      })
      .catch(() => {}) // sem suporte a service worker: segue como site normal
    return () => { vivo = false }
  }, [])
  if (!atualizar) return null
  return (
    <div className="no-print fixed inset-x-0 bottom-0 z-[70] p-3 pb-[max(env(safe-area-inset-bottom),12px)]" role="status">
      <div className="mx-auto flex max-w-md flex-col gap-3 rounded-painel bg-tinta p-4 text-white">
        <div className="flex items-start gap-3">
          <RefreshCw className="mt-0.5 h-5 w-5 shrink-0 text-green-300" />
          <div>
            <div className="font-semibold">Nova versão do Sistema PCD</div>
            <div className="mt-0.5 text-sm tabular-nums text-green-200">v{__APP_VERSION__}{nova && nova !== __APP_VERSION__ ? ` → v${nova}` : ''}</div>
            <div className="mt-0.5 text-sm text-gray-200">Marcações guardadas sem internet não se perdem ao atualizar.</div>
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <button onClick={() => setAtualizar(null)} disabled={trocando} className="min-h-[44px] rounded-md border border-white/30 px-4 text-sm">Depois</button>
          <button onClick={() => { setTrocando(true); atualizar(true) }} disabled={trocando} className="min-h-[44px] min-w-[150px] rounded-md bg-white px-4 text-sm font-semibold text-tinta">{trocando ? 'Atualizando…' : 'Atualizar agora'}</button>
        </div>
      </div>
    </div>
  )
}
