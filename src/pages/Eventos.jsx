import { useMemo, useState } from 'react'
import { Calendar, Plus, Pencil, Trash2, Power, MapPin, Users, ImagePlus } from 'lucide-react'
import { useApp, contaNoEvento } from '../lib/store'
import { api, comprimirImagem, urlArquivo } from '../lib/api'
import { dataBR, hojeSP, cx } from '../lib/utils'

const MESES = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ']
import { Badge, Botao, Card, Campo, Confirmar, Foto, Modal, Titulo, Vazio, inputCls, useAosPoucos } from '../components/ui'

function EventoForm({ evento, onFechar }) {
  const { salvarEvento, avisar } = useApp()
  const [f, setF] = useState(() => ({ nome: '', data: '', hora: '', local: '', descricao: '', ativo: true, imagem_url: '', ...(evento || {}) }))
  const [img, setImg] = useState(null)
  const [ok, setOk] = useState(false)

  async function salvar(e) {
    e.preventDefault()
    if (!f.nome.trim()) return avisar('Informe o nome do evento', 'erro')
    setOk(true)
    try {
      let imagem_url = f.imagem_url || null
      if (img) {
        const blob = await comprimirImagem(img, 1400)
        const caminho = `${Date.now()}.jpg`
        await api.enviarArquivo('eventos', caminho, blob, 'image/jpeg')
        imagem_url = urlArquivo('eventos', caminho)
      }
      await salvarEvento({
        ...(evento?.id ? { id: evento.id } : {}),
        nome: f.nome.trim(), data: f.data || null, hora: f.hora || null, local: f.local || null, descricao: f.descricao || null, ativo: f.ativo, imagem_url,
      })
      avisar('Evento salvo!')
      onFechar()
    } catch (err) {
      avisar('Erro: ' + err.message, 'erro')
    } finally {
      setOk(false)
    }
  }

  return (
    <form onSubmit={salvar} className="space-y-4">
      <Campo label="Nome" obrigatorio value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Campo label="Data" type="date" value={f.data || ''} onChange={(e) => setF({ ...f, data: e.target.value })} />
        <Campo label="Horário" type="time" value={f.hora || ''} onChange={(e) => setF({ ...f, hora: e.target.value })} />
        <Campo label="Local" value={f.local || ''} onChange={(e) => setF({ ...f, local: e.target.value })} />
      </div>
      <Campo label="Descrição">
        <textarea rows={3} className={inputCls} value={f.descricao || ''} onChange={(e) => setF({ ...f, descricao: e.target.value })} />
      </Campo>
      <div className="flex flex-wrap items-center gap-3">
        {(img || f.imagem_url) && <img src={img ? URL.createObjectURL(img) : f.imagem_url} alt="" className="h-20 w-32 rounded-lg object-cover" />}
        <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border border-gray-200 bg-white px-3 text-sm font-medium dark:border-gray-700 dark:bg-gray-800">
          <ImagePlus className="h-4 w-4" /> Imagem do evento
          <input type="file" accept="image/*" className="hidden" onChange={(e) => setImg(e.target.files?.[0] || null)} />
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={f.ativo} onChange={(e) => setF({ ...f, ativo: e.target.checked })} className="h-4 w-4 accent-purple-600" />
        Evento ativo
      </label>
      {evento?.ativo && !f.ativo && (
        <p className="rounded-md border border-orange-500 p-3 text-sm text-orange-700 dark:text-orange-300">
          Ao desativar, as inscrições ativas deste evento serão canceladas (fica registrado no histórico).
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Botao type="button" v="secundario" onClick={onFechar}>Cancelar</Botao>
        <Botao carregando={ok}>Salvar evento</Botao>
      </div>
    </form>
  )
}

export default function Eventos() {
  const { eventos, inscPorEvento, pessoaPorId, salvarEvento, excluirEvento, avisar } = useApp()
  const [form, setForm] = useState(null) // {} novo | evento
  const [apagar, setApagar] = useState(null)
  const [verInscritos, setVerInscritos] = useState(null)
  const hoje = hojeSP()

  const inscritos = (id) => (inscPorEvento[id] || []).filter(contaNoEvento)
  const listaInscritos = useMemo(() => (verInscritos ? inscritos(verInscritos.id) : [])
    .map((i) => ({ i, p: pessoaPorId[i.pessoa_id] }))
    .filter((x) => x.p)
    .sort((a, b) => a.p.nome.localeCompare(b.p.nome, 'pt-BR')), [verInscritos, inscPorEvento, pessoaPorId]) // eslint-disable-line react-hooks/exhaustive-deps
  const [inscritosNaTela, maisInscritos] = useAosPoucos(listaInscritos, verInscritos?.id)
  // ativos e futuros primeiro (por data), depois os encerrados (mais recentes primeiro)
  const ordenados = [...eventos].sort((a, b) => {
    const pa = a.ativo && (!a.data || a.data >= hoje) ? 0 : 1
    const pb = b.ativo && (!b.data || b.data >= hoje) ? 0 : 1
    if (pa !== pb) return pa - pb
    return pa === 0 ? (a.data || '9').localeCompare(b.data || '9') : (b.data || '').localeCompare(a.data || '')
  })

  return (
    <div>
      <Titulo icone={Calendar} acao={<Botao onClick={() => setForm({})}><Plus className="h-4 w-4" /> Novo evento</Botao>}>
        Eventos
      </Titulo>
      {eventos.length === 0 && <Card><Vazio>Nenhum evento cadastrado. Crie o primeiro para começar as inscrições.</Vazio></Card>}
      <div className="flex flex-col gap-4">
        {ordenados.map((e) => {
          const ins = inscritos(e.id)
          const passou = e.data && e.data < hoje
          const vale = e.ativo && !passou
          const [ano, mes, dia] = (e.data || '').split('-')
          return (
            <div key={e.id} className="flex min-h-[120px] overflow-hidden rounded-ingresso border border-gray-200 bg-white shadow-[0_1px_2px_rgba(30,11,63,0.06)] dark:border-gray-700 dark:bg-gray-800">
              <div className={cx('relative flex w-[104px] shrink-0 flex-col items-center justify-center gap-1',
                vale ? 'bg-tinta text-white' : 'bg-gray-200 text-gray-500 dark:bg-gray-700 dark:text-gray-400')}>
                {e.imagem_url && <img src={e.imagem_url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover opacity-25" />}
                <span className="relative font-cartaz text-[44px] font-bold leading-[0.9]">{dia || '—'}</span>
                <span className="relative text-[13px] font-semibold tracking-wide">{mes ? MESES[+mes - 1] : 'sem data'}</span>
                {ano && <span className="relative text-[11px] opacity-80">{ano}</span>}
              </div>
              <div className="serrilha-v" />
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-4 px-5 py-4">
                <div className="min-w-[220px] flex-1">
                  <div className="font-cartaz text-[26px] font-semibold leading-[1.05]">{e.nome}</div>
                  {e.local && <div className="mt-1 flex items-center gap-1 text-sm text-gray-500 dark:text-gray-400"><MapPin className="h-3.5 w-3.5" />{e.local}</div>}
                  <div className="mt-1.5"><Badge cor={vale ? 'verde' : 'cinza'}>{!e.ativo ? 'Inativo' : passou ? 'Encerrado' : 'Ativo'}</Badge></div>
                </div>
                <button onClick={() => setVerInscritos(e)} className="grid grid-cols-3 gap-4 rounded-md px-2 py-1 text-center hover:bg-gray-50 dark:hover:bg-gray-700" title="Ver inscritos">
                  <span><span className="block text-[22px] font-semibold">{ins.length}</span><span className="text-[13px] text-gray-500 dark:text-gray-400">inscritos</span></span>
                  <span><span className="block text-[22px] font-semibold">{ins.filter((i) => i.conferido).length}</span><span className="text-[13px] text-gray-500 dark:text-gray-400">entraram</span></span>
                  <span><span className="block text-[22px] font-semibold">{ins.filter((i) => i.abada).length}</span><span className="text-[13px] text-gray-500 dark:text-gray-400">abadás</span></span>
                </button>
                <div className="flex gap-1">
                  <Botao v="contorno" className="!px-3" onClick={async () => {
                    try { await salvarEvento({ id: e.id, ativo: !e.ativo }); avisar(e.ativo ? 'Evento desativado' : 'Evento ativado') } catch (err) { avisar(err.message, 'erro') }
                  }}>
                    <Power className="h-4 w-4" /> {e.ativo ? 'Desativar' : 'Ativar'}
                  </Botao>
                  <Botao v="contorno" className="!w-11 !px-0" onClick={() => setForm(e)} aria-label={`Editar ${e.nome}`} title="Editar"><Pencil className="h-4 w-4" /></Botao>
                  <Botao v="contorno" className="!w-11 !px-0 !text-red-700 dark:!text-red-300" onClick={() => setApagar(e)} aria-label={`Excluir ${e.nome}`} title="Excluir"><Trash2 className="h-4 w-4" /></Botao>
                </div>
              </div>
            </div>
          )
        })}
      </div>

      <Modal aberto={!!form} onFechar={() => setForm(null)} titulo={form?.id ? 'Editar evento' : 'Novo evento'} largura="max-w-lg">
        {form && <EventoForm key={form.id || 'novo'} evento={form.id ? form : null} onFechar={() => setForm(null)} />}
      </Modal>

      <Modal aberto={!!verInscritos} onFechar={() => setVerInscritos(null)} titulo={`Inscritos — ${verInscritos?.nome || ''}`}>
        {verInscritos && (
          <div className="divide-y divide-gray-100 dark:divide-gray-700">
            {listaInscritos.length === 0 && <Vazio>Ninguém inscrito.</Vazio>}
            {inscritosNaTela.map(({ i, p }) => (
                <div key={i.id} className="flex items-center gap-3 py-2">
                  <Foto path={p.foto_path} className="h-9 w-9" />
                  <span className="flex-1 truncate text-sm">{p.nome}</span>
                  {i.conferido && <Badge cor="verde">Entrou</Badge>}
                </div>
              ))}
            {maisInscritos}
          </div>
        )}
      </Modal>

      <Confirmar aberto={!!apagar} titulo="Excluir evento"
        texto={`Excluir "${apagar?.nome}"? Todas as inscrições e conferências deste evento serão apagadas. Para manter o histórico, prefira desativar.`}
        textoSim="Excluir" onNao={() => setApagar(null)}
        onSim={async () => {
          try { await excluirEvento(apagar.id); avisar('Evento excluído') } catch (err) { avisar(err.message, 'erro') }
          setApagar(null)
        }} />
    </div>
  )
}
