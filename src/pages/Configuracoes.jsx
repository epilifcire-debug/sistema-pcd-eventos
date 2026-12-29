import { useEffect, useState } from 'react'
import { ShieldCheck, Settings, HardDrive, Link2, Unlink, FolderOpen, UploadCloud, CheckCircle2, MessageCircle, ImageDown } from 'lucide-react'
import { useApp } from '../lib/store'
import { api, comprimirImagem } from '../lib/api'
import { enviarParaDrive, linkPastaDrive } from '../lib/drive'
import { dataHora } from '../lib/utils'
import { Badge, Botao, Campo, Card, Confirmar, Titulo } from '../components/ui'
import { CadastroAutenticador } from '../components/DuasEtapas'


export default function Configuracoes() {
  const { drive, carregarDrive, pessoas, recarregar, avisar } = useApp()
  const [ocupado, setOcupado] = useState(false)
  const [desconectar, setDesconectar] = useState(false)
  const [migrando, setMigrando] = useState(null)
  const [zap, setZap] = useState(null) // contagem da chave "Avisar pelo WhatsApp"
  const [ligarTodos, setLigarTodos] = useState(false)
  const [grandes, setGrandes] = useState(null) // fotos e imagens de evento acima de 400 KB
  const [reduzir, setReduzir] = useState(false)
  const [reduzindo, setReduzindo] = useState(null)
  const contarGrandes = () => api.arquivosGrandes().then(setGrandes).catch(() => setGrandes(null))
  useEffect(() => { contarGrandes() }, [])
  const mb = (b) => (b / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' MB'

  // reduz no navegador, com a mesma regra das fotos novas (foto 1200 px, evento 1600 px), e troca no banco
  async function reduzirFotos() {
    const lista = grandes || []
    const st = { feito: 0, total: lista.length, antes: 0, depois: 0, falhas: 0 }
    setReduzindo({ ...st })
    for (const a of lista) {
      try {
        const original = await api.baixarArquivo(a.bucket, a.path)
        const menor = await comprimirImagem(original, a.bucket === 'eventos' ? 1600 : 1200, a.bucket === 'eventos' ? 0.85 : 0.82)
        if (menor !== original && menor.size < original.size) {
          await api.enviarArquivo(a.bucket, a.path, menor, 'image/jpeg')
          st.antes += original.size; st.depois += menor.size
        }
      } catch { st.falhas++ }
      st.feito++
      setReduzindo({ ...st })
    }
    avisar(`Fotos reduzidas: ${mb(st.antes)} viraram ${mb(st.depois)}.${st.falhas ? ` ${st.falhas} falharam.` : ''}`, st.falhas ? 'erro' : 'ok')
    setReduzindo(null)
    contarGrandes()
  }

  const contarZap = () => api.whatsappTodosContar().then(setZap).catch(() => setZap(null))
  useEffect(() => { contarZap() }, [])

  // retorno do login do Google: #Configuracoes?google=ok
  useEffect(() => {
    const st = new URLSearchParams(window.location.hash.split('?')[1] || '').get('google')
    if (!st) return
    const msg = { ok: 'Google Drive conectado!', cancelado: 'Conexão cancelada.', expirado: 'O link expirou, tente de novo.', erro: 'Não foi possível conectar. Tente de novo.' }[st]
    avisar(msg || st, st === 'ok' ? 'ok' : 'erro')
    carregarDrive()
    window.history.replaceState(null, '', '#Configuracoes')
  }, [avisar, carregarDrive])

  async function conectar() {
    setOcupado(true)
    try {
      const r = await api.driveConectar(drive.email || '')
      window.location.href = r.url
    } catch (e) {
      avisar(e.message, 'erro')
      setOcupado(false)
    }
  }

  const antigos = pessoas.filter((p) => (p.documentos || []).some((d) => d.path))

  async function migrar() {
    setMigrando({ feito: 0, total: antigos.length, falhas: 0 })
    let falhas = 0
    for (const [n, p] of antigos.entries()) {
      try {
        const velhos = p.documentos.filter((d) => d.path)
        const arquivos = []
        for (const d of velhos) {
          const data = await api.baixarArquivo('documentos', d.path)
          arquivos.push(new File([data], d.nome || d.path.split('/').pop(), { type: data.type }))
        }
        const r = await enviarParaDrive({ id: p.id, nome: p.nome, cpf: p.cpf, drive_pasta_id: p.drive_pasta_id }, arquivos)
        const documentos = [
          ...p.documentos.filter((d) => !d.path),
          ...r.arquivos.map((a) => ({ nome: a.nome, drive_id: a.drive_id, mime: a.mime })),
        ]
        await api.atualizarDocumentos(p.id, documentos, r.pasta_id)
        for (const d of velhos) await api.removerArquivo('documentos', d.path)
      } catch {
        falhas++
      }
      setMigrando({ feito: n + 1, total: antigos.length, falhas })
    }
    await recarregar()
    avisar(falhas ? `${falhas} cadastro(s) não migraram; tente de novo.` : 'Documentos enviados ao Google Drive!', falhas ? 'erro' : 'ok')
    setMigrando(null)
  }

  return (
    <div>
      <Titulo icone={Settings}>Configurações</Titulo>

      <CartaoDuasEtapas avisar={avisar} />

      <Card className="mb-4 p-5">
        <div className="mb-3 flex items-center gap-2 font-semibold">
          <HardDrive className="h-5 w-5 text-purple-600" /> Google Drive (documentos)
        </div>
        {drive.conectado ? (
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge cor="verde">Conectado</Badge>
              <span className="font-medium">{drive.email}</span>
              {drive.conectado_em && <span className="text-xs text-gray-500">desde {dataHora(drive.conectado_em)}</span>}
            </div>
            <p className="text-gray-500">
              Os documentos e fotos de documentos vão para <b>Documentos PcD / nome do cadastro</b>. A foto de perfil continua no sistema.
            </p>
            <div className="flex flex-wrap gap-2">
              {drive.pasta_raiz && (
                <a href={linkPastaDrive(drive.pasta_raiz)} target="_blank" rel="noreferrer"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-gray-200 bg-white px-4 text-[15px] font-semibold dark:border-gray-700 dark:bg-gray-800">
                  <FolderOpen className="h-4 w-4" /> Abrir "Documentos PcD"
                </a>
              )}
              <Botao v="contorno" onClick={conectar} carregando={ocupado}><Link2 className="h-4 w-4" /> Reconectar conta Google</Botao>
              <Botao v="perigo" onClick={() => setDesconectar(true)}><Unlink className="h-4 w-4" /> Desconectar</Botao>
            </div>
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            <p className="text-gray-500">
              Conecte a conta Google da equipe (a mesma usada no Google Cloud). Enquanto não estiver conectado, os documentos ficam salvos no próprio sistema.
            </p>
            <Botao onClick={conectar} carregando={ocupado}><Link2 className="h-4 w-4" /> Conectar Google Drive</Botao>
          </div>
        )}
      </Card>

      {drive.conectado && antigos.length > 0 && (
        <Card className="p-5">
          <div className="mb-1 flex items-center gap-2 font-semibold"><UploadCloud className="h-5 w-5 text-purple-600" /> Documentos antigos</div>
          <p className="mb-3 text-sm text-gray-500">
            {antigos.length} cadastro(s) ainda têm documentos salvos no sistema. Envie para o Drive para ficar tudo no mesmo lugar.
          </p>
          {migrando ? (
            <div>
              <div className="mb-1 text-sm">Enviando… {migrando.feito}/{migrando.total}{migrando.falhas ? ` · ${migrando.falhas} falha(s)` : ''}</div>
              <div className="h-2 rounded bg-gray-200 dark:bg-gray-700">
                <div className="barra-progresso h-2 rounded bg-purple-600" style={{ transform: `scaleX(${migrando.feito / migrando.total})` }} />
              </div>
            </div>
          ) : (
            <Botao onClick={migrar}><UploadCloud className="h-4 w-4" /> Enviar para o Google Drive</Botao>
          )}
        </Card>
      )}

      <Card className="mt-4 p-5">
        <div className="mb-1 flex items-center gap-2 font-semibold"><MessageCircle className="h-5 w-5 text-purple-600" /> Aviso pelo WhatsApp</div>
        {zap ? (
          <>
            <p className="mb-3 text-sm text-gray-500">
              {zap.ja_ligados} de {zap.total} cadastros já recebem o aviso. {zap.a_ligar > 0
                ? <><b className="text-gray-900 dark:text-gray-100">{zap.a_ligar}</b> têm telefone e estão com a chave desligada.</>
                : 'Todos os cadastros com telefone já estão com a chave ligada.'}
              {zap.sem_telefone > 0 && ` ${zap.sem_telefone} não têm telefone válido e ficam de fora.`}
            </p>
            <Botao onClick={() => setLigarTodos(true)} disabled={zap.a_ligar === 0}><MessageCircle className="h-4 w-4" /> Ligar aviso de todos com telefone</Botao>
          </>
        ) : <p className="text-sm text-gray-500">Contando cadastros…</p>}
      </Card>


      {grandes && (grandes.length > 0 || reduzindo) && (
        <Card className="mt-4 p-5">
          <div className="mb-1 flex items-center gap-2 font-semibold"><ImageDown className="h-5 w-5 text-purple-600" /> Fotos pesadas</div>
          <p className="mb-3 text-sm text-gray-500">
            {grandes.length} foto(s) antigas somam {mb(grandes.reduce((t, a) => t + a.tamanho, 0))}. Reduzidas como as fotos novas, ficam leves para o celular, para a conferência sem internet e para o servidor.
          </p>
          {reduzindo ? (
            <div>
              <div className="mb-1 text-sm">Reduzindo… {reduzindo.feito}/{reduzindo.total}{reduzindo.falhas ? ` · ${reduzindo.falhas} falha(s)` : ''}</div>
              <div className="h-2 rounded bg-gray-200 dark:bg-gray-700">
                <div className="barra-progresso h-2 rounded bg-purple-600" style={{ transform: `scaleX(${reduzindo.feito / reduzindo.total})` }} />
              </div>
            </div>
          ) : (
            <Botao onClick={() => setReduzir(true)}><ImageDown className="h-4 w-4" /> Reduzir fotos pesadas</Botao>
          )}
        </Card>
      )}

      <Confirmar aberto={reduzir} perigo={false} titulo="Reduzir fotos pesadas" textoSim={`Reduzir ${grandes?.length ?? ''} fotos`}
        texto="Cada foto é trocada por uma versão menor (até 1200 px, como as fotos novas; imagens de evento até 1600 px). A original não fica guardada no sistema, então baixe antes o ZIP das fotos em Banco de dados se quiser uma cópia."
        onNao={() => setReduzir(false)}
        onSim={() => { setReduzir(false); reduzirFotos() }} />

      <Confirmar aberto={ligarTodos} perigo={false} titulo="Ligar aviso pelo WhatsApp" textoSim={`Ligar ${zap?.a_ligar ?? ''} cadastros`}
        texto={`A chave "Avisar pelo WhatsApp" vai ser ligada em ${zap?.a_ligar ?? 0} cadastros com telefone. Eles passam a receber pelo número da loja o aviso de cada evento marcado e, se o lembrete estiver ligado no bot, o lembrete da véspera. Dá para desligar um por um no cadastro.`}
        onNao={() => setLigarTodos(false)}
        onSim={async () => {
          try { const r = await api.whatsappTodosLigar(); await recarregar(); await contarZap(); avisar(`Aviso ligado em ${r.ligados} cadastros.`) } catch (e) { avisar(e.message, 'erro') }
          setLigarTodos(false)
        }} />

      <Confirmar aberto={desconectar} titulo="Desconectar Google Drive" textoSim="Desconectar o Drive"
        texto="Os arquivos continuam no Drive, mas o sistema não vai conseguir abrir nem enviar documentos até conectar de novo."
        onNao={() => setDesconectar(false)}
        onSim={async () => {
          try { await api.driveDesconectar(); await carregarDrive(); avisar('Desconectado') } catch (e) { avisar(e.message, 'erro') }
          setDesconectar(false)
        }} />
    </div>
  )
}

/** Duas etapas do administrador logado: cadastrar ou trocar de celular (pede a senha e, se já houver cadastro, o código atual). */
function CartaoDuasEtapas({ avisar }) {
  const [info, setInfo] = useState(null)
  const [passo, setPasso] = useState('ver') // ver | confirmar | cadastrar
  const [senha, setSenha] = useState('')
  const [codigo, setCodigo] = useState('')
  useEffect(() => { api.duasEtapas().then(setInfo).catch(() => setInfo(null)) }, [])
  const ativo = !!info?.ativo
  const pedeCodigo = ativo && info?.modo !== 'desligada' // desligada: a senha basta para cadastrar outro celular
  return (
    <Card className="mb-4 p-5">
      <div className="mb-3 flex items-center gap-2 font-semibold"><ShieldCheck className="h-5 w-5 text-purple-600" /> Duas etapas (Google Authenticator)</div>
      {passo === 'cadastrar' ? (
        <div className="max-w-sm"><CadastroAutenticador credenciais={{ senha, codigo: pedeCodigo ? codigo : undefined }} avisar={avisar} aoFim={() => location.reload()} aoVoltar={() => setPasso('confirmar')} /></div>
      ) : (
        <div className="space-y-3 text-sm">
          <p className="text-gray-600 dark:text-gray-300">{!info ? 'Carregando…' : ativo
            ? `Ativo: você entra com a senha e o código do Google Authenticator. Restam ${info.reserva} códigos de reserva.`
            : 'Ainda não cadastrado. Administradores entram com a senha e com o código do Google Authenticator.'}</p>
          {passo === 'ver' ? (
            <Botao v="secundario" disabled={!info} onClick={() => setPasso('confirmar')}>{ativo ? 'Trocar de celular ou gerar códigos novos' : 'Cadastrar o celular'}</Botao>
          ) : (
            <form className="max-w-sm space-y-3" onSubmit={(e) => {
              e.preventDefault()
              if (!senha) return avisar('Digite a sua senha', 'erro')
              if (pedeCodigo && !codigo) return avisar('Digite o código atual ou um de reserva', 'erro')
              setPasso('cadastrar')
            }}>
              <Campo label="Sua senha" type="password" autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} />
              {pedeCodigo && <Campo label="Código atual do autenticador (ou um de reserva)" autoComplete="one-time-code" value={codigo} onChange={(e) => setCodigo(e.target.value)} />}
              <Botao>Continuar</Botao>
            </form>
          )}
        </div>
      )}
    </Card>
  )
}
