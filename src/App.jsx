import { useEffect, useMemo, useState } from 'react'
import {
  Users, UserPlus, Calendar, ClipboardCheck, BarChart3, UserCog, SlidersHorizontal,
  LogOut, RefreshCw, CheckCircle2, AlertCircle, WifiOff, CloudUpload, Menu, X,
} from 'lucide-react'
import { useApp } from './lib/store'
import { cx, nomeDeLogin } from './lib/utils'
import { Botao, Card, Campo, EsqueletoLista } from './components/ui'
import Login from './pages/Login'
import Lista from './pages/Lista'
import Novo from './pages/Novo'
import Calendario from './pages/Calendario'
import Eventos from './pages/Eventos'
import Conferencia from './pages/Conferencia'
import Relatorios from './pages/Relatorios'
import BancoDeDados from './pages/BancoDeDados'
import Impressao from './pages/Impressao'
import Usuarios from './pages/Usuarios'
import Configuracoes from './pages/Configuracoes'
import { NaoEncontrado } from './pages/Estados'
import ThemeIconPixel from './components/ThemeIconPixel'
import { transicaoTela, abrirApp } from './lib/transicoes-login'
import { rampa, CORES_RAMPA } from './lib/rampa'

const PaginaConferidos = () => <Conferencia tipo="conferido" />
const PaginaAbada = () => <Conferencia tipo="abada" />

// Telas (o endereço continua o mesmo de antes: #List, #Conferidos…) agrupadas em 7 itens de menu
const TELAS = {
  List: { comp: Lista, dados: true, pode: (a) => a.isStaff },
  New: { comp: Novo, pode: (a) => a.isStaff },
  Events: { comp: Eventos, dados: true, pode: (a) => a.isStaff, aba: 'Lista' },
  Calendar: { comp: Calendario, dados: true, pode: (a) => a.isStaff, aba: 'Calendário' },
  Conferidos: { comp: PaginaConferidos, dados: true, pode: (a) => a.isStaff || (a.isLeitor && a.profile.acesso_conferidos), aba: 'Entrada', offline: true },
  RetiradaAbada: { comp: PaginaAbada, dados: true, pode: (a) => a.isStaff || (a.isLeitor && a.profile.acesso_abada), aba: 'Abadá', offline: true },
  Relatorios: { comp: Relatorios, dados: true, pode: (a) => a.isStaff, aba: 'Relatórios' },
  Reports: { comp: Impressao, dados: true, pode: (a) => a.isStaff, aba: 'Impressão e backup' },
  Usuarios: { comp: Usuarios, pode: (a) => a.isStaff },
  Configuracoes: { comp: Configuracoes, pode: (a) => a.isAdmin, aba: 'Geral' },
  BancoDeDados: { comp: BancoDeDados, pode: (a) => a.isAdmin, aba: 'Banco de dados' },
}
const MENU = [
  { rotulo: 'Cadastros', icone: Users, telas: ['List'] },
  { rotulo: 'Novo cadastro', curto: 'Novo', icone: UserPlus, telas: ['New'] },
  { rotulo: 'Eventos', icone: Calendar, telas: ['Events', 'Calendar'] },
  { rotulo: 'Conferência', icone: ClipboardCheck, telas: ['Conferidos', 'RetiradaAbada'] },
  { rotulo: 'Relatórios', icone: BarChart3, telas: ['Relatorios', 'Reports'] },
  { rotulo: 'Usuários', icone: UserCog, telas: ['Usuarios'] },
  { rotulo: 'Configurações', icone: SlidersHorizontal, telas: ['Configuracoes', 'BancoDeDados'] },
]

function useHash() {
  const ler = () => (window.location.hash || '').replace('#', '').split('?')[0]
  const [h, setH] = useState(ler)
  useEffect(() => {
    const f = () => setH(ler())
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])
  return h
}

