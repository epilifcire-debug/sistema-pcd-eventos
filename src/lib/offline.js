// Conferência offline: lista do evento + fotos guardadas no aparelho (IndexedDB)
// e fila das marcações feitas sem internet, enviada quando a conexão volta.

const DB = 'pcd-offline'
let conexao = null

function abrir() {
  if (conexao) return conexao
  conexao = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      db.createObjectStore('pacotes', { keyPath: 'evento_id' })
      db.createObjectStore('fotos')
      db.createObjectStore('fila', { keyPath: 'id', autoIncrement: true })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return conexao
}

async function tx(store, modo, fn) {
  const db = await abrir()
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, modo)
    const s = t.objectStore(store)
    const r = fn(s)
    t.oncomplete = () => resolve(r?.result)
    t.onerror = () => reject(t.error)
  })
}

export const listarPacotes = () => tx('pacotes', 'readonly', (s) => s.getAll())
export const salvarPacote = (p) => tx('pacotes', 'readwrite', (s) => s.put(p))
export const listarFila = () => tx('fila', 'readonly', (s) => s.getAll())
export const contarFila = () => tx('fila', 'readonly', (s) => s.count())
const tirarDaFila = (id) => tx('fila', 'readwrite', (s) => s.delete(id))
const porNaFila = (item) => tx('fila', 'readwrite', (s) => s.add(item))

const urls = new Map()
export async function fotoOffline(path) {
  if (!path) return null
  if (urls.has(path)) return urls.get(path)
  const blob = await tx('fotos', 'readonly', (s) => s.get(path)).catch(() => null)
  if (!blob) return null
  const u = URL.createObjectURL(blob)
  urls.set(path, u)
  return u
}

// LGPD (coleta mínima): o pacote guarda só o que a conferência usa. A portaria fica com o CPF mascarado
// e os 6 dígitos do meio para a busca; a equipe guarda os 11 dígitos. Nada de CID, deficiência, telefone ou observações.
const soDig = (v) => String(v || '').replace(/\D/g, '')
export function mascararCpf(cpf) {
  const d = soDig(cpf)
  return d.length === 11 ? `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**` : d ? '***' : ''
}
export function enxugarPessoa(p, portaria) {
  const d = p.cpf_digitos || (p.cpf_meio ? '' : soDig(p.cpf))
  const base = { id: p.id, nome: p.nome, foto_path: p.foto_path || null, acompanhante: p.acompanhante || null }
  if (portaria || !d) return { ...base, cpf: d ? mascararCpf(d) : p.cpf || '', cpf_meio: p.cpf_meio || (d.length === 11 ? d.slice(3, 9) : '') }
  return { ...base, cpf: p.cpf, cpf_digitos: d }
}

// Pacotes baixados antes da v2.8.0 guardavam a pessoa inteira: regrava no formato enxuto (uma vez, ao abrir o app)
export async function enxugarPacotes(portaria) {
  const pacotes = await listarPacotes()
  for (const pac of pacotes) {
    const novas = pac.pessoas.map((x) => enxugarPessoa(x, portaria))
    if (JSON.stringify(novas) !== JSON.stringify(pac.pessoas)) await salvarPacote({ ...pac, pessoas: novas })
  }
  return listarPacotes()
}

// Baixa o pacote do evento: dados das pessoas inscritas + fotos de perfil
export async function baixarPacote({ evento, inscricoes, pessoaPorId, baixarFoto, aoProgredir, portaria = false }) {
  const pessoas = {}
  for (const i of inscricoes) {
    const p = pessoaPorId[i.pessoa_id]
    if (p) pessoas[p.id] = enxugarPessoa(p, portaria)
  }
  const comFoto = Object.values(pessoas).filter((p) => p.foto_path)
  const jaTem = new Set(await tx('fotos', 'readonly', (s) => s.getAllKeys()))
  const faltam = comFoto.filter((p) => !jaTem.has(p.foto_path))
  let feito = comFoto.length - faltam.length
  let falhas = 0
  aoProgredir?.(feito, comFoto.length)
  for (let i = 0; i < faltam.length; i += 6) {
    await Promise.all(faltam.slice(i, i + 6).map(async (p) => {
      const blob = await baixarFoto(p.foto_path).catch(() => null)
      if (blob) await tx('fotos', 'readwrite', (s) => s.put(blob, p.foto_path))
      else falhas++
      feito++
    }))
    aoProgredir?.(feito, comFoto.length)
  }
  const pacote = { evento_id: evento.id, evento, inscricoes, pessoas: Object.values(pessoas), baixado_em: new Date().toISOString() }
  await salvarPacote(pacote)
  return { pacote, falhas }
}

