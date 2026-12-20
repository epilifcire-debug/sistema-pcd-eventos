// Documentos no Google Drive (pelo servidor do Sistema PCD)
import { api, urlDocumento } from './api'
import { baixarArquivo } from './utils'

// tipos de documento aceitos (mesma lista do servidor)
export const TIPOS_SEGUROS = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif']

export async function driveStatus() {
  try { return (await api.driveStatus()) || { conectado: false } } catch { return { conectado: false } }
}

// Envia arquivos para Documentos PcD/<nome do cadastro> e devolve a pasta vinculada
export async function enviarParaDrive({ id, nome, drive_pasta_id }, arquivos) {
  let pasta_id = drive_pasta_id || null
  const enviados = []
  for (const a of arquivos) {
    const r = await api.driveEnviar({ pessoa_id: id, nome, pasta_id }, a)
    pasta_id = r.pasta_id
    enviados.push(r.arquivo)
  }
  return { pasta_id, arquivos: enviados }
}

export const removerDoDrive = (id) => api.driveRemover(id)
export const linkPastaDrive = (id) => `https://drive.google.com/drive/folders/${id}`

// Abre um documento (Drive ou guardado no sistema). A janela abre na hora do clique para o celular não bloquear.
export async function abrirDocumento(doc) {
  const janela = window.open('', '_blank')
  try {
    let url
    if (doc.drive_id) {
      const r = await api.driveBaixar(doc.drive_id)
      // Só PDF e foto abrem na tela. Outro tipo (HTML, SVG…) poderia rodar código com a sessão de quem abriu: vira download.
      const tipo = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
      const seguro = TIPOS_SEGUROS.includes(tipo)
      const blob = new Blob([await r.arrayBuffer()], { type: seguro ? tipo : 'application/octet-stream' })
      if (!seguro) {
        janela?.close()
        return baixarArquivo(blob, doc.nome || 'documento')
      }
      url = URL.createObjectURL(blob)
    } else {
      url = await urlDocumento(doc.path)
    }
    if (!url) throw new Error('Documento não encontrado')
    if (janela) janela.location.href = url
    else window.location.href = url
  } catch (e) {
    janela?.close()
    throw e
  }
}