function TrocarSenha() {
  const { trocarSenha, avisar, sair } = useApp()
  const [s1, setS1] = useState('')
  const [s2, setS2] = useState('')
  const [ok, setOk] = useState(false)
  async function salvar(e) {
    e.preventDefault()
    if (s1.length < 6) return avisar('A senha precisa ter pelo menos 6 caracteres', 'erro')
    if (s1 !== s2) return avisar('As senhas não conferem', 'erro')
    setOk(true)
    try {
      await trocarSenha(s1)
      avisar('Senha alterada!')
    } catch (err) {
      setOk(false)
      avisar(err.message, 'erro')
    }
  }
  return (
    <div id="app-raiz" className="grid min-h-dvh place-items-center bg-gray-100 p-4 dark:bg-gray-900">
      <Card className="w-full max-w-sm !rounded-ingresso p-7">
        <h1 className="font-cartaz text-[34px] font-bold leading-none">Crie sua nova senha</h1>
        <p className="mb-5 mt-2 text-sm text-gray-500 dark:text-gray-400">Você entrou com uma senha provisória. Escolha a sua para continuar.</p>
        <form onSubmit={salvar} className="space-y-4">
          <Campo label="Nova senha" type="password" value={s1} onChange={(e) => setS1(e.target.value)} autoComplete="new-password" />
          <Campo label="Repita a nova senha" type="password" value={s2} onChange={(e) => setS2(e.target.value)} autoComplete="new-password" />
          <Botao className="w-full" carregando={ok}>Salvar nova senha</Botao>
        </form>
        <button onClick={sair} className="mt-3 min-h-[44px] w-full text-sm text-purple-600 hover:underline dark:text-purple-300">Sair</button>
      </Card>
    </div>
  )
}

function Toast() {
  const { toast } = useApp()
  if (!toast) return null
  const erro = toast.tipo === 'erro'
  return (
    <div className="no-print fixed bottom-20 left-1/2 z-[60] w-full max-w-md -translate-x-1/2 px-4 lg:bottom-4" role="status">
      <div className={cx('flex items-center gap-2 rounded-painel px-4 py-3 text-[15px] text-white', erro ? 'bg-red-700' : 'bg-tinta')}>
        {erro ? <AlertCircle className="h-5 w-5 shrink-0" /> : <CheckCircle2 className="h-5 w-5 shrink-0 text-green-300" />}
        {toast.msg}
      </div>
    </div>
  )
}

function Assinatura() {
  return (
    <div className="text-center text-xs text-gray-500 dark:text-gray-400">
      <a href="https://www.efcsys.com" target="_blank" rel="noreferrer" className="hover:text-tinta dark:hover:text-white">by: efcsys</a>
      <span className="mt-0.5 block text-xs">v{__APP_VERSION__}</span>
    </div>
  )
}

