import { useEffect, useMemo, useState } from 'react'
import { ClipboardCheck, Shirt, Search, Check, Undo2, Download, WifiOff, CloudOff } from 'lucide-react'
import { useApp, contaNoEvento } from '../lib/store'
import { normalizar, soDigitos, dataBR, dataHora, hojeSP, hora, cx, cpfConfere } from '../lib/utils'
import { Badge, Botao, Card, Contador, Foto, Numero, Modal, Selecao, Titulo, Vazio, inputCls, useAosPoucos } from '../components/ui'

// Página única para "Conferidos" (check-in) e "Abadá" (retirada)
export default function Conferencia({ tipo }) {
  const { eventos, inscPorEvento, pessoaPorId, marcar, isLeitor, avisar, online, pacotes, baixarOffline } = useApp()
  const ehAbada = tipo === 'abada'
  const campo = ehAbada ? 'abada' : 'conferido'
  const campoEm = ehAbada ? 'abada_em' : 'conferido_em'
  const campoPor = ehAbada ? 'abada_por' : 'conferido_por'
  const hoje = hojeSP()

  // eventos com inscritos; ativos e de hoje/futuros primeiro
  const opcoes = useMemo(() => {
    const comInscritos = eventos.filter((e) => (inscPorEvento[e.id] || []).some(contaNoEvento))
    const peso = (e) => (e.ativo && (!e.data || e.data >= hoje) ? 0 : 1)
    return comInscritos.sort((a, b) => peso(a) - peso(b) || (peso(a) === 0
      ? (a.data || '9').localeCompare(b.data || '9')
      : (b.data || '').localeCompare(a.data || '')))
  }, [eventos, inscPorEvento, hoje])

  const [eventoId, setEventoId] = useState(() => opcoes.find((e) => e.data === hoje)?.id || opcoes[0]?.id || '')
  useEffect(() => {
    if (!eventoId && opcoes.length) setEventoId(opcoes.find((e) => e.data === hoje)?.id || opcoes[0].id)
  }, [opcoes, eventoId, hoje])
  const [busca, setBusca] = useState('')
  const [filtro, setFiltro] = useState('todos')
  const [ocupado, setOcupado] = useState(null)
  const [foto, setFoto] = useState(null)
  const [baixando, setBaixando] = useState(null)
  const pacote = pacotes.find((p) => p.evento_id === eventoId)

  async function baixar() {
    setBaixando({ feito: 0, total: 0 })
    try {
      const { pacote: p, falhas } = await baixarOffline(eventoId, (feito, total) => setBaixando({ feito, total }))
      avisar(falhas ? `Lista salva, mas ${falhas} foto(s) não baixaram. Tente de novo.` : `Pronto para offline: ${p.inscricoes.length} pessoas com foto.`, falhas ? 'erro' : 'ok')
    } catch (e) {
      avisar('Erro ao baixar: ' + e.message, 'erro')
    } finally {
      setBaixando(null)
    }
  }

  const lista = useMemo(() => {
    if (!eventoId) return []
    return (inscPorEvento[eventoId] || [])
      .filter(contaNoEvento)
      .map((i) => ({ i, p: pessoaPorId[i.pessoa_id] }))
      .filter((x) => x.p)
      .sort((a, b) => a.p.nome.localeCompare(b.p.nome, 'pt-BR'))
  }, [eventoId, inscPorEvento, pessoaPorId])

  const visiveis = useMemo(() => {
    const t = normalizar(busca)
    const d = soDigitos(busca)
    return lista.filter(({ i, p }) => {
      if (filtro === 'pendentes' && i[campo]) return false
      if (filtro === 'feitos' && !i[campo]) return false
      if (!t) return true
      return normalizar(p.nome).includes(t) || cpfConfere(p, d)
    })
  }, [lista, busca, filtro, campo])
  const [naTela, mais] = useAosPoucos(visiveis, `${eventoId}|${busca}|${filtro}|${campo}`)

  const feitos = lista.filter((x) => x.i[campo]).length

  async function alternar(i, valor) {
    setOcupado(i.id)
    try {
      await marcar(tipo, i.pessoa_id, i.evento_id, valor)
      avisar(valor ? (ehAbada ? 'Abadá entregue' : 'Entrada confirmada') : 'Marcação desfeita')
    } catch (e) {
      avisar(e.message, 'erro')
    } finally {
      setOcupado(null)
    }
  }

  const Icone = ehAbada ? Shirt : ClipboardCheck
  return (
    <div>
      <Titulo icone={Icone}>Conferência</Titulo>
      <Card className="mb-4 space-y-3 p-4">
        <Selecao value={eventoId} onChange={(e) => setEventoId(e.target.value)}>
          {opcoes.length === 0 && <option value="">Nenhum evento com inscritos</option>}
          {opcoes.map((e) => (
            <option key={e.id} value={e.id}>{e.nome}{e.data ? ` — ${dataBR(e.data)}` : ''}{!e.ativo ? ' (inativo)' : ''}</option>
          ))}
        </Selecao>
        {eventoId && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-gray-200 px-3 py-2 text-sm dark:border-gray-700">
            <span className={cx('flex items-center gap-1.5', pacote ? 'text-green-700 dark:text-green-300' : 'text-gray-500 dark:text-gray-400')}>
              {online ? (pacote ? <Download className="h-3.5 w-3.5" /> : <CloudOff className="h-3.5 w-3.5" />) : <WifiOff className="h-3.5 w-3.5" />}
              {pacote
                ? `Disponível offline · baixado em ${dataHora(pacote.baixado_em)} · ${pacote.inscricoes.length} pessoas`
                : 'Este evento ainda não foi baixado para usar sem internet'}
            </span>
            {online && (
              <Botao v="contorno" className="!px-3" carregando={!!baixando} onClick={baixar}>
                <Download className="h-3.5 w-3.5" />
                {baixando ? (baixando.total ? `Fotos ${baixando.feito}/${baixando.total}` : 'Baixando…') : pacote ? 'Atualizar lista offline' : 'Baixar para offline'}
              </Botao>
            )}
          </div>
        )}
        <div className="relative">
          <Search className="absolute left-3.5 top-3.5 h-5 w-5 text-gray-500" aria-hidden="true" />
          <input className={inputCls + ' !min-h-[52px] pl-11 !text-lg'} type="search" aria-label="Buscar por nome ou CPF" placeholder="Nome ou números do CPF" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        <div className="flex flex-wrap gap-2 text-[15px]">
          {[['todos', 'Todos'], ['pendentes', 'Pendentes'], ['feitos', ehAbada ? 'Já retiraram' : 'Já entraram']].map(([k, r]) => (
            <button key={k} onClick={() => setFiltro(k)} aria-pressed={filtro === k}
              className={cx('min-h-[40px] rounded-md border px-4', filtro === k ? 'border-purple-600 bg-purple-50 font-semibold text-purple-600 dark:bg-gray-700 dark:text-purple-300' : 'border-gray-200 dark:border-gray-700')}>{r}</button>
          ))}
        </div>
      </Card>

      <Card className="mb-4 p-4 sm:px-5">
        <div className="flex items-baseline gap-2">
          <span className="font-cartaz text-[44px] font-bold leading-[0.9]"><Numero valor={feitos} /></span>
          <span className="text-base text-gray-500 dark:text-gray-400">de {lista.length} {ehAbada ? 'retiraram o abadá' : 'entraram'}</span>
        </div>
        <div className="mt-2.5 h-2 overflow-hidden rounded bg-gray-200 dark:bg-gray-700">
          <div className={cx('barra-progresso h-2 rounded', ehAbada ? 'bg-orange-500' : 'bg-green-500')} style={{ transform: `scaleX(${lista.length ? feitos / lista.length : 0})` }} />
        </div>
      </Card>

      {visiveis.length === 0 && <Card><Vazio>{lista.length ? 'Ninguém com esse nome ou CPF neste evento.' : 'Nenhuma pessoa inscrita neste evento.'}</Vazio></Card>}
      <div className="grid gap-4 md:grid-cols-2">
        {naTela.map(({ i, p }) => {
          const feito = i[campo]
          const corFeito = ehAbada ? 'border-orange-700 text-orange-700 dark:border-orange-300 dark:text-orange-300' : 'border-green-700 text-green-700 dark:border-green-300 dark:text-green-300'
          return (
            <div key={i.id} className="flex min-h-[150px] rounded-ingresso border border-gray-200 bg-white shadow-[0_1px_2px_rgba(30,11,63,0.06)] dark:border-gray-700 dark:bg-gray-800">
              <div className={cx('flex w-[104px] shrink-0 items-center justify-center rounded-l-ingresso sm:w-[112px]',
                feito ? (ehAbada ? 'bg-orange-500' : 'bg-green-500') : 'bg-purple-50 dark:bg-gray-700')}>
                <button type="button" onClick={p.foto_path ? () => setFoto(p) : undefined} aria-label={p.foto_path ? `Ampliar a foto de ${p.nome}` : undefined}
                  className={cx('overflow-hidden rounded-painel border border-gray-200 bg-white dark:border-gray-700', !p.foto_path && 'pointer-events-none')}>
                  <Foto path={p.foto_path} nome={p.nome} className="h-24 w-20 !rounded-none" />
                </button>
              </div>
              <div className="serrilha-v" />
              <div className="flex min-w-0 flex-1 flex-col gap-1 px-4 py-4">
                <div className="text-[19px] font-semibold leading-tight">{p.nome}</div>
                <div className="text-sm text-gray-500 dark:text-gray-400">CPF {p.cpf}</div>
                <div className="text-sm text-gray-500 dark:text-gray-400">{p.acompanhante ? `Acompanhante: ${p.acompanhante}` : 'Sem acompanhante'}</div>
                {i.pendente && <div className="text-sm font-medium text-orange-700 dark:text-orange-300">Sobe quando a internet voltar</div>}
                <div className="flex-1" />
                {feito ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className={cx('carimbo inline-flex items-center gap-1.5 rounded-md border-2 px-2.5 py-1 text-[15px] font-semibold', corFeito)}>
                      <Check className="h-4 w-4" strokeWidth={2.5} />
                      {i[campoEm] ? `${ehAbada ? 'Abadá entregue às' : 'Entrou às'} ${hora(i[campoEm])}` : (ehAbada ? 'Abadá entregue' : 'Entrou')}
                    </span>
                    {i[campoPor] && <span className="text-[13px] text-gray-500 dark:text-gray-400">por {i[campoPor]}</span>}
                    {!isLeitor && (
                      <Botao v="fantasma" className="ml-auto !px-3 !text-sm" carregando={ocupado === i.id} onClick={() => alternar(i, false)}>
                        <Undo2 className="h-4 w-4" /> Desfazer
                      </Botao>
                    )}
                  </div>
                ) : (
                  <Botao className="mt-2 self-start" carregando={ocupado === i.id} onClick={() => alternar(i, true)}>
                    {ehAbada ? 'Entregar abadá' : 'Confirmar entrada'}
                  </Botao>
                )}
              </div>
            </div>
          )
        })}
      </div>
      {mais}

      <Modal aberto={!!foto} onFechar={() => setFoto(null)} titulo={foto?.nome} largura="max-w-lg">
        {foto && <Foto path={foto.foto_path} className="h-auto w-full !rounded-xl" />}
      </Modal>
    </div>
  )
}
