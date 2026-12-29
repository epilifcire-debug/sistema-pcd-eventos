// Duas etapas (Google Authenticator) dos administradores: código no login, cadastro com QR e códigos de reserva.
import { useEffect, useRef, useState } from 'react'
import { Check, Copy, ExternalLink } from 'lucide-react'
import { api } from '../lib/api'
import { Botao, Campo } from './ui'
import CodigoOtp from './CodigoOtp'

const link = 'min-h-[44px] w-full text-sm text-purple-600 hover:underline dark:text-purple-300'

/** Depois da senha certa: código do autenticador nas 6 caixas (ou um código de reserva). aoEntrar(perfil). */
export function PassoCodigo({ aoEntrar, avisar }) {
  const [reserva, setReserva] = useState(false)
  const [codigo, setCodigo] = useState('')
  const [estado, setEstado] = useState('digitando')
  const [ok, setOk] = useState(false)
  const perfil = useRef(null)
  async function mudar(v) {
    setCodigo(v)
    if (estado === 'erro') setEstado('digitando')
    if (v.length < 6) return
    setEstado('conferindo')
    try { perfil.current = await api.confirmarEtapa(v); setEstado('ok') }
    catch (err) { setEstado('erro'); avisar(err.message, 'erro'); setTimeout(() => setCodigo(''), 380) }
  }
  async function comReserva(e) {
    e.preventDefault()
    if (codigo.replace(/[^a-z0-9]/gi, '').length !== 10) return avisar('O código de reserva tem 10 letras e números.', 'erro')
    setOk(true)
    try { aoEntrar(await api.confirmarEtapa(codigo)) } catch (err) { setOk(false); setCodigo(''); avisar(err.message, 'erro') }
  }
  return (
    <form onSubmit={reserva ? comReserva : (e) => e.preventDefault()} className="space-y-4">
      <p className="text-sm leading-relaxed text-gray-500 dark:text-gray-400">
        {reserva ? 'Digite um dos códigos de reserva que você guardou. Cada um vale uma vez.' : 'Abra o Google Authenticator e digite o código de 6 números do Sistema PCD.'}
      </p>
      {reserva ? (
        <>
          <Campo label="Código de reserva">
            <input value={codigo} onChange={(e) => setCodigo(e.target.value.toUpperCase())} maxLength={11} autoComplete="off" autoCapitalize="characters"
              spellCheck={false} placeholder="XXXXX-XXXXX" autoFocus
              className="min-h-[48px] w-full rounded-md border border-gray-200 bg-white px-3 text-center font-mono text-xl tracking-widest focus:border-purple-500 focus:outline-none focus:ring-2 focus:ring-purple-500/20 dark:border-gray-700 dark:bg-gray-900" />
          </Campo>
          <Botao className="!min-h-[48px] w-full !text-base" carregando={ok}>Entrar no sistema</Botao>
        </>
      ) : (
        <CodigoOtp valor={codigo} onChange={mudar} estado={estado} onFimOk={() => aoEntrar(perfil.current)} />
      )}
      <button type="button" className={link} onClick={() => { setReserva(!reserva); setCodigo(''); setEstado('digitando') }}>
        {reserva ? 'Usar o código do autenticador' : 'Perdeu o celular? Usar código de reserva'}
      </button>
    </form>
  )
}

export function CodigosReserva({ codigos, aoFim }) {
  const [copiado, setCopiado] = useState(false)
  return (
    <div className="space-y-3">
      <p className="text-sm leading-relaxed text-gray-600 dark:text-gray-300">Guarde estes códigos de reserva fora do celular (no papel ou num gerenciador de senhas). Cada um entra uma vez, se você perder o celular. <b>Eles não aparecem de novo.</b></p>
      <ol className="grid list-decimal grid-cols-2 gap-x-5 gap-y-1 rounded-lg bg-gray-100 py-3 pl-8 pr-3 font-mono text-[15px] font-semibold dark:bg-gray-900">{codigos.map((c) => <li key={c}>{c}</li>)}</ol>
      <Botao v="secundario" type="button" className="w-full" onClick={() => navigator.clipboard?.writeText(codigos.join('\n')).then(() => setCopiado(true))}>
        {copiado ? <><Check className="h-4 w-4" /> Copiados</> : <><Copy className="h-4 w-4" /> Copiar os códigos</>}
      </Botao>
      <Botao type="button" className="!min-h-[48px] w-full !text-base" onClick={aoFim}>Já guardei, continuar</Botao>
    </div>
  )
}

