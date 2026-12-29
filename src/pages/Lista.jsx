import { useEffect, useMemo, useState } from 'react'
import { Users, Search, Pencil, Trash2, Eye, FileText, Phone, FolderOpen, HardDrive } from 'lucide-react'
import { useApp } from '../lib/store'
import { abrirDocumento, linkPastaDrive } from '../lib/drive'
import { cx, normalizar, soDigitos, dataHora, mascaraTelefone } from '../lib/utils'
import { Badge, Botao, Card, Confirmar, Foto, Modal, Selecao, Titulo, Vazio, inputCls, useAosPoucos } from '../components/ui'
import PessoaForm from '../components/PessoaForm'

// Bolinha do WhatsApp: verde = chave ligada; amarela = tem telefone, chave desligada; vermelha = sem telefone.
const ZAP = {
  verde: ['bg-green-500', 'Recebe aviso no WhatsApp'],
  amarela: ['bg-yellow-400', 'Tem telefone, mas a chave do WhatsApp está desligada'],
  vermelha: ['bg-red-500', 'Sem telefone cadastrado'],
}
const corZap = (p) => (soDigitos(p.telefone).length < 10 ? 'vermelha' : p.avisar_whatsapp ? 'verde' : 'amarela')
function BolinhaZap({ p }) {
  const [cls, txt] = ZAP[corZap(p)]
  return <span title={txt} className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${cls}`}><span className="sr-only">{txt}</span></span>
}

export default function Lista() {
  const { pessoas, eventos, eventoPorId, eventosAtivosDaPessoa, inscPorPessoa, excluirPessoa, avisar, isAdmin } = useApp()
  const [busca, setBusca] = useState('')
  const [evento, setEvento] = useState('')
  const [status, setStatus] = useState('')
  const [editar, setEditar] = useState(null)
  const [ver, setVer] = useState(null)
  const [apagar, setApagar] = useState(null)
  const [fotoGrande, setFotoGrande] = useState(null)

  const filtradas = useMemo(() => {
    const t = normalizar(busca)
    const d = soDigitos(busca)
    return pessoas.filter((p) => {
      if (status && (p.status || 'ativo') !== status) return false
      if (evento && !eventosAtivosDaPessoa(p.id).includes(evento)) return false
      if (!t) return true
      return (
        normalizar(p.nome).includes(t) ||
        (d && (p.cpf_digitos?.includes(d) || soDigitos(p.telefone).includes(d))) ||
        normalizar(p.email).includes(t) ||
        normalizar(p.tipo_deficiencia).includes(t)
      )
    })
  }, [pessoas, busca, evento, status, eventosAtivosDaPessoa])
  const [naTela, mais] = useAosPoucos(filtradas, `${busca}|${evento}|${status}`)
  // cascata curta só na primeira montagem da lista (busca e filtros trocam sem animar)
  const [cascata, setCascata] = useState(true)
  useEffect(() => { const t = setTimeout(() => setCascata(false), 400); return () => clearTimeout(t) }, [])

  return (
    <div>
      <Titulo icone={Users} acao={<a href="#New" className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-tinta px-4 text-[15px] font-semibold text-white hover:bg-purple-800 dark:bg-purple-300 dark:text-gray-900">Novo cadastro</a>}>Cadastros <span className="ml-1 align-middle font-sans text-base font-normal text-gray-500 dark:text-gray-400">{filtradas.length} pessoas</span></Titulo>
      <Card className="mb-4 grid gap-3 p-4 sm:grid-cols-[1fr_220px_160px]">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
          <input className={inputCls + ' pl-9'} placeholder="Buscar por nome, CPF, e-mail, deficiência ou telefone"
            value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        <Selecao value={evento} onChange={(e) => setEvento(e.target.value)}>
          <option value="">Todos os eventos</option>
          {eventos.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
        </Selecao>
        <Selecao value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Todos os status</option>
          <option value="ativo">Ativo</option>
          <option value="inativo">Inativo</option>
        </Selecao>
      </Card>

      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 px-1 text-xs text-gray-500">
        {Object.entries(ZAP).map(([k, [cls, txt]]) => (
          <span key={k} className="flex items-center gap-1.5"><span className={`inline-block h-2.5 w-2.5 rounded-full ${cls}`} />{txt}</span>
        ))}
      </div>

      <Card className={cx('divide-y divide-gray-100 dark:divide-gray-700', cascata && 'cascata')}>
        {filtradas.length === 0 && <Vazio>Nenhum cadastro encontrado.</Vazio>}
        {naTela.map((p) => (
          <div key={p.id} className="flex items-center gap-3 p-3 sm:p-4">
            <Foto path={p.foto_path} nome={p.nome} onClick={p.foto_path ? () => setFotoGrande(p) : undefined} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <BolinhaZap p={p} />
                <span className="truncate font-medium">{p.nome}</span>
                {p.status === 'inativo' && <Badge cor="cinza">Inativo</Badge>}
              </div>
              <div className="text-xs text-gray-500">{p.cpf}{p.tipo_deficiencia ? ` · ${p.tipo_deficiencia}` : ''}</div>
              <div className="mt-1 flex flex-wrap gap-1">
                {eventosAtivosDaPessoa(p.id).map((id) => eventoPorId[id] && <Badge key={id}>{eventoPorId[id].nome}</Badge>)}
              </div>
            </div>
            <div className="flex shrink-0 gap-1">
              <button title="Ver" onClick={() => setVer(p)} className="grid h-11 w-11 place-items-center rounded-md hover:bg-gray-100 dark:hover:bg-gray-700"><Eye className="h-4 w-4" /></button>
              <button title="Editar" onClick={() => setEditar(p)} className="grid h-11 w-11 place-items-center rounded-md text-purple-600 hover:bg-purple-50 dark:text-purple-300 dark:hover:bg-gray-700"><Pencil className="h-4 w-4" /></button>
              <button title="Excluir" onClick={() => setApagar(p)} className="grid h-11 w-11 place-items-center rounded-md text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-gray-700"><Trash2 className="h-4 w-4" /></button>
            </div>
          </div>
        ))}
        {mais}
      </Card>

      <Modal aberto={!!editar} onFechar={() => setEditar(null)} titulo="Editar cadastro">
        {editar && <PessoaForm key={editar.id} pessoa={editar} onSalvo={() => setEditar(null)} />}
      </Modal>

      <Modal aberto={!!ver} onFechar={() => setVer(null)} titulo="Detalhes do cadastro">
        {ver && (
          <div className="space-y-4 text-sm">
            <div className="flex items-center gap-4">
              <Foto path={ver.foto_path} nome={ver.nome} className="h-20 w-20" />
              <div>
                <div className="text-lg font-semibold">{ver.nome}</div>
                <div className="text-gray-500">{ver.cpf}</div>
                {ver.telefone && <a href={`tel:${soDigitos(ver.telefone)}`} className="flex items-center gap-1 text-purple-600"><Phone className="h-3 w-3" />{mascaraTelefone(ver.telefone)}</a>}
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-3">
              {[['E-mail', ver.email], ['Deficiência', ver.tipo_deficiencia], ['CID', ver.cid], ['Status', ver.status],
                ['Acompanhante', ver.acompanhante], ['CPF acompanhante', ver.cpf_acompanhante]].map(([k, v]) => (
                <div key={k}><dt className="text-xs text-gray-500">{k}</dt><dd>{v || '—'}</dd></div>
              ))}
            </dl>
            {ver.observacoes && <p className="rounded-lg bg-gray-50 dark:bg-gray-900 p-3">{ver.observacoes}</p>}
            <div>
              <div className="mb-1 text-xs text-gray-500">Eventos</div>
              <div className="space-y-1">
                {(inscPorPessoa[ver.id] || []).map((i) => (
                  <div key={i.id} className="flex flex-wrap items-center gap-2">
                    <Badge cor={i.status === 'ativa' ? 'roxo' : 'cinza'}>{eventoPorId[i.evento_id]?.nome || 'Evento removido'}</Badge>
                    {i.status !== 'ativa' && <span className="text-xs text-gray-400">cancelada</span>}
                    {i.conferido && <Badge cor="verde">Conferido {i.conferido_em ? dataHora(i.conferido_em) : '(sem horário)'}</Badge>}
                    {i.abada && <Badge cor="laranja">Abadá</Badge>}
                  </div>
                ))}
              </div>
            </div>
            {((ver.documentos || []).length > 0 || ver.drive_pasta_id) && (
              <div>
                <div className="mb-1 flex items-center justify-between text-xs text-gray-500">
                  <span>Documentos</span>
                  {isAdmin && ver.drive_pasta_id && (
                    <a href={linkPastaDrive(ver.drive_pasta_id)} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-purple-600 hover:underline">
                      <FolderOpen className="h-3 w-3" /> Pasta no Drive
                    </a>
                  )}
                </div>
                {(ver.documentos || []).map((d) => (
                  <button key={d.drive_id || d.path} className="flex items-center gap-2 text-purple-600 hover:underline"
                    onClick={() => abrirDocumento(d).catch((e) => avisar(e.message, 'erro'))}>
                    <FileText className="h-4 w-4" /> {d.nome} {d.drive_id && <HardDrive className="h-3 w-3 text-gray-400" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal aberto={!!fotoGrande} onFechar={() => setFotoGrande(null)} titulo={fotoGrande?.nome} largura="max-w-lg">
        {fotoGrande && <Foto path={fotoGrande.foto_path} className="h-auto w-full !rounded-xl" />}
      </Modal>

      <Confirmar aberto={!!apagar} titulo="Excluir cadastro"
        texto={`Excluir ${apagar?.nome}? A foto, os documentos e as inscrições também serão apagados.`}
        textoSim="Excluir" onNao={() => setApagar(null)}
        onSim={async () => {
          try { const r = await excluirPessoa(apagar); avisar(r?.drive_pendente ? 'Cadastro excluído, mas os documentos no Google Drive não foram apagados. Apague a pasta da pessoa no Drive.' : 'Cadastro excluído') } catch (e) { avisar(e.message, 'erro') }
          setApagar(null)
        }} />
    </div>
  )
}