export default function App() {
  const app = useApp()
  const { session, profile, recarregar, carregando } = app
  const hash = useHash()
  const [maisAberto, setMaisAberto] = useState(false)

  // telas que este perfil pode abrir (sem internet só a conferência funciona, com os eventos baixados)
  const telasOk = useMemo(() => (profile && !profile.semPerfil
    ? Object.keys(TELAS).filter((id) => TELAS[id].pode(app) && (app.online || TELAS[id].offline))
    : []), [profile, app])
  const itens = useMemo(() => MENU.map((m) => ({ ...m, telas: m.telas.filter((t) => telasOk.includes(t)) })).filter((m) => m.telas.length), [telasOk])
  const desconhecido = Boolean(hash) && !TELAS[hash]
  const atualId = telasOk.includes(hash) ? hash : itens[0]?.telas[0]
  const itemAtual = itens.find((m) => m.telas.includes(atualId))

  useEffect(() => {
    if (atualId && !desconhecido && hash !== atualId) window.location.replace('#' + atualId)
    window.scrollTo(0, 0)
    setMaisAberto(false)
  }, [atualId, hash, desconhecido])

  // rampa: o login fica na tela até o painel estar carregado, a rampa sobe cobrindo tudo,
  // o painel entra por baixo e a rampa continua subindo para dar passagem
  const mostrarLogin = !session || app.virar === 'saindo'
  const prontoParaEntrar = app.virar === 'saindo' && Boolean(session) && Boolean(profile) &&
    (profile.semPerfil || !profile.ativo || profile.trocar_senha || app.dadosProntos)
  useEffect(() => {
    if (!prontoParaEntrar) return
    transicaoTela(rampa, () => {
      window.location.replace('#')
      app.setVirar(null)
    }, { cores: CORES_RAMPA })
  }, [prontoParaEntrar]) // eslint-disable-line react-hooks/exhaustive-deps

  // abertura já logado (camada #abertura do index.html): abre com a rampa assim que a moldura do painel está na tela,
  // sem esperar os dados (os esqueletos cobrem essa espera; a portaria sem internet também abre na hora).
  // Fora do painel (troca de senha, conta sem acesso) a camada sai sem animar.
  const telaFinal = session === undefined || mostrarLogin || !profile ? null
    : (profile.semPerfil || !profile.ativo || profile.trocar_senha) ? 'fora' : 'painel'
  useEffect(() => {
    if (telaFinal) abrirApp(rampa, { anima: telaFinal === 'painel' })
  }, [telaFinal])

  // verificando a sessão: a camada da abertura cobre a tela (aparece só se passar de 300 ms)
  if (session === undefined) return <div className="min-h-dvh bg-gray-100 dark:bg-gray-900" aria-busy="true" />
  if (mostrarLogin) return (<><Login /><Toast /></>)
  if (!profile) return <div className="min-h-dvh bg-gray-100 dark:bg-gray-900" aria-busy="true" />
  if (profile.semPerfil || !profile.ativo)
    return (
      <div id="app-raiz" className="grid min-h-dvh place-items-center p-4 text-center">
        <div>
          <p className="mb-4 text-gray-600 dark:text-gray-300">Sua conta não tem acesso ao sistema. Fale com um administrador.</p>
          <Botao v="secundario" onClick={app.sair}>Sair</Botao>
        </div>
      </div>
    )
  if (profile.trocar_senha) return (<><TrocarSenha /><Toast /></>)

  const Pagina = desconhecido ? NaoEncontrado : TELAS[atualId]?.comp
  const abas = itemAtual && itemAtual.telas.length > 1 && !desconhecido ? itemAtual.telas : null
  const nome = profile.nome || nomeDeLogin(profile.email)
  const papel = profile.role === 'admin' ? 'Admin' : profile.role === 'leitor' ? 'Portaria' : 'Equipe'
  // celular: até 4 itens na barra de baixo; o resto fica em "Mais"
  const barra = itens.length > 5 ? itens.slice(0, 4) : itens
  const resto = itens.length > 5 ? itens.slice(4) : []

  const linkMenu = (m, extra) => {
    const ativo = itemAtual === m
    const I = m.icone
    return (
      <a key={m.rotulo} href={'#' + m.telas[0]} aria-current={ativo ? 'page' : undefined}
        className={cx('flex min-h-[44px] items-center gap-3 rounded-md px-3 text-[15px] transition-colors', extra,
          ativo ? 'bg-purple-50 font-semibold text-purple-600 dark:bg-gray-700 dark:text-purple-300' : 'font-medium text-tinta hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700')}>
        <I className="h-5 w-5 shrink-0" strokeWidth={1.75} /> {m.rotulo}
      </a>
    )
  }

  return (
    <div id="app-raiz" className="min-h-dvh bg-gray-100 text-tinta dark:bg-gray-900 dark:text-gray-100 lg:flex">
      {/* Menu lateral (computador) */}
      <aside className="no-print sticky top-0 hidden h-dvh w-[260px] shrink-0 flex-col gap-5 overflow-y-auto border-r border-gray-200 bg-white px-3.5 py-5 dark:border-gray-700 dark:bg-gray-800 lg:flex">
        <a href="#" className="flex items-center gap-2.5 px-1.5">
          <img src="./logos/point.png" alt="Point do Ingresso" className="h-12 w-12 object-contain" />
          <span>
            <span className="block font-cartaz text-[26px] font-bold leading-none">Sistema PCD</span>
            <span className="mt-0.5 block text-xs text-gray-500 dark:text-gray-400">Augustus · Point · Pré-Caju</span>
          </span>
        </a>
        <nav aria-label="Menu principal" className="flex flex-col gap-0.5">{itens.map((m) => linkMenu(m))}</nav>
        <div className="flex-1" />
        <div className={cx('flex items-center gap-2 rounded-painel border px-3 py-2.5 text-sm',
          app.online ? 'border-gray-200 dark:border-gray-700' : 'border-orange-500')}>
          <span className={cx('h-2 w-2 shrink-0 rounded-full', app.online ? 'bg-green-500' : 'bg-orange-500')} />
          <span className={cx('font-medium', app.online ? 'text-green-700 dark:text-green-300' : 'text-orange-700 dark:text-orange-300')}>
            {app.online ? (app.pendentes ? `Enviando ${app.pendentes} marcação(ões)` : 'Conectado ao servidor') : 'Sem internet'}
          </span>
        </div>
        <div className="flex items-center gap-2.5 px-1.5">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-tinta text-sm font-semibold text-white dark:bg-purple-300 dark:text-gray-900">{(nome || '?').trim()[0]?.toUpperCase()}</div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">{nome}</div>
            <div className="text-xs text-gray-500 dark:text-gray-400">{papel}</div>
          </div>
          <button title="Atualizar dados" aria-label="Atualizar dados" onClick={recarregar} className="grid h-11 w-9 place-items-center rounded-md hover:bg-gray-100 dark:hover:bg-gray-700">
            <RefreshCw className={cx('h-4 w-4', carregando && 'animate-spin')} />
          </button>
          <ThemeIconPixel />
        </div>
        <button onClick={app.sair} className="flex min-h-[44px] items-center justify-center gap-2 rounded-md border border-gray-200 text-sm font-medium hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-700">
          <LogOut className="h-4 w-4" /> Sair
        </button>
        <Assinatura />
      </aside>

      <div className="min-w-0 flex-1">
        {/* Topo (celular) */}
        <header className="no-print sticky top-0 z-30 flex items-center gap-2.5 border-b border-gray-200 bg-white px-4 pb-2.5 pt-[max(env(safe-area-inset-top),10px)] dark:border-gray-700 dark:bg-gray-800 lg:hidden">
          <img src="./logos/point.png" alt="Point do Ingresso" className="h-10 w-10 object-contain" />
          <div className="min-w-0 flex-1">
            <div className="font-cartaz text-[22px] font-bold leading-none">Sistema PCD</div>
            <div className="truncate text-xs text-gray-500 dark:text-gray-400">{nome} · {papel}</div>
          </div>
          {!app.online && <span className="flex items-center gap-1.5 text-[13px] font-medium text-orange-700 dark:text-orange-300"><WifiOff className="h-4 w-4" /> Sem internet</span>}
          <button aria-label="Atualizar dados" onClick={recarregar} className="grid h-11 w-11 place-items-center rounded-md hover:bg-gray-100 dark:hover:bg-gray-700">
            <RefreshCw className={cx('h-5 w-5', carregando && 'animate-spin')} />
          </button>
          <ThemeIconPixel />
        </header>

        {(!app.online || app.pendentes > 0) && (
          <div className={cx('no-print flex items-center justify-center gap-2 px-4 py-2 text-center text-sm font-medium text-white', app.online ? 'bg-purple-600' : 'bg-orange-700')}>
            {app.online ? <CloudUpload className="h-4 w-4 shrink-0" /> : <WifiOff className="h-4 w-4 shrink-0" />}
            {app.online
              ? `Enviando ${app.pendentes} marcação(ões) feitas sem internet…`
              : `Sem internet. A conferência usa a lista baixada${app.pacotes.length ? '' : ' (nenhum evento baixado)'}${app.pendentes ? `, com ${app.pendentes} marcação(ões) esperando para subir` : ''}.`}
          </div>
        )}

        <main key={atualId} className="mx-auto max-w-[1100px] px-4 pb-28 pt-6 sm:px-6 lg:pb-10 lg:pt-8 animate-[entrar_.2s_ease-out]">
          {abas && (
            <div role="tablist" aria-label={itemAtual.rotulo} className="no-print mb-5 inline-flex gap-1 rounded-painel border border-gray-200 bg-white p-1 dark:border-gray-700 dark:bg-gray-800">
              {abas.map((t) => (
                <a key={t} role="tab" aria-selected={t === atualId} href={'#' + t}
                  className={cx('flex min-h-[40px] items-center rounded-md px-4 text-[15px]',
                    t === atualId ? 'bg-tinta font-semibold text-white dark:bg-purple-300 dark:text-gray-900' : 'text-tinta hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700')}>
                  {TELAS[t].aba}
                </a>
              ))}
            </div>
          )}
          {/* primeira carga a caminho: esqueleto no lugar da lista (menu, abas e topo já prontos) */}
          {app.esperandoDados && !desconhecido && TELAS[atualId]?.dados
            ? <><div className="sk mb-6 h-10 w-56" aria-hidden="true" /><EsqueletoLista texto="Carregando cadastros e eventos…" /></>
            : Pagina && <Pagina />}
          <div className="no-print mt-10 lg:hidden"><Assinatura /></div>
        </main>
      </div>

      {/* Barra de baixo (celular) */}
      <nav aria-label="Menu" className="no-print fixed inset-x-0 bottom-0 z-40 grid border-t border-gray-200 bg-white px-2 pb-[max(env(safe-area-inset-bottom),8px)] pt-1.5 dark:border-gray-700 dark:bg-gray-800 lg:hidden"
        style={{ gridTemplateColumns: `repeat(${barra.length + 1}, minmax(0, 1fr))` }}>
        {barra.map((m) => {
          const ativo = itemAtual === m
          const I = m.icone
          return (
            <a key={m.rotulo} href={'#' + m.telas[0]} aria-current={ativo ? 'page' : undefined}
              className={cx('flex min-h-[52px] flex-col items-center justify-center gap-1 text-[12px]',
                ativo ? 'font-semibold text-purple-600 dark:text-purple-300' : 'font-medium text-gray-500 dark:text-gray-400')}>
              <I className="h-[22px] w-[22px]" strokeWidth={1.75} />{m.curto || m.rotulo}
            </a>
          )
        })}
        <button onClick={() => setMaisAberto(true)} aria-expanded={maisAberto}
          className="flex min-h-[52px] flex-col items-center justify-center gap-1 text-[12px] font-medium text-gray-500 dark:text-gray-400">
          <Menu className="h-[22px] w-[22px]" strokeWidth={1.75} />{resto.length ? 'Mais' : 'Conta'}
        </button>
      </nav>

      {maisAberto && (
        <div className="no-print fixed inset-0 z-50 bg-gray-950/60 lg:hidden" onClick={() => setMaisAberto(false)}>
          <div className="absolute inset-x-0 bottom-0 rounded-t-ingresso border-t border-gray-200 bg-white p-4 pb-[max(env(safe-area-inset-bottom),16px)] dark:border-gray-700 dark:bg-gray-800" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[19px] font-semibold">{resto.length ? 'Mais opções' : 'Sua conta'}</span>
              <button aria-label="Fechar" onClick={() => setMaisAberto(false)} className="grid h-11 w-11 place-items-center rounded-md hover:bg-gray-100 dark:hover:bg-gray-700"><X className="h-5 w-5" /></button>
            </div>
            <nav className="flex flex-col gap-0.5">{resto.map((m) => linkMenu(m))}</nav>
            <button onClick={app.sair} className="mt-3 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-md border border-gray-200 font-medium dark:border-gray-700">
              <LogOut className="h-4 w-4" /> Sair
            </button>
          </div>
        </div>
      )}
      <Toast />
    </div>
  )
}
