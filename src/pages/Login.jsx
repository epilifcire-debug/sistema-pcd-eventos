import { useRef, useState } from 'react'
import { useApp } from '../lib/store'
import { Botao, Campo } from '../components/ui'
import { transicaoTroca } from '../lib/transicoes-login'

// Login no layout do Sistema PCD (design system Point do Ingresso): card-ingresso com serrilha.
// Entrar ↔ Recuperar acesso troca com a cortina dentro do card; ao entrar, a mesma cortina cobre a tela (App).
export default function Login() {
  const { avisar, setVirar, entrar } = useApp()
  const [modo, setModo] = useState('entrar')
  const [login, setLogin] = useState('')
  const [senha, setSenha] = useState('')
  const [ok, setOk] = useState(false)
  const card = useRef(null)

  const trocar = (proximo, e) =>
    transicaoTroca(card.current, { tipo: 'cortina', origem: e, onMeio: () => setModo(proximo) })

  async function enviar(e) {
    e.preventDefault()
    setOk(true)
    setVirar('saindo') // login fica na tela até o painel estar carregado; o App faz a cortina
    try {
      await entrar(login, senha)
    } catch (err) {
      setOk(false)
      setVirar(null)
      avisar(err.message, 'erro')
    }
  }

  return (
    <div id="login-tela" className="grid min-h-screen place-items-center bg-gray-100 p-4 dark:bg-gray-900">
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
              Esqueci minha senha
            </button>
          </form>
        ) : (
          <div className="space-y-4 px-7 pb-2 pt-[18px]">
            <div>
              <h1 className="font-cartaz text-[40px] font-bold leading-none">Recuperar acesso</h1>
              <p className="mt-1.5 text-sm leading-relaxed text-gray-500 dark:text-gray-400">
                Peça a um administrador para redefinir a sua senha na tela Usuários. Você entra com a senha provisória e cria uma nova.
              </p>
            </div>
            <Botao type="button" className="!min-h-[48px] w-full !text-base" onClick={(e) => trocar('entrar', e)}>Voltar para o login</Botao>
          </div>
        )}

        <div className="pb-[22px] pt-2 text-center text-xs text-gray-500 dark:text-gray-400">
          <a href="https://www.efcsys.com" target="_blank" rel="noreferrer" className="hover:text-tinta dark:hover:text-white">by: efcsys</a>
          <span className="mt-0.5 block text-[11px]">v{__APP_VERSION__}</span>
        </div>
      </div>
    </div>
  )
}
