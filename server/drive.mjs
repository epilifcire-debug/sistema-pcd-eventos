// Documentos dos cadastros PCD no Google Drive (antes era a Edge Function google-drive do Supabase).
//   Drive/Documentos PcD/<Nome do cadastro>/<arquivos>
import crypto from 'node:crypto'

const RAIZ = 'Documentos PcD'
const PASTA = 'application/vnd.google-apps.folder'
const API = 'https://www.googleapis.com/drive/v3'
// Só PDF e fotos. HTML, SVG e outros tipos poderiam rodar código quando abertos no sistema.
export const TIPOS_SEGUROS = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif']
export const tipoSeguro = (t) => TIPOS_SEGUROS.includes((t || '').split(';')[0].trim().toLowerCase())

const env = () => ({
  CLIENT_ID: process.env.GOOGLE_CLIENT_ID || '',
  CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || '',
  APP_URL: (process.env.APP_URL || '').replace(/\/$/, ''),
})
export const redirectUri = () => `${env().APP_URL}/api/drive/retorno`

export async function tokenDeAcesso(refresh) {
  const { CLIENT_ID, CLIENT_SECRET } = env()
  if (!CLIENT_ID || !CLIENT_SECRET) throw new Error('Faltam GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET nas variáveis do app na Shard.')
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, refresh_token: refresh, grant_type: 'refresh_token' }),
  })
  const d = await r.json()
  if (!r.ok) {
    if (d.error === 'invalid_grant') throw new Error('A conexão com o Google expirou. Reconecte em Configurações.')
    throw new Error('Google: ' + (d.error_description || d.error))
  }
  return d.access_token
}

async function g(token, url, init = {}) {
  const r = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers || {}) } })
  if (!r.ok) {
    const t = await r.text()
    const e = new Error(`Drive ${r.status}: ${t.slice(0, 300)}`)
    e.status = r.status
    throw e
  }
  return r
}

const aspas = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")

async function buscar(token, q) {
  const u = `${API}/files?q=${encodeURIComponent(q)}&fields=files(id,name,appProperties)&pageSize=50`
  const d = await (await g(token, u)).json()
  return d.files || []
}

async function existe(token, id) {
  try {
    const d = await (await g(token, `${API}/files/${encodeURIComponent(id)}?fields=id,name,trashed`)).json()
    return d.trashed ? null : d
  } catch (e) {
    if (e.status === 404) return null
    throw e
  }
}

async function criarPasta(token, nome, pai, props) {
  const meta = { name: nome, mimeType: PASTA }
  if (pai) meta.parents = [pai]
  if (props) meta.appProperties = props
  return (await (await g(token, `${API}/files?fields=id,name`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(meta),
  })).json()).id
}

export async function garantirRaiz(q, token, cfg) {
  if (cfg.root_folder_id && (await existe(token, cfg.root_folder_id))) return cfg.root_folder_id
  const achadas = await buscar(token, `name = '${aspas(RAIZ)}' and mimeType = '${PASTA}' and trashed = false`)
  const id = achadas[0]?.id || (await criarPasta(token, RAIZ, null))
  await q('update google_config set root_folder_id = $1 where id = 1', [id])
  return id
}

// Pasta do cadastro: 1) a já vinculada  2) a marcada com o id da pessoa  3) a com o mesmo nome  4) cria
export async function garantirPastaPessoa(token, raiz, p) {
  const nome = (p.nome || '').trim() || 'Sem nome'
  if (p.pasta_id) {
    const f = await existe(token, p.pasta_id)
    if (f) {
      if (f.name !== nome) {
        await g(token, `${API}/files/${f.id}`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nome }),
        })
      }
      return f.id
    }
  }
  const porId = await buscar(token,
    `appProperties has { key='pessoa_id' and value='${aspas(p.pessoa_id)}' } and mimeType = '${PASTA}' and trashed = false`)
  if (porId[0]) return porId[0].id
  const porNome = await buscar(token,
    `name = '${aspas(nome)}' and '${raiz}' in parents and mimeType = '${PASTA}' and trashed = false`)
  const livre = porNome.find((f) => !f.appProperties?.pessoa_id || f.appProperties.pessoa_id === p.pessoa_id)
  if (livre) {
    await g(token, `${API}/files/${livre.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appProperties: { pessoa_id: p.pessoa_id } }),
    })
    return livre.id
  }
  return await criarPasta(token, nome, raiz, { pessoa_id: p.pessoa_id })
}

export async function enviarArquivo(token, pasta, { nome, tipo, dados }) {
  const meta = JSON.stringify({ name: nome, parents: [pasta] })
  const b = 'pcd' + crypto.randomUUID().replace(/-/g, '')
  const corpo = Buffer.concat([
    Buffer.from(`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n`),
    Buffer.from(`--${b}\r\nContent-Type: ${tipo || 'application/octet-stream'}\r\n\r\n`),
    dados,
    Buffer.from(`\r\n--${b}--`),
  ])
  const d = await (await g(token,
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size', {
      method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${b}` }, body: corpo,
    })).json()
  return { drive_id: d.id, nome: d.name, mime: d.mimeType, tamanho: Number(d.size || 0) }
}

export async function baixar(token, id) {
  const meta = await (await g(token, `${API}/files/${encodeURIComponent(id)}?fields=name,mimeType`)).json()
  const arq = await g(token, `${API}/files/${encodeURIComponent(id)}?alt=media`)
  return { meta, dados: Buffer.from(await arq.arrayBuffer()) }
}

export async function lixeira(token, id) {
  await g(token, `${API}/files/${encodeURIComponent(id)}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }),
  })
}

export async function listar(token, pastaId) {
  const q = `'${aspas(pastaId)}' in parents and trashed = false`
  const u = `${API}/files?q=${encodeURIComponent(q)}&fields=files(id,name,mimeType,size,createdTime)&orderBy=createdTime&pageSize=100`
  const d = await (await g(token, u)).json()
  return (d.files || []).map((f) => ({ drive_id: f.id, nome: f.name, mime: f.mimeType, tamanho: Number(f.size || 0), criado_em: f.createdTime }))
}

export function urlAutorizacao(state, email) {
  const { CLIENT_ID, CLIENT_SECRET, APP_URL } = env()
  if (!CLIENT_ID || !CLIENT_SECRET || !APP_URL) throw new Error('Faltam GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET e APP_URL nas variáveis do app na Shard.')
  const p = new URLSearchParams({
    client_id: CLIENT_ID, redirect_uri: redirectUri(), response_type: 'code', access_type: 'offline', prompt: 'consent',
    scope: 'https://www.googleapis.com/auth/drive.file openid email', state, login_hint: email || '',
  })
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`
}

export async function trocarCodigo(code) {
  const { CLIENT_ID, CLIENT_SECRET } = env()
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: CLIENT_ID, client_secret: CLIENT_SECRET, redirect_uri: redirectUri(), grant_type: 'authorization_code' }),
  })
  const tk = await r.json()
  if (!r.ok || !tk.refresh_token) throw new Error('google recusou o código')
  const eu = await (await fetch('https://www.googleapis.com/oauth2/v2/userinfo', { headers: { Authorization: `Bearer ${tk.access_token}` } })).json()
  return { tk, email: eu.email }
}

export async function revogar(refresh) {
  await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(refresh)}`, { method: 'POST' }).catch(() => {})
}