/** Cadastro do celular. Logo depois da senha sem nada; em Configurações, `credenciais` traz a senha (e o código atual). aoFim(perfil). */
export function CadastroAutenticador({ credenciais, aoFim, avisar, aoVoltar }) {
  const [qr, setQr] = useState(null)
  const [falha, setFalha] = useState('')
  const [codigo, setCodigo] = useState('')
  const [estado, setEstado] = useState('digitando')
  const [fim, setFim] = useState(null) // { reserva, perfil }
  const [copiado, setCopiado] = useState(false)
  const resposta = useRef(null)
  const pediu = useRef(false)
  useEffect(() => {
    if (pediu.current) return
    pediu.current = true
    api.iniciarDuasEtapas(credenciais || {}).then(setQr).catch((e) => setFalha(e.message))
  }, [credenciais])
  async function mudar(v) {
    setCodigo(v)
    if (estado === 'erro') setEstado('digitando')
    if (v.length < 6) return
    setEstado('conferindo')
    try { resposta.current = await api.ativarDuasEtapas(v); setEstado('ok') }
    catch (err) { setEstado('erro'); avisar(err.message, 'erro'); setTimeout(() => setCodigo(''), 380) }
  }
  if (fim) return <CodigosReserva codigos={fim.reserva} aoFim={() => aoFim(fim.perfil)} />
  if (!qr) return falha
    ? <div className="space-y-3"><p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">{falha}</p>{aoVoltar && <Botao v="secundario" type="button" onClick={aoVoltar}>Voltar e tentar de novo</Botao>}</div>
    : <p className="text-sm text-gray-500">Preparando o QR…</p>
  return (
    <div className="space-y-3">
      <ol className="list-decimal space-y-1 pl-5 text-sm text-gray-600 dark:text-gray-300">
        <li>Instale o <b>Google Authenticator</b> no celular.</li>
        <li>Toque em <b>+</b> e leia o QR. No próprio celular, use “Abrir no autenticador”.</li>
        <li>Digite o código de 6 números que aparecer.</li>
      </ol>
      <div className="mx-auto aspect-square w-48 rounded-ingresso bg-white p-2 ring-2 ring-purple-500 [&_svg]:block [&_svg]:h-full [&_svg]:w-full" role="img" aria-label="QR para o Google Authenticator" dangerouslySetInnerHTML={{ __html: qr.svg }} />
      <a href={qr.endereco} className="flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-gray-200 text-sm font-medium dark:border-gray-700"><ExternalLink className="h-4 w-4" /> Abrir no autenticador</a>
      <button type="button" onClick={() => navigator.clipboard?.writeText(qr.chave).then(() => setCopiado(true))} aria-label="Copiar a chave para digitar no autenticador"
        className="flex min-h-[44px] w-full items-center justify-between gap-2 break-all rounded-lg border border-dashed border-purple-500 px-3 py-2 text-left font-mono text-[13px] font-semibold">
        <span>{qr.chave.replace(/(.{4})/g, '$1 ').trim()}</span>{copiado ? <Check className="h-4 w-4 shrink-0" /> : <Copy className="h-4 w-4 shrink-0" />}
      </button>
      <span className="block text-sm font-medium text-tinta dark:text-gray-200">Código do autenticador</span>
      <CodigoOtp valor={codigo} onChange={mudar} estado={estado} onFimOk={() => setFim({ reserva: resposta.current.reserva, perfil: resposta.current.perfil })} />
    </div>
  )
}
