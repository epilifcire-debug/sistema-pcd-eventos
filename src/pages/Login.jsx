import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/store'
import { Botao, Campo } from '../components/ui'
import { transicaoTroca, abrirApp } from '../lib/transicoes-login'
import { rampa } from '../lib/rampa'
import CodigoOtp from '../components/CodigoOtp'
import { CadastroAutenticador, PassoCodigo } from '../components/DuasEtapas'

// Login no layout do Sistema PCD (design system Point do Ingresso): card-ingresso com serrilha.
// Entrar ↔ Recuperar acesso troca com a rampa dentro do card; ao entrar, a mesma rampa cobre a tela (App).
export default function Login() {
  const { avisar, setVirar, entrar, entrarComCodigo, aplicarPerfil } = useApp()
  const [modo, setModo] = useState('entrar')
  const [login, setLogin] = useState('')
  const [senha, setSenha] = useState('')
  const [ok, setOk] = useState(false)
  // criar ou recuperar senha com código pelo WhatsApp
  const [codigo, setCodigo] = useState('')
  const [nova, setNova] = useState('')
  const [nova2, setNova2] = useState('')
  const [enviado, setEnviado] = useState(false)
  const [estadoOtp, setEstadoOtp] = useState('digitando') // digitando | conferindo | erro | ok
  const [liberado, setLiberado] = useState(false) // código aceito: aparecem nova senha e confirmar
  const card = useRef(null)
  // a página recarregou no meio das duas etapas (ex.: voltou do autenticador): continua de onde parou
  // tela de login não é o painel: tira a camada da abertura sem animar
  useEffect(() => { abrirApp(rampa, { anima: false }) }, [])
  useEffect(() => { api.etapaAberta().then((e) => e && setModo(e)).catch(() => {}) }, [])
  // código do autenticador certo (ou celular cadastrado): o App faz a rampa e abre o painel
  const entrouDuasEtapas = (p) => { setVirar('saindo'); aplicarPerfil(p) }
  // senha certa de administrador: falta a segunda etapa
  const irParaEtapa = (r, e) => { setOk(false); setVirar(null); setSenha(''); trocar(r.etapa, e) }

  // 6º número digitado: confere na hora (sem gastar o código) e anima o resultado
  async function mudarCodigo(v) {
    setCodigo(v)
    if (estadoOtp === 'erro') setEstadoOtp('digitando')
    if (v.length < 6) return
    setEstadoOtp('conferindo')
    try {
      await api.verificarCodigo(login, v)
      setEstadoOtp('ok')
    } catch (err) {
      setEstadoOtp('erro')
      avisar(err.message, 'erro')
      setTimeout(() => setCodigo(''), 380)
    }
  }

  async function pedirCodigo(e) {
    e.preventDefault()
    if (!login.trim()) return avisar('Informe o usuário', 'erro')
    setOk(true)
    try {
      const r = await api.pedirCodigo(login)
      setEnviado(true); setCodigo(''); setEstadoOtp('digitando'); setLiberado(false)
      avisar(r.aviso)
    } catch (err) { avisar(err.message, 'erro') } finally { setOk(false) }
  }

  async function salvarNova(e) {
    e.preventDefault()
    if (nova.length < 6) return avisar('A senha precisa ter pelo menos 6 caracteres', 'erro')
    if (nova !== nova2) return avisar('As senhas não conferem', 'erro')
    setOk(true)
    setVirar('saindo')
    try {
      const r = await entrarComCodigo(login, codigo, nova)
      if (r?.etapa) return irParaEtapa(r) // senha nova não pula o código do autenticador
    } catch (err) {
      setOk(false)
      setVirar(null)
      avisar(err.message, 'erro')
    }
  }

  const trocar = (proximo, e) =>
    transicaoTroca(card.current, {
      tipo: rampa, origem: e,
      onMeio: () => {
        setModo(proximo)
        // foco no primeiro campo do card novo (quem usa teclado ou leitor de tela não fica perdido)
        requestAnimationFrame(() => card.current?.querySelector('input:not([type=hidden]), button[type=submit]')?.focus({ preventScroll: true }))
      },
    })

  async function enviar(e) {
    e.preventDefault()
    setOk(true)
    setVirar('saindo') // login fica na tela até o painel estar carregado; o App faz a rampa
    try {
      const r = await entrar(login, senha)
      if (r?.etapa) return irParaEtapa(r, e)
    } catch (err) {
      setOk(false)
      setVirar(null)
      avisar(err.message, 'erro')
    }
  }

  return (
    <div id="login-tela" className="grid min-h-dvh place-items-center bg-gray-100 p-4 dark:bg-gray-900">
      <div ref={card} className="relative w-full max-w-[400px] overflow-hidden rounded-ingresso border border-gray-200 bg-white shadow-[0_1px_2px_rgba(30,11,63,0.06)] dark:border-gray-700 dark:bg-gray-800"
        style={{ '--transicao': '#1e0b3f', '--transicao-borda': '#a27bff' }}>
        <div className="flex items-center justify-center gap-5 px-6 pt-7">
          <img src="./logos/augustus.png" alt="Augustus Produções" className="h-[52px] w-[52px] object-contain" />
          <img src="./logos/point.png" alt="Point do Ingresso" className="h-[92px] w-[92px] object-contain" />
          <img src="./logos/precaju.png" alt="Pré-Caju" className="h-[46px] w-[84px] object-contain" />
        </div>
        <div className="relative mt-[18px] h-[18px]" aria-hidden="true">
          <div className="absolute -left-[9px] top-0 h-[18px] w-[18px] rounded-full border border-gray-200 bg-gray-100 dark:border-gray-700 dark:bg-gray-900" />
          <div className="absolute -right-[9px] top-0 h-[18px] w-[18px] rounded-full border border-gray-200 bg-gray-100 dark:border-gray-700 dark:bg-gray-900" />
          <div className="absolute left-[18px] right-[18px] top-2 border-t-2 border-dashed border-gray-200 dark:border-gray-700" />
        </div>

        {modo === 'entrar' ? (
          <form onSubmit={enviar} className="space-y-4 px-7 pb-2 pt-[18px]">
            <div>
              <h1 className="font-cartaz text-[40px] font-bold leading-none">Sistema PCD Eventos</h1>
              <p className="mt-1.5 text-sm text-gray-500 dark:text-gray-400">Entre com seu usuário ou e-mail.</p>
            </div>
            <Campo label="Usuário ou e-mail" type="text" value={login} onChange={(e) => setLogin(e.target.value)}
              autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required />
            <Campo label="Senha" type="password" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="current-password" required />
            <Botao className="!min-h-[48px] w-full !text-base" carregando={ok}>Entrar no sistema</Botao>
            <button type="button" onClick={(e) => trocar('esqueci', e)} className="min-h-[44px] w-full text-sm text-purple-600 hover:underline dark:text-purple-300">
              Criar ou recuperar senha
            </button>
          </form>
        ) : modo === 'codigo' || modo === 'cadastrar' ? (
          <div className="space-y-4 px-7 pb-2 pt-[18px]">
            <h1 className="font-cartaz text-[40px] font-bold leading-none">{modo === 'codigo' ? 'Duas etapas' : 'Proteja sua conta'}</h1>
            {modo === 'codigo' ? <PassoCodigo aoEntrar={entrouDuasEtapas} avisar={avisar} /> : (
              <>
                <p className="text-sm leading-relaxed text-gray-500 dark:text-gray-400">Administradores entram com a senha e com o código do Google Authenticator. Cadastre o seu celular agora: leva um minuto.</p>
                <CadastroAutenticador aoFim={entrouDuasEtapas} avisar={avisar} />
              </>
            )}
            <button type="button" onClick={(e) => trocar('entrar', e)} className="min-h-[44px] w-full text-sm text-gray-500 hover:underline dark:text-gray-400">
              Voltar para o login
            </button>
          </div>
        ) : (
          <form onSubmit={liberado ? salvarNova : enviado ? (e) => e.preventDefault() : pedirCodigo} className="space-y-4 px-7 pb-2 pt-[18px]">
            <div>
              <h1 className="font-cartaz text-[40px] font-bold leading-none">Criar ou recuperar senha</h1>
              <p className="mt-1.5 text-sm leading-relaxed text-gray-500 dark:text-gray-400">
                {liberado
                  ? 'Código aceito. Agora crie a sua senha.'
                  : enviado
                    ? 'Digite o código de 6 números que chegou no seu WhatsApp. Ele vale 10 minutos.'
                    : 'Enviamos um código para o WhatsApp cadastrado na sua conta. Sem WhatsApp cadastrado, peça a um administrador.'}
              </p>
            </div>
            <Campo label="Usuário ou e-mail" type="text" value={login} onChange={(e) => { setLogin(e.target.value); setEnviado(false); setLiberado(false) }}
              autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} disabled={liberado} required />
            {enviado && !liberado && (
              <div>
                <span className="mb-2 block text-sm font-medium text-tinta dark:text-gray-200">Código do WhatsApp</span>
                <CodigoOtp valor={codigo} onChange={mudarCodigo} estado={estadoOtp} onFimOk={() => setLiberado(true)} />
              </div>
            )}
            {liberado && (
              <div className="otp-libera space-y-4">
                <Campo label="Nova senha" type="password" value={nova} onChange={(e) => setNova(e.target.value)} autoComplete="new-password" autoFocus required />
                <Campo label="Confirmar a nova senha" type="password" value={nova2} onChange={(e) => setNova2(e.target.value)} autoComplete="new-password" required />
              </div>
            )}
            {(!enviado || liberado) && (
              <Botao className="!min-h-[48px] w-full !text-base" carregando={ok}>
                {liberado ? 'Salvar senha e entrar' : 'Enviar código'}
              </Botao>
            )}
            {enviado && !liberado && (
              <button type="button" onClick={pedirCodigo} className="min-h-[44px] w-full text-sm text-purple-600 hover:underline dark:text-purple-300">
                Não chegou? Enviar outro código
              </button>
            )}
            {!enviado && (
              <button type="button" className="min-h-[44px] w-full text-sm text-purple-600 hover:underline dark:text-purple-300"
                onClick={() => {
                  // o administrador já mandou o código: vai direto para as caixas, sem gerar outro
                  if (!login.trim()) return avisar('Informe o usuário', 'erro')
                  setEnviado(true); setCodigo(''); setEstadoOtp('digitando'); setLiberado(false)
                }}>
                Já recebi o código
              </button>
            )}
            <button type="button" onClick={(e) => trocar('entrar', e)} className="min-h-[44px] w-full text-sm text-gray-500 hover:underline dark:text-gray-400">
              Voltar para o login
            </button>
          </form>
        )}

        <div className="pb-[22px] pt-2 text-center text-xs text-gray-500 dark:text-gray-400">
          <a href="https://www.efcsys.com" target="_blank" rel="noreferrer" className="hover:text-tinta dark:hover:text-white">by: efcsys</a>
          <span className="mt-0.5 block text-xs">v{__APP_VERSION__}</span>
          <a href="/privacidade" className="mt-2 inline-block hover:text-tinta dark:hover:text-white">Privacidade</a>
        </div>
      </div>
    </div>
  )
}
