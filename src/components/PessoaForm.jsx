import { useEffect, useMemo, useState } from 'react'
import { Camera, ImagePlus, FileUp, Trash2, FileText, Save, FolderOpen, HardDrive } from 'lucide-react'
import { useApp } from '../lib/store'
import { api, comprimirImagem } from '../lib/api'
import { enviarParaDrive, removerDoDrive, abrirDocumento, linkPastaDrive } from '../lib/drive'
import { mascaraCPF, mascaraTelefone, cpfValido, soDigitos, dataBR, cx } from '../lib/utils'
import { Botao, Campo, Foto, Selecao, inputCls } from './ui'

const TIPOS = ['Física', 'Visual', 'Auditiva', 'Intelectual', 'TEA (Autismo)', 'Múltipla', 'Mobilidade reduzida']

const chaveDoc = (d) => d.drive_id || d.path

function nomeFotoDoc() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `Documento_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.jpg`
}

const vazio = {
  nome: '', cpf: '', telefone: '', email: '', tipo_deficiencia: '', cid: '', status: 'ativo',
  acompanhante: '', cpf_acompanhante: '', observacoes: '', foto_path: null, documentos: [], drive_pasta_id: null,
  avisar_whatsapp: false,
}

export default function PessoaForm({ pessoa, onSalvo }) {
  const { eventos, eventosDisponiveis, eventosAtivosDaPessoa, pessoas, salvarPessoa, avisar, drive, isAdmin } = useApp()
  const editando = Boolean(pessoa?.id)
  const [f, setF] = useState(() => ({ ...vazio, ...(pessoa || {}), telefone: mascaraTelefone(pessoa?.telefone || '') }))
  const [sel, setSel] = useState(() => (pessoa?.id ? eventosAtivosDaPessoa(pessoa.id) : []))
  const [novaFoto, setNovaFoto] = useState(null) // { file, preview }
  const [novosDocs, setNovosDocs] = useState([])
  const [docsRemovidos, setDocsRemovidos] = useState([])
  const [salvando, setSalvando] = useState(false)

  useEffect(() => () => novaFoto && URL.revokeObjectURL(novaFoto.preview), [novaFoto])

  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))

  // eventos que aparecem para escolher: disponíveis + os que a pessoa já tem
  const opcoes = useMemo(() => {
    const ids = new Set([...eventosDisponiveis.map((e) => e.id), ...sel])
    return eventos.filter((e) => ids.has(e.id)).sort((a, b) => (a.data || '9').localeCompare(b.data || '9'))
  }, [eventos, eventosDisponiveis, sel])

  const duplicado = useMemo(() => {
    const d = soDigitos(f.cpf)
    if (d.length !== 11) return null
    return pessoas.find((p) => p.cpf_digitos === d && p.id !== pessoa?.id) || null
  }, [f.cpf, pessoas, pessoa])

  function escolherFoto(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setNovaFoto({ file, preview: URL.createObjectURL(file) })
  }

  async function salvar(e) {
    e.preventDefault()
    if (!f.nome.trim() || !f.cpf.trim()) return avisar('Nome e CPF são obrigatórios', 'erro')
    if (!cpfValido(f.cpf) && !confirm('O CPF parece inválido. Salvar mesmo assim?')) return
    if (duplicado) return avisar(`CPF já cadastrado para ${duplicado.nome}. Edite o cadastro existente.`, 'erro')

    setSalvando(true)
    try {
      const id = pessoa?.id || crypto.randomUUID().replace(/-/g, '')
      let foto_path = f.foto_path
      if (novaFoto) {
        const blob = await comprimirImagem(novaFoto.file)
        const caminho = `${id}/${Date.now()}.jpg`
        await api.enviarArquivo('fotos', caminho, blob, 'image/jpeg')
        if (f.foto_path) await api.removerArquivo('fotos', f.foto_path)
        foto_path = caminho
      }
      // Documentos: Google Drive (se conectado) ou banco do app
      let documentos = (f.documentos || []).filter((d) => !docsRemovidos.includes(chaveDoc(d)))
      let drive_pasta_id = f.drive_pasta_id || null
      if (novosDocs.length) {
        const arquivos = []
        for (const file of novosDocs) {
          if (file.type.startsWith('image/')) {
            const blob = await comprimirImagem(file, 2200, 0.85)
            arquivos.push(new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }))
          } else arquivos.push(file)
        }
        if (drive.conectado) {
          const r = await enviarParaDrive({ id, nome: f.nome.trim(), cpf: f.cpf, drive_pasta_id }, arquivos)
          drive_pasta_id = r.pasta_id
          documentos.push(...r.arquivos.map((a) => ({ nome: a.nome, drive_id: a.drive_id, mime: a.mime })))
        } else {
          for (const file of arquivos) {
            const caminho = `${id}/${Date.now()}_${file.name.replace(/[^\w.-]+/g, '_')}`
            await api.enviarArquivo('documentos', caminho, file, file.type)
            documentos.push({ nome: file.name, path: caminho })
          }
        }
      }
      const removidos = (f.documentos || []).filter((d) => docsRemovidos.includes(chaveDoc(d)))
      const doBanco = removidos.filter((d) => d.path).map((d) => d.path)
      for (const c of doBanco) await api.removerArquivo('documentos', c)
      for (const d of removidos.filter((x) => x.drive_id)) {
        await removerDoDrive(d.drive_id).catch(() => {}) // vai para a lixeira do Drive
      }

      const dados = {
        nome: f.nome.trim(), cpf: mascaraCPF(f.cpf), telefone: f.telefone || null, email: f.email?.trim() || null,
        tipo_deficiencia: f.tipo_deficiencia || null, cid: f.cid || null, status: f.status,
        acompanhante: f.acompanhante || null, cpf_acompanhante: f.cpf_acompanhante || null,
        observacoes: f.observacoes || null, foto_path, documentos, drive_pasta_id,
        avisar_whatsapp: Boolean(f.avisar_whatsapp && soDigitos(f.telefone).length >= 10),
      }
      await salvarPessoa({ ...dados, id }, sel, editando)
      avisar(editando ? 'Cadastro atualizado!' : 'Cadastro salvo!')
      if (!editando) {
        setF(vazio); setSel([]); setNovaFoto(null); setNovosDocs([]); setDocsRemovidos([])
      }
      onSalvo?.()
    } catch (err) {
      avisar(err.status === 409 ? err.message : 'Erro ao salvar: ' + err.message, 'erro')
    } finally {
      setSalvando(false)
    }
  }

  return (
    <form onSubmit={salvar} className="space-y-5">
      {/* aviso na coleta (LGPD): para que servem os dados, com link para a política */}
      <p className="rounded-painel border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-600 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300">
        Estes dados servem só para conferir o direito ao acesso PCD nos eventos. CID e laudo ficam fora do alcance da portaria.{' '}
        <a href="/privacidade" target="_blank" rel="noreferrer" className="font-medium text-purple-600 underline dark:text-purple-300">Privacidade</a>
      </p>
      {/* Foto */}
      <div className="flex items-center gap-4">
        {novaFoto ? (
          <img src={novaFoto.preview} alt="" className="h-24 w-24 rounded-full object-cover" />
        ) : (
          <Foto path={f.foto_path} nome={f.nome} className="h-24 w-24" />
        )}
        <div className="flex flex-wrap gap-2">
          <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md bg-tinta px-4 text-[15px] font-semibold text-white hover:bg-purple-800 dark:bg-purple-300 dark:text-gray-900">
            <Camera className="h-4 w-4" /> Câmera
            <input type="file" accept="image/*" capture="environment" className="hidden" onChange={escolherFoto} />
          </label>
          <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border border-gray-200 bg-white px-4 text-[15px] font-medium hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800">
            <ImagePlus className="h-4 w-4" /> Galeria
            <input type="file" accept="image/*" className="hidden" onChange={escolherFoto} />
          </label>
          {(novaFoto || f.foto_path) && (
            <Botao type="button" v="fantasma" onClick={() => { setNovaFoto(null); setF((x) => ({ ...x, foto_path: novaFoto ? x.foto_path : null })) }}>
              <Trash2 className="h-4 w-4" /> Remover
            </Botao>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Campo label="Nome completo" obrigatorio value={f.nome} onChange={set('nome')} />
        <Campo label="CPF" obrigatorio inputMode="numeric" value={f.cpf}
          onChange={(e) => setF((x) => ({ ...x, cpf: mascaraCPF(e.target.value) }))}
          erro={duplicado ? `CPF já cadastrado: ${duplicado.nome}` : f.cpf.length === 14 && !cpfValido(f.cpf) ? 'CPF inválido' : null} />
        <Campo label="Telefone" inputMode="tel" value={f.telefone || ''} onChange={(e) => setF((x) => ({ ...x, telefone: mascaraTelefone(e.target.value) }))} />
        <Campo label="E-mail" type="email" value={f.email || ''} onChange={set('email')} />
        <label className={cx('flex min-h-[44px] items-center gap-3 rounded-md border border-gray-200 px-3 text-[15px] dark:border-gray-700 sm:col-span-2',
          soDigitos(f.telefone).length < 10 && 'opacity-60')}>
          <input type="checkbox" className="h-5 w-5 accent-purple-600" disabled={soDigitos(f.telefone).length < 10}
            checked={Boolean(f.avisar_whatsapp) && soDigitos(f.telefone).length >= 10}
            onChange={(e) => setF((x) => ({ ...x, avisar_whatsapp: e.target.checked }))} />
          <span>Avisar pelo WhatsApp<small className="block text-xs text-gray-500">A pessoa recebe no telefone acima uma mensagem a cada evento pedido.</small></span>
        </label>
        <Campo label="Tipo de deficiência">
          <input className={inputCls} list="tipos-def" value={f.tipo_deficiencia || ''} onChange={set('tipo_deficiencia')} />
          <datalist id="tipos-def">{TIPOS.map((t) => <option key={t} value={t} />)}</datalist>
        </Campo>
        <Campo label="CID" value={f.cid || ''} onChange={set('cid')} />
        <Campo label="Acompanhante" value={f.acompanhante || ''} onChange={set('acompanhante')} />
        <Campo label="CPF do acompanhante" inputMode="numeric" value={f.cpf_acompanhante || ''}
          onChange={(e) => setF((x) => ({ ...x, cpf_acompanhante: mascaraCPF(e.target.value) }))} />
        <Campo label="Status">
          <Selecao value={f.status} onChange={set('status')}>
            <option value="ativo">Ativo</option>
            <option value="inativo">Inativo</option>
          </Selecao>
        </Campo>
      </div>

      {/* Eventos */}
      <div>
        <span className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">Eventos</span>
        {opcoes.length === 0 ? (
          <p className="text-sm text-gray-500">Nenhum evento ativo com data futura.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {opcoes.map((e) => {
              const on = sel.includes(e.id)
              return (
                <button type="button" key={e.id}
                  onClick={() => setSel((s) => (on ? s.filter((x) => x !== e.id) : [...s, e.id]))}
                  aria-pressed={on}
                  className={cx('min-h-[44px] rounded-md border px-4 text-[15px] transition-colors',
                    on ? 'border-purple-600 bg-purple-50 font-semibold text-purple-600 dark:bg-gray-700 dark:text-purple-300' : 'border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800 hover:border-purple-400')}>
                  {e.nome}{e.data ? ` · ${dataBR(e.data)}` : ''}
                </button>
              )
            })}
          </div>
        )}
      </div>

      {/* Documentos */}
      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Documentos</span>
          <div className="flex items-center gap-3 text-xs">
            {drive.conectado
              ? <span className="flex items-center gap-1 text-green-600"><HardDrive className="h-3 w-3" /> Salvos no Google Drive</span>
              : <span className="text-gray-400">Salvos no sistema</span>}
            {isAdmin && f.drive_pasta_id && (
              <a href={linkPastaDrive(f.drive_pasta_id)} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-purple-600 hover:underline">
                <FolderOpen className="h-3 w-3" /> Abrir pasta
              </a>
            )}
          </div>
        </div>
        <div className="space-y-2">
          {(f.documentos || []).filter((d) => !docsRemovidos.includes(chaveDoc(d))).map((d) => (
            <div key={chaveDoc(d)} className="flex items-center justify-between rounded-lg bg-gray-50 dark:bg-gray-900 px-3 py-2 text-sm">
              <button type="button" className="flex items-center gap-2 truncate text-purple-600 hover:underline"
                onClick={() => abrirDocumento(d).catch((e) => avisar(e.message, 'erro'))}>
                <FileText className="h-4 w-4 shrink-0" /> <span className="truncate">{d.nome}</span>
                {d.drive_id && <HardDrive className="h-3 w-3 shrink-0 text-gray-400" />}
              </button>
              <button type="button" title="Remover" onClick={() => setDocsRemovidos((r) => [...r, chaveDoc(d)])} className="text-red-500"><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
          {novosDocs.map((file, i) => (
            <div key={i} className="flex items-center justify-between rounded-lg bg-purple-50 dark:bg-purple-900/20 px-3 py-2 text-sm">
              <span className="truncate">{file.name} (novo)</span>
              <button type="button" onClick={() => setNovosDocs((n) => n.filter((_, j) => j !== i))} className="text-red-500"><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border border-dashed border-gray-300 px-4 text-[15px] hover:bg-gray-50 dark:border-gray-600 dark:hover:bg-gray-700">
              <Camera className="h-4 w-4" /> Fotografar documento
              <input type="file" accept="image/*" capture="environment" className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) setNovosDocs((n) => [...n, new File([file], nomeFotoDoc(), { type: file.type || 'image/jpeg' })])
                }} />
            </label>
            <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border border-dashed border-gray-300 px-4 text-[15px] hover:bg-gray-50 dark:border-gray-600 dark:hover:bg-gray-700">
              <FileUp className="h-4 w-4" /> Anexar arquivo
              <input type="file" multiple accept="image/*,application/pdf" className="hidden"
                onChange={(e) => {
                  const todos = [...e.target.files]
                  const ok = todos.filter((a) => a.type === 'application/pdf' || (a.type.startsWith('image/') && a.type !== 'image/svg+xml'))
                  if (ok.length < todos.length) avisar('Só PDF e foto podem ser anexados. Os outros arquivos foram ignorados.', 'erro')
                  setNovosDocs((n) => [...n, ...ok]); e.target.value = ''
                }} />
            </label>
          </div>
          {novosDocs.length > 0 && <p className="text-xs text-gray-500">Os documentos novos são enviados ao salvar o cadastro.</p>}
        </div>
      </div>

      <Campo label="Observações">
        <textarea className={inputCls} rows={3} value={f.observacoes || ''} onChange={set('observacoes')} />
      </Campo>

      {/* No celular a barra gruda acima do menu de baixo (59px + área segura); no modal de edição, no fim do modal */}
      <div className={cx('sticky z-20 border-t border-gray-200 dark:border-gray-700 bg-white/95 dark:bg-gray-800/95 py-3 backdrop-blur sm:static sm:mx-0 sm:mb-0 sm:border-0 sm:bg-transparent sm:p-0',
        onSalvo ? 'bottom-0 -mx-5 -mb-5 px-5 pb-[max(env(safe-area-inset-bottom),12px)]' : '-mx-4 px-4 bottom-[calc(59px+max(env(safe-area-inset-bottom),8px))]')}>
        <Botao className="w-full sm:w-auto" carregando={salvando}>
          <Save className="h-4 w-4" /> {editando ? 'Salvar alterações' : 'Salvar cadastro'}
        </Botao>
      </div>
    </form>
  )
}