// Aplica uma marcação na inscrição guardada no pacote
export function aplicarNoPacote(pacote, r) {
  const idx = pacote.inscricoes.findIndex((i) => i.pessoa_id === r.pessoa_id && i.evento_id === r.evento_id)
  if (idx === -1) return pacote
  const inscricoes = pacote.inscricoes.slice()
  inscricoes[idx] = { ...inscricoes[idx], ...r }
  return { ...pacote, inscricoes }
}

// Marcação sem internet: muda o pacote e entra na fila
export async function marcarOffline(pacote, { tipo, pessoa_id, evento_id, valor, por }) {
  const em = new Date().toISOString()
  const c = tipo === 'abada' ? 'abada' : 'conferido'
  const atual = pacote.inscricoes.find((i) => i.pessoa_id === pessoa_id && i.evento_id === evento_id)
  if (!atual) throw new Error('pessoa não inscrita neste evento')
  const mudanca = valor
    ? { [c]: true, [`${c}_em`]: atual[`${c}_em`] || em, [`${c}_por`]: atual[`${c}_por`] || por, pendente: true }
    : { [c]: false, [`${c}_em`]: null, [`${c}_por`]: null, pendente: true }
  const novo = aplicarNoPacote(pacote, { pessoa_id, evento_id, ...mudanca })
  await porNaFila({ tipo, pessoa_id, evento_id, valor, em })
  await salvarPacote(novo)
  return { pacote: novo, inscricao: novo.inscricoes.find((i) => i.pessoa_id === pessoa_id && i.evento_id === evento_id) }
}

// Recusas definitivas do banco (regra de permissão): não adianta reenviar
const RECUSA = /leitor não pode|sem acesso|sem permissão|não inscrita/i

// Envia a fila em ordem. Recusa definitiva descarta o item; qualquer outro erro para e tenta depois.
export async function sincronizar(enviar) {
  const fila = (await listarFila()).sort((a, b) => a.id - b.id)
  let enviados = 0
  const recusados = []
  for (const item of fila) {
    try {
      await enviar(item)
      await tirarDaFila(item.id)
      enviados++
    } catch (e) {
      if (!RECUSA.test(e.message)) break // rede, sessão expirada, banco desatualizado… fica na fila
      recusados.push(e.message)
      await tirarDaFila(item.id)
    }
  }
  return { enviados, recusados, restantes: fila.length - enviados - recusados.length }
}

// Logout: nada de dados pessoais fica no aparelho
export async function apagarTudo() {
  await Promise.all(['pacotes', 'fotos', 'fila'].map((s) => tx(s, 'readwrite', (st) => st.clear())))
  urls.forEach((u) => URL.revokeObjectURL(u))
  urls.clear()
}

// LGPD: pacotes de eventos que já passaram (mais de 1 dia) saem do aparelho sozinhos,
// menos os que ainda têm conferência na fila. Devolve os pacotes que ficaram.
export async function limparPacotesVencidos(hoje) {
  const [pacotes, fila] = await Promise.all([listarPacotes(), listarFila()])
  const comFila = new Set(fila.map((f) => f.evento_id))
  const limite = new Date(new Date(`${hoje}T12:00:00Z`).getTime() - 864e5).toISOString().slice(0, 10)
  const vencido = (p) => p.evento?.data && p.evento.data < limite && !comFila.has(p.evento_id)
  const ficam = pacotes.filter((p) => !vencido(p))
  if (ficam.length === pacotes.length) return pacotes
  for (const p of pacotes.filter(vencido)) await tx('pacotes', 'readwrite', (s) => s.delete(p.evento_id))
  const fotosUsadas = new Set(ficam.flatMap((p) => p.pessoas.map((x) => x.foto_path)).filter(Boolean))
  const todas = await tx('fotos', 'readonly', (s) => s.getAllKeys())
  for (const k of todas.filter((k) => !fotosUsadas.has(k))) {
    await tx('fotos', 'readwrite', (s) => s.delete(k))
    if (urls.has(k)) { URL.revokeObjectURL(urls.get(k)); urls.delete(k) }
  }
  return ficam
}
