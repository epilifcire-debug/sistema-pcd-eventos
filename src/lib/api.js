// Comunicação com o servidor do Sistema PCD (Shard Cloud). Sessão por cookie.
import { fotoOffline } from './offline'

export class ErroApi extends Error {
  constructor(msg, status) { super(msg); this.status = status }
}

async function req(caminho, { metodo = 'GET', corpo, cabecalhos, bruto } = {}) {
  const init = { method: metodo, credentials: 'same-origin', headers: { ...(cabecalhos || {}) } }
  if (corpo !== undefined) {
    if (corpo instanceof Blob || corpo instanceof ArrayBuffer) init.body = corpo
    else { init.body = JSON.stringify(corpo); init.headers['Content-Type'] = 'application/json' }
  }
  const r = await fetch('/api' + caminho, init)
  if (bruto && r.ok) return r
  let d = null
  try { d = await r.json() } catch { /* sem corpo */ }
  if (!r.ok) throw new ErroApi(d?.error || `Erro ${r.status}`, r.status)
  return d
}

export const api = {
  // sessão
  // administrador com duas etapas: a senha certa devolve { etapa: 'codigo' | 'cadastrar' } e ainda não há sessão
  login: (login, senha) => req('/login', { metodo: 'POST', corpo: { login, senha, etapas: true } }),
  etapaAberta: () => req('/etapa').then((r) => r.etapa),
  confirmarEtapa: (codigo) => req('/etapa/confirmar', { metodo: 'POST', corpo: { codigo } }),
  iniciarDuasEtapas: (corpo = {}) => req('/duas-etapas/iniciar', { metodo: 'POST', corpo }),
  ativarDuasEtapas: (codigo) => req('/duas-etapas/ativar', { metodo: 'POST', corpo: { codigo } }),
  duasEtapas: () => req('/duas-etapas'),
  sair: () => req('/sair', { metodo: 'POST' }),
  eu: () => req('/eu'),
  trocarSenha: (senha) => req('/senha', { metodo: 'POST', corpo: { senha } }),
  pedirCodigo: (login) => req('/codigo/pedir', { metodo: 'POST', corpo: { login } }),
  verificarCodigo: (login, codigo) => req('/codigo/verificar', { metodo: 'POST', corpo: { login, codigo } }),
  confirmarCodigo: (login, codigo, senha) => req('/codigo/confirmar', { metodo: 'POST', corpo: { login, codigo, senha } }),
  // dados
  dados: () => req('/dados'),
  mudancas: (desde) => req('/inscricoes?desde=' + encodeURIComponent(desde)),
  expiradas: () => req('/expiradas', { metodo: 'POST' }),
  salvarPessoa: (pessoa, eventos, novo) => req('/pessoas', { metodo: 'POST', corpo: { pessoa, eventos, novo } }),
  atualizarDocumentos: (id, documentos, drive_pasta_id) => req('/pessoas/' + encodeURIComponent(id), { metodo: 'PATCH', corpo: { documentos, drive_pasta_id } }),
  excluirPessoa: (id) => req('/pessoas/' + encodeURIComponent(id), { metodo: 'DELETE' }),
  marcar: (tipo, pessoa_id, evento_id, valor, em) => req('/marcar', { metodo: 'POST', corpo: { tipo, pessoa_id, evento_id, valor, em } }),
  salvarEvento: (dados) => req('/eventos', { metodo: 'POST', corpo: dados }),
  excluirEvento: (id) => req('/eventos/' + encodeURIComponent(id), { metodo: 'DELETE' }),
  historico: () => req('/historico'),
  importar: (dados) => req('/importar', { metodo: 'POST', corpo: dados }),
  resetar: () => req('/resetar', { metodo: 'POST' }),
  whatsappTodosContar: () => req('/whatsapp-todos'),
  whatsappTodosLigar: () => req('/whatsapp-todos', { metodo: 'POST' }),
  // usuários
  usuarios: () => req('/usuarios'),
  usuario: (corpo) => req('/usuarios', { metodo: 'POST', corpo }),
  // arquivos (fotos, documentos antigos, imagens de evento)
  enviarArquivo: (bucket, caminho, blob, tipo) =>
    req(`/arquivos/${bucket}/${caminho.split('/').map(encodeURIComponent).join('/')}`, {
      metodo: 'PUT', corpo: blob, cabecalhos: { 'Content-Type': tipo || blob.type || 'application/octet-stream' },
    }),
  removerArquivo: (bucket, caminho) => req(`/arquivos/${bucket}/${caminho.split('/').map(encodeURIComponent).join('/')}`, { metodo: 'DELETE' }).catch(() => {}),
  arquivosGrandes: () => req('/arquivos-grandes'),
  baixarArquivo: async (bucket, caminho) => (await req(`/arquivos/${bucket}/${caminho.split('/').map(encodeURIComponent).join('/')}`, { bruto: true })).blob(),
  // Google Drive
  driveStatus: () => req('/drive/status'),
  driveConectar: (email) => req('/drive/conectar', { metodo: 'POST', corpo: { email } }),
  driveDesconectar: () => req('/drive/desconectar', { metodo: 'POST' }),
  driveEnviar: ({ pessoa_id, nome, pasta_id }, arquivo) => {
    const p = new URLSearchParams({ pessoa_id, nome, arquivo: arquivo.name })
    if (pasta_id) p.set('pasta_id', pasta_id)
    return req('/drive/enviar?' + p, { metodo: 'POST', corpo: arquivo, cabecalhos: { 'Content-Type': arquivo.type || 'application/octet-stream' } })
  },
  driveBaixar: (id) => req('/drive/arquivo/' + encodeURIComponent(id), { bruto: true }),
  driveRemover: (id) => req('/drive/arquivo/' + encodeURIComponent(id), { metodo: 'DELETE' }),
  drivePasta: (id) => req('/drive/pasta/' + encodeURIComponent(id)),
}

export const urlArquivo = (bucket, caminho) => `/api/arquivos/${bucket}/${caminho.split('/').map(encodeURIComponent).join('/')}`

// Fotos de perfil: o navegador busca direto (cookie da sessão); sem internet, usa a cópia baixada
export function urlFoto(path) {
  if (!path) return Promise.resolve(null)
  if (!navigator.onLine) return fotoOffline(path)
  return Promise.resolve(urlArquivo('fotos', path))
}
export const urlFotoCache = (path) => (path && navigator.onLine ? urlArquivo('fotos', path) : null)
export const urlDocumento = async (path) => urlArquivo('documentos', path)

// Reduz a foto antes de enviar (economiza espaço e deixa o app rápido no celular)
export async function comprimirImagem(file, max = 1200, qualidade = 0.82) {
  if (!file.type.startsWith('image/')) return file
  const bmp = await createImageBitmap(file).catch(() => null)
  if (!bmp) return file
  const escala = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * escala)
  c.height = Math.round(bmp.height * escala)
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', qualidade))
  return blob || file
}
