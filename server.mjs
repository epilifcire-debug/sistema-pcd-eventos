// =====================================================================
// Sistema PCD Eventos — servidor na Shard Cloud
// Entrega o app (pasta dist) e a API (/api) com o banco Postgres da Shard.
// by: efcsys
// =====================================================================
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import express from 'express'
import cookieParser from 'cookie-parser'
import jwt from 'jsonwebtoken'
import bcrypt from 'bcryptjs'
import { q, q1, qArquivo, encerrarBanco, transacao, prepararBanco, pool } from './server/db.mjs'
import * as drive from './server/drive.mjs'
import { criarDuasEtapas, lerModo, ErroDuasEtapas, ENTRE_DE_NOVO, ERRADO } from './server/duasEtapas.mjs'

const RAIZ = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(RAIZ, 'dist')
const PORT = Number(process.env.PORT || 80)
const VERSAO = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8')).version
try {
  const vDist = fs.readFileSync(path.join(DIST, 'versao.txt'), 'utf8').trim()
  if (vDist !== VERSAO) console.warn(`ATENÇÃO: dist/ é da v${vDist}, o package.json é v${VERSAO}. Rode npm run build e commite o dist/.`)
} catch { console.warn('ATENÇÃO: falta dist/versao.txt. Rode npm run build e commite o dist/.') }
const SEGREDO = process.env.JWT_SECRET || ''
if (SEGREDO.length < 32) {
  console.error('JWT_SECRET precisa ter pelo menos 32 caracteres (variáveis do app na Shard).')
  process.exit(1)
}
const COOKIE = 'pcd_sessao'
const COOKIE_ETAPA = 'pcd_etapa'
// Duas etapas (Google Authenticator) para os administradores: docs/projetos/duas-etapas.md
const de = criarDuasEtapas({ prefixo: '', segredoApp: SEGREDO, emissor: 'Sistema PCD', modo: lerModo(process.env.DUAS_ETAPAS) })
const ehAdmin = (p) => p?.role === 'admin'
const DOMINIO_LOGIN = 'pcd.efcsys.com'
const PRODUCAO = process.env.NODE_ENV === 'production'
// Senha provisória: aleatória a cada criação/redefinição, vale 48 h e é trocada no primeiro acesso
const VALIDADE_PROVISORIA = 48 * 3600e3
// Pedido do Eric: senha provisória só com 6 números aleatórios, igual ao código do WhatsApp
const senhaProvisoria = () => String(crypto.randomInt(0, 1e6)).padStart(6, '0')

// ---------------------------------------------------------------- utilidades
const normalizar = (s) => (s || '').toString().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
const loginParaEmail = (login) => {
  const l = (login || '').trim().toLowerCase()
  return l.includes('@') ? l : `${normalizar(l).replace(/[^a-z0-9._-]/g, '')}@${DOMINIO_LOGIN}`
}
const semSenha = ({ senha_hash, sessao_ver, senha_expira_em, ...p }) => p
// entra com o usuário (vira usuario@pcd.efcsys.com) ou com o e-mail opcional da conta
const perfilPorLogin = (login, campos = '*') =>
  q1(`select ${campos} from profiles where lower(email) = $1 or lower(email_contato) = $1 order by (lower(email) = $1) desc limit 1`, [loginParaEmail(login)])
async function emailContatoOk(v, id = null) {
  const e = String(v || '').trim().toLowerCase()
  if (!e) return null
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || e.endsWith(`@${DOMINIO_LOGIN}`)) erro('E-mail inválido')
  const ja = await q1('select id from profiles where (lower(email) = $1 or lower(email_contato) = $1) and id is distinct from $2', [e, id])
  if (ja) erro('Esse e-mail já está em outra conta')
  return e
}

class ErroApp extends Error {
  constructor(msg, status = 400) { super(msg); this.status = status }
}
const erro = (msg, status) => { throw new ErroApp(msg, status) }

// ---------------------------------------------------------------- app
const app = express()
app.disable('x-powered-by')
app.set('trust proxy', 1) // só o proxy da Shard; um X-Forwarded-For enviado pelo visitante não conta
app.use(cookieParser())
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('X-Frame-Options', 'DENY')
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=15552000')
  next()
})

// CSP (v2.8.0) só nas respostas HTML e, por enquanto, em modo relatório: o navegador avisa no console o que
// bloquearia, sem bloquear. Depois de conferir no uso real, trocar para Content-Security-Policy numa versão seguinte.
const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
  "font-src 'self'", "connect-src 'self'", "worker-src 'self'", "manifest-src 'self'", "frame-ancestors 'none'",
  "base-uri 'self'", "form-action 'self' https://accounts.google.com", "object-src 'none'",
].join('; ')
const comCsp = (res) => res.setHeader('Content-Security-Policy-Report-Only', CSP)

const api = express.Router()
api.use(express.json({ limit: '30mb' }))
// as rotas async passam o erro adiante
const r = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

// saúde: 503 quando o banco não responde em 2 s (a Shard e o aviso de queda enxergam a diferença), sem detalhe do erro
const saude = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  try {
    await Promise.race([q('select 1'), new Promise((_, nao) => setTimeout(() => nao(new Error('tempo')), 2000))])
    res.json({ ok: true, versao: VERSAO })
  } catch { res.status(503).json({ ok: false }) }
}
api.get('/saude', saude)
app.get('/health', saude)

// ---------------------------------------------------------------- sessão
// duas: a sessão nasceu depois do código do autenticador (vai no token)
function emitirSessao(res, perfil, duas = false) {
  const token = jwt.sign({ sub: perfil.id, v: perfil.sessao_ver, ...(duas ? { d: 1 } : {}) }, SEGREDO, { expiresIn: '30d' })
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: PRODUCAO, maxAge: 30 * 24 * 3600 * 1000, path: '/' })
}

async function quem(req) {
  const t = req.cookies?.[COOKIE]
  if (!t) return null
  let d
  try { d = jwt.verify(t, SEGREDO) } catch { return null }
  const p = await q1(`select p.*, exists (select 1 from duas_etapas x where x.user_id = p.id::text and x.ativo_em is not null) as duas_etapas_ativo
                      from profiles p where p.id = $1`, [d.sub])
  if (!p || !p.ativo || p.sessao_ver !== d.v) return null
  // administrador cobrado sem a segunda etapa não tem sessão (toda rota passa por aqui)
  if (de.cobrado(ehAdmin(p), p.duas_etapas_ativo) && d.d !== 1) return null
  p.sessao_duas = d.d === 1
  return p
}

// transação com a conexão do pg (o núcleo das duas etapas usa c.query)
async function txc(fn) {
  const c = await pool.connect()
  try { await c.query('begin'); const r = await fn(c); await c.query('commit'); return r }
  catch (e) { await c.query('rollback').catch(() => {}); throw e }
  finally { c.release() }
}
const cookieEtapa = (res, token) => res.cookie(COOKIE_ETAPA, token, { httpOnly: true, sameSite: 'lax', secure: PRODUCAO, maxAge: 600e3, path: '/api' })
const limparEtapa = (res) => res.clearCookie(COOKIE_ETAPA, { path: '/api' })
/** Senha certa (login ou senha nova pelo código): abre a etapa do autenticador ou já entra. */
async function depoisDaSenha(req, res, p, aceitaEtapas) {
  const cadastrado = await de.cadastrado(pool, p.id)
  if (!de.cobrado(ehAdmin(p), cadastrado)) { emitirSessao(res, p); return res.json(semSenha(p)) }
  if (!aceitaEtapas) erro('Feche e abra o app de novo para atualizar antes de entrar.', 403) // PWA antigo sem a tela do código
  const etapa = cadastrado ? 'codigo' : 'cadastrar'
  cookieEtapa(res, await txc((c) => de.novaEtapa(c, p.id, etapa)))
  res.json({ etapa })
}

// precisa estar logado (e já ter trocado a senha provisória, salvo `livre`)
const logado = (opts = {}) => r(async (req, res, next) => {
  const p = await quem(req)
  if (!p) erro('Sua sessão terminou. Entre de novo.', 401)
  if (p.trocar_senha && !opts.livre) erro('Troque a senha provisória antes de continuar.', 403)
  if (opts.papeis && !opts.papeis.includes(p.role)) erro('sem permissão', 403)
  req.eu = p
  next()
})
const staff = logado({ papeis: ['admin', 'user'] })
const admin = logado({ papeis: ['admin'] })

// tentativas de login: 8 erros em 15 min por IP+login, ou 20 no mesmo login vindos de qualquer IP, bloqueiam por 15 min
const tentativas = new Map()
function contarErro(chave) {
  const agora = Date.now()
  const t = tentativas.get(chave)
  if (!t || agora - t.inicio > 15 * 60e3) tentativas.set(chave, { inicio: agora, n: 1 })
  else t.n++
}
const bloqueado = (chave, limite = 8) => {
  const t = tentativas.get(chave)
  return t && Date.now() - t.inicio < 15 * 60e3 && t.n >= limite
}
const pedidosCodigo = new Map()
function contarCodigo(chave) {
  const agora = Date.now()
  const t = pedidosCodigo.get(chave)
  if (!t || agora - t.inicio > 3600e3) pedidosCodigo.set(chave, { inicio: agora, n: 1 })
  else t.n++
}
const bloqueadoCodigo = (chave, limite) => {
  const t = pedidosCodigo.get(chave)
  return t && Date.now() - t.inicio < 3600e3 && t.n >= limite
}
setInterval(() => { const agora = Date.now(); for (const [k, t] of pedidosCodigo) if (agora - t.inicio > 3600e3) pedidosCodigo.delete(k) }, 3600e3).unref()
// limpa contagens velhas para o mapa não crescer sem fim
setInterval(() => { const agora = Date.now(); for (const [k, t] of tentativas) if (agora - t.inicio > 15 * 60e3) tentativas.delete(k) }, 15 * 60e3).unref()

api.post('/login', r(async (req, res) => {
  const { login, senha } = req.body || {}
  if (!login || !senha) erro('Informe usuário e senha')
  const email = loginParaEmail(login)
  const chave = `${req.ip}|${email}`
  if (bloqueado(chave) || bloqueado(email, 20)) erro('Muitas tentativas. Espere 15 minutos e tente de novo.', 429)
  const p = await perfilPorLogin(login)
  const ok = p?.senha_hash && (await bcrypt.compare(String(senha), p.senha_hash))
  if (!ok) { contarErro(chave); contarErro(email); erro('Usuário ou senha incorretos', 401) }
  if (!p.ativo) erro('Sua conta está desativada. Fale com um administrador.', 403)
  if (p.trocar_senha && (!p.senha_expira_em || new Date(p.senha_expira_em) < new Date())) {
    erro('Sua senha provisória venceu. Use "Criar ou recuperar senha" ou peça uma nova ao administrador.', 403)
  }
  tentativas.delete(chave)
  await depoisDaSenha(req, res, p, req.body?.etapas === true)
}))

api.post('/sair', (req, res) => {
  res.clearCookie(COOKIE, { path: '/' })
  limparEtapa(res)
  res.json({ ok: true })
})

api.get('/eu', logado({ livre: true }), (req, res) => res.json(semSenha(req.eu)))

api.post('/senha', logado({ livre: true }), r(async (req, res) => {
  const nova = String(req.body?.senha || '')
  if (nova.length < 6) erro('A senha precisa ter pelo menos 6 caracteres')
  const hash = await bcrypt.hash(nova, 10)
  const p = await q1('update profiles set senha_hash = $2, trocar_senha = false, senha_expira_em = null, sessao_ver = sessao_ver + 1 where id = $1 returning *', [req.eu.id, hash])
  await de.limparEtapas(pool, req.eu.id) // etapas abertas com a senha antiga deixam de valer
  emitirSessao(res, p, req.eu.sessao_duas) // sessões em outros aparelhos caem; esta continua
  res.json(semSenha(p))
}))

// ---------------------------------------------------------------- duas etapas (Google Authenticator) dos administradores
const lerEtapaCookie = (c, req, tipo) => de.lerEtapa(c, req.cookies?.[COOKIE_ETAPA], tipo)
// a página recarregou no meio (ex.: voltou do autenticador): qual etapa este aparelho tem aberta
api.get('/etapa', r(async (req, res) => {
  const etapa = await txc(async (c) => ((await lerEtapaCookie(c, req, 'codigo')) ? 'codigo' : (await lerEtapaCookie(c, req, 'cadastrar')) ? 'cadastrar' : null))
  res.json({ etapa })
}))
api.post('/etapa/confirmar', r(async (req, res) => {
  const id = await txc(async (c) => {
    const e = await lerEtapaCookie(c, req, 'codigo')
    if (!e) erro(ENTRE_DE_NOVO)
    if (!(await de.segundaEtapa(c, e.user_id, req.body?.codigo))) { await de.errouEtapa(c, e); return null }
    await de.fecharEtapa(c, e)
    return e.user_id
  })
  if (!id) erro(ERRADO)
  const p = await q1('select * from profiles where id = $1 and ativo', [id])
  if (!p) erro(ENTRE_DE_NOVO)
  limparEtapa(res)
  emitirSessao(res, p, true)
  res.json(semSenha(p))
}))
// quem cadastra: a etapa "cadastrar" aberta depois da senha, ou o administrador logado (Configurações, com a senha)
async function quemCadastra(c, req) {
  const e = await lerEtapaCookie(c, req, 'cadastrar')
  if (e) return { id: e.user_id, de: e.token_hash, etapa: e }
  const p = await quem(req)
  if (!p) erro('Sua sessão terminou. Entre de novo.', 401)
  if (!ehAdmin(p)) erro('sem permissão', 403)
  return { id: p.id, de: null, perfil: p }
}
api.post('/duas-etapas/iniciar', r(async (req, res) => {
  const b = req.body || {}
  const qr = await txc(async (c) => {
    const x = await quemCadastra(c, req)
    if (!x.de) {
      const chave = `${req.ip}|${x.perfil.email}`
      if (bloqueado(chave) || bloqueado(x.perfil.email, 20)) erro('Muitas tentativas. Espere 15 minutos e tente de novo.', 429)
      if (!(await bcrypt.compare(String(b.senha || ''), x.perfil.senha_hash || ''))) { contarErro(chave); contarErro(x.perfil.email); return 'senha' }
    }
    const p = x.perfil ?? await q1('select email from profiles where id = $1', [x.id])
    return de.iniciar(c, x.id, p.email.replace(`@${DOMINIO_LOGIN}`, ''), { de: x.de, codigoAtual: b.codigo })
  })
  if (qr === 'senha') erro('Senha incorreta')
  if (!qr) erro(ERRADO)
  res.json(qr)
}))
api.post('/duas-etapas/ativar', r(async (req, res) => {
  const r2 = await txc(async (c) => {
    const x = await quemCadastra(c, req)
    const reserva = await de.ativar(c, x.id, x.de, req.body?.codigo)
    if (!reserva) { if (x.etapa) await de.errouEtapa(c, x.etapa); return null }
    // as outras sessões da pessoa caem; quem ativou entra com uma nova
    const { rows } = await c.query('update profiles set sessao_ver = sessao_ver + 1 where id = $1 returning *', [x.id])
    return { reserva, p: rows[0] }
  })
  if (!r2) erro(ERRADO)
  limparEtapa(res)
  emitirSessao(res, r2.p, true)
  res.json({ reserva: r2.reserva, perfil: semSenha(r2.p) })
}))
api.get('/duas-etapas', admin, r(async (req, res) => {
  // o admin vê quem já cadastrou, para saber quando dá para ligar a exigência
  res.json({ ...(await de.resumo(pool, req.eu.id)), cadastrados: await de.cadastrados(pool) })
}))

// ---------------------------------------------------------------- código pelo WhatsApp (criar ou recuperar a senha)
// O código (6 dígitos) vai pelo bot da Agenda, no WhatsApp cadastrado na conta. Vale 10 min, uma vez, 5 tentativas.
// Nenhuma senha passa pelo WhatsApp; no banco fica só o HMAC do código.
const VALIDADE_CODIGO = 10 * 60e3
const BOT_URL = (process.env.BOT_URL || '').replace(/\/+$/, '')
const BOT_TOKEN = process.env.BOT_INTEGRACAO_TOKEN || ''
function whatsappOk(v) {
  if (v === null || v === undefined || String(v).trim() === '') return null
  const d = String(v).replace(/\D/g, '')
  if (d.length < 10 || d.length > 13) erro('WhatsApp inválido: use DDD + número')
  return d
}
const hashCodigo = (id, codigo) => crypto.createHmac('sha256', SEGREDO).update(`${id}:${codigo}`).digest('hex')
const iguais = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b))
const AVISO_CODIGO = 'Se o usuário tiver WhatsApp cadastrado, o código chega em instantes pelo WhatsApp da Point do Ingresso.'

async function mandarCodigo(telefone, codigo) {
  if (!BOT_URL || BOT_TOKEN.length < 32) throw new Error('BOT_URL ou BOT_INTEGRACAO_TOKEN não configurados')
  const r = await fetch(`${BOT_URL}/integracao/codigo-senha`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${BOT_TOKEN}` },
    body: JSON.stringify({ telefone, codigo }),
    signal: AbortSignal.timeout(10_000),
  })
  if (!r.ok) throw new Error(`bot respondeu ${r.status}`)
}

// Gera o código (só o último vale), grava o HMAC e manda pelo bot. Lança erro se o bot não aceitar.
async function enviarCodigoSenha(id, whatsapp) {
  const codigo = String(crypto.randomInt(0, 1e6)).padStart(6, '0')
  await transacao(async (t) => {
    await t('update codigos_senha set usado = true where profile_id = $1 and not usado', [id])
    await t('insert into codigos_senha (profile_id, codigo_hash, expira_em) values ($1, $2, $3)',
      [id, hashCodigo(id, codigo), new Date(Date.now() + VALIDADE_CODIGO)])
  })
  await mandarCodigo(whatsapp, codigo)
}
// motivo legível para o admin quando o WhatsApp não sai (nada de token na mensagem)
const motivoFalhaZap = (e) => (/configurad/.test(e.message) ? 'o envio pelo WhatsApp não está configurado no servidor'
  : /503/.test(e.message) ? 'o WhatsApp da loja está desconectado no bot'
  : /401/.test(e.message) ? 'o token entre o Sistema PCD e o bot não confere'
  : /429/.test(e.message) ? 'limite de códigos por hora do bot atingido'
  : 'o bot não respondeu')

// Conta nova ou senha redefinida: com WhatsApp, o código vai sozinho e a senha provisória fica secreta
// (ninguém vê). Sem WhatsApp, ou se o envio falhar, a senha provisória aparece uma vez para quem fez.
async function codigoOuProvisoria(id, whatsapp, senha) {
  if (!whatsapp) return { senha_provisoria: senha }
  try {
    await enviarCodigoSenha(id, whatsapp)
    return { codigo_enviado: true, whatsapp }
  } catch (e) {
    console.error('Código pelo WhatsApp (admin):', e.message)
    return { senha_provisoria: senha, falha_whatsapp: motivoFalhaZap(e) }
  }
}

api.post('/codigo/pedir', r(async (req, res) => {
  const email = loginParaEmail(req.body?.login)
  if (!req.body?.login || email.startsWith('@')) erro('Informe o usuário')
  // até 3 códigos por hora para o mesmo login e 10 por aparelho
  const kLogin = `codigo|${email}`
  const kIp = `codigo-ip|${req.ip}`
  if (bloqueadoCodigo(kLogin, 3) || bloqueadoCodigo(kIp, 10)) erro('Muitos pedidos de código. Espere uma hora e tente de novo.', 429)
  contarCodigo(kLogin); contarCodigo(kIp)
  const p = await perfilPorLogin(req.body.login, 'id, ativo, whatsapp')
  if (p?.ativo && p.whatsapp) {
    try { await enviarCodigoSenha(p.id, p.whatsapp) } catch (e) { console.error('Código pelo WhatsApp:', e.message) }
  }
  res.json({ ok: true, aviso: AVISO_CODIGO }) // mesma resposta exista ou não a conta
}))

// confere o código sem gastar: erro conta tentativa (5 erros e o código morre)
async function conferirCodigo(login, codigo) {
  if (!/^\d{6}$/.test(String(codigo || ''))) erro('O código tem 6 números')
  const p = await perfilPorLogin(login, 'id, ativo')
  const c = p && await q1('select * from codigos_senha where profile_id = $1 and not usado order by created_at desc limit 1', [p.id])
  if (!p?.ativo || !c || new Date(c.expira_em) < new Date() || c.tentativas >= 5) erro('Código vencido ou inválido. Peça um novo.', 400)
  if (!iguais(c.codigo_hash, hashCodigo(p.id, String(codigo)))) {
    await q('update codigos_senha set tentativas = tentativas + 1, usado = (tentativas + 1 >= 5) where id = $1', [c.id])
    erro(c.tentativas + 1 >= 5 ? 'Código errado 5 vezes. Peça um novo.' : 'Código errado. Confira e tente de novo.', 400)
  }
  return { p, c }
}

api.post('/codigo/verificar', r(async (req, res) => {
  await conferirCodigo(req.body?.login, req.body?.codigo)
  res.json({ ok: true })
}))

api.post('/codigo/confirmar', r(async (req, res) => {
  const { login, codigo, senha } = req.body || {}
  const nova = String(senha || '')
  if (nova.length < 6) erro('A senha precisa ter pelo menos 6 caracteres')
  const { p, c } = await conferirCodigo(login, codigo)
  const hash = await bcrypt.hash(nova, 10)
  const perfil = await transacao(async (t) => {
    await t('update codigos_senha set usado = true where id = $1', [c.id])
    const [x] = await t(`update profiles set senha_hash = $2, trocar_senha = false, senha_expira_em = null, sessao_ver = sessao_ver + 1
                         where id = $1 returning *`, [p.id, hash])
    await t('delete from etapas_pendentes where user_id = $1', [String(p.id)]) // etapas abertas com a senha antiga deixam de valer
    return x
  })
  await depoisDaSenha(req, res, perfil, true) // já entra no sistema (administrador ainda passa pelo código do autenticador)
}))

// ---------------------------------------------------------------- dados
// leitor (portaria) recebe só o necessário: nome, CPF mascarado (***.456.789-**), os 6 dígitos do meio para a busca,
// foto e acompanhante dos inscritos em eventos ativos (LGPD, v2.8.0)
const SQL_PESSOAS_LEITOR = `
  select distinct p.id, p.nome,
         case when length(p.cpf_digitos) = 11 then '***.' || substr(p.cpf_digitos, 4, 3) || '.' || substr(p.cpf_digitos, 7, 3) || '-**'
              when p.cpf_digitos <> '' then '***' else '' end as cpf,
         case when length(p.cpf_digitos) = 11 then substr(p.cpf_digitos, 4, 6) else '' end as cpf_meio,
         p.foto_path, p.acompanhante
    from pessoas p join inscricoes i on i.pessoa_id = p.id join eventos e on e.id = i.evento_id
   where e.ativo and (e.data is null or e.data >= (now() at time zone 'America/Sao_Paulo')::date - 1)
   order by p.nome`

function podeConferir(eu, tipo) {
  if (eu.role !== 'leitor') return true
  return tipo === 'abada' ? eu.acesso_abada : tipo === 'conferido' ? eu.acesso_conferidos : eu.acesso_conferidos || eu.acesso_abada
}

api.get('/dados', logado(), r(async (req, res) => {
  const leitor = req.eu.role === 'leitor'
  if (leitor && !podeConferir(req.eu)) erro('sem acesso à conferência', 403)
  const [eventos, pessoas, inscricoes, agora] = await Promise.all([
    q('select * from eventos order by created_at desc'),
    leitor ? q(SQL_PESSOAS_LEITOR) : q('select * from pessoas order by nome'),
    q('select * from inscricoes order by id'),
    q1('select now() as agora'),
  ])
  res.json({ eventos, pessoas, inscricoes, agora: agora.agora })
}))

// o que mudou nas inscrições desde a última busca (substitui o tempo real do Supabase)
api.get('/inscricoes', logado(), r(async (req, res) => {
  const desde = req.query.desde ? new Date(String(req.query.desde)) : null
  if (!desde || isNaN(desde)) erro('informe desde')
  const [linhas, agora] = await Promise.all([
    q('select * from inscricoes where updated_at > $1 order by id', [desde]),
    q1('select now() as agora'),
  ])
  res.json({ inscricoes: linhas, agora: agora.agora })
}))

api.post('/expiradas', logado(), r(async (req, res) => {
  const x = await q1('select cancelar_inscricoes_expiradas() as n')
  res.json({ cancelados: x.n })
}))

api.post('/pessoas', staff, r(async (req, res) => {
  const { pessoa, eventos, novo } = req.body || {}
  if (!pessoa?.id || !pessoa?.nome) erro('cadastro sem id ou nome')
  try {
    const x = await q1('select salvar_pessoa($1::jsonb, $2::text[], $3, $4) as r', [JSON.stringify(pessoa), eventos || [], !!novo, req.eu.id])
    res.json(x.r)
  } catch (e) {
    if (e.code === '23505' && /cpf/i.test(e.message + (e.constraint || ''))) erro('Este CPF já está cadastrado em outra pessoa. Edite o cadastro existente.', 409)
    if (e.code === '23505') erro('Já existe um cadastro com este código. Recarregue a página.', 409)
    throw e
  }
}))

api.patch('/pessoas/:id', staff, r(async (req, res) => {
  // usado na migração de documentos para o Drive (Configurações)
  const { documentos, drive_pasta_id } = req.body || {}
  const p = await q1('update pessoas set documentos = coalesce($2::jsonb, documentos), drive_pasta_id = coalesce($3, drive_pasta_id) where id = $1 returning *',
    [req.params.id, documentos ? JSON.stringify(documentos) : null, drive_pasta_id || null])
  if (!p) erro('cadastro não encontrado', 404)
  res.json(p)
}))

api.delete('/pessoas/:id', staff, r(async (req, res) => {
  const p = await transacao(async (t) => {
    const [p] = await t('delete from pessoas where id = $1 returning foto_path, documentos, drive_pasta_id', [req.params.id])
    if (!p) erro('cadastro não encontrado', 404)
    const docs = (p.documentos || []).map((d) => d.path).filter(Boolean)
    if (p.foto_path) await t('delete from arquivos where bucket = $1 and path = $2', ['fotos', p.foto_path])
    if (docs.length) await t('delete from arquivos where bucket = $1 and path = any($2)', ['documentos', docs])
    return p
  })
  // documentos no Google Drive: a pasta da pessoa (ou cada arquivo) vai para a lixeira do Drive
  const doDrive = (p.documentos || []).map((d) => d.drive_id).filter(Boolean)
  let drivePendente = false
  if (p.drive_pasta_id || doDrive.length) {
    try {
      const cfg = await configDrive()
      const token = await drive.tokenDeAcesso(cfg.refresh_token)
      if (p.drive_pasta_id) await drive.lixeira(token, p.drive_pasta_id)
      else for (const id of doDrive) await drive.lixeira(token, id)
    } catch (e) {
      drivePendente = true
      console.error('Drive (excluir cadastro):', e.message)
    }
  }
  res.json({ ok: true, drive_pendente: drivePendente })
}))

api.post('/marcar', logado(), r(async (req, res) => {
  const { tipo, pessoa_id, evento_id, valor, em } = req.body || {}
  const eu = req.eu
  const abada = tipo === 'abada'
  if (eu.role === 'leitor') {
    if (!podeConferir(eu, abada ? 'abada' : 'conferido')) erro(abada ? 'sem acesso à retirada de abadá' : 'sem acesso à conferência', 403)
    if (!valor) erro(abada ? 'leitor não pode desfazer retirada' : 'leitor não pode desfazer conferência', 403)
  }
  const c = abada ? 'abada' : 'conferido'
  const nome = (eu.nome || '').trim() || null
  const linha = valor
    ? await q1(`update inscricoes set ${c} = true, ${c}_em = coalesce(${c}_em, horario_valido($3)), ${c}_por = coalesce(${c}_por, $4)
                 where pessoa_id = $1 and evento_id = $2 returning *`, [pessoa_id, evento_id, em || null, nome])
    : await q1(`update inscricoes set ${c} = false, ${c}_em = null, ${c}_por = null where pessoa_id = $1 and evento_id = $2 returning *`, [pessoa_id, evento_id])
  if (!linha) erro('pessoa não inscrita neste evento', 404)
  res.json(linha)
}))

const CAMPOS_EVENTO = ['nome', 'data', 'hora', 'local', 'descricao', 'ativo', 'imagem_url']
api.post('/eventos', staff, r(async (req, res) => {
  const d = req.body || {}
  if (!d.nome?.trim()) erro('Informe o nome do evento')
  if (d.hora && !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.hora)) erro('Horário inválido (use HH:MM)')
  const campos = CAMPOS_EVENTO.filter((k) => k in d)
  const vals = campos.map((k) => (d[k] === '' ? null : d[k]))
  let ev
  if (d.id) {
    ev = await q1(`update eventos set ${campos.map((k, i) => `${k} = $${i + 2}`).join(', ')} where id = $1 returning *`, [d.id, ...vals])
    if (!ev) erro('evento não encontrado', 404)
  } else {
    ev = await q1(`insert into eventos (${campos.join(', ')}) values (${campos.map((_, i) => `$${i + 1}`).join(', ')}) returning *`, vals)
  }
  res.json(ev)
}))

api.delete('/eventos/:id', staff, r(async (req, res) => {
  const ev = await q1('delete from eventos where id = $1 returning imagem_url', [req.params.id])
  if (!ev) erro('evento não encontrado', 404)
  const m = /\/api\/arquivos\/eventos\/(.+)$/.exec(ev.imagem_url || '')
  if (m) await q('delete from arquivos where bucket = $1 and path = $2', ['eventos', decodeURIComponent(m[1])])
  res.json({ ok: true })
}))

api.get('/historico', staff, r(async (req, res) => {
  res.json(await q('select * from historico_cancelamento order by data_alteracao desc'))
}))

// restaurar backup JSON (tela Impressão) — atualiza o que já existe
api.post('/importar', admin, r(async (req, res) => {
  const d = req.body || {}
  const n = await transacao(async (t) => {
    const cont = { eventos: 0, pessoas: 0, inscricoes: 0, historico: 0 }
    for (const e of d.eventos || []) {
      await t(`insert into eventos (id, nome, data, local, descricao, ativo, imagem_url, created_at)
               values ($1,$2,$3,$4,$5,coalesce($6,true),$7,coalesce($8,now()))
               on conflict (id) do update set nome=excluded.nome, data=excluded.data, local=excluded.local,
                 descricao=excluded.descricao, ativo=excluded.ativo, imagem_url=excluded.imagem_url`,
      [e.id, e.nome, e.data || null, e.local || null, e.descricao || null, e.ativo, e.imagem_url || null, e.created_at || null])
      cont.eventos++
    }
    for (const p of d.pessoas || []) {
      await t(`insert into pessoas (id, nome, cpf, telefone, email, tipo_deficiencia, cid, acompanhante, cpf_acompanhante, observacoes,
                 status, foto_path, documentos, drive_pasta_id, created_at)
               values ($1,$2,coalesce($3,''),$4,$5,$6,$7,$8,$9,$10,coalesce($11,'ativo'),$12,coalesce($13::jsonb,'[]'),$14,coalesce($15,now()))
               on conflict (id) do update set nome=excluded.nome, cpf=excluded.cpf, telefone=excluded.telefone, email=excluded.email,
                 tipo_deficiencia=excluded.tipo_deficiencia, cid=excluded.cid, acompanhante=excluded.acompanhante,
                 cpf_acompanhante=excluded.cpf_acompanhante, observacoes=excluded.observacoes, status=excluded.status,
                 foto_path=excluded.foto_path, documentos=excluded.documentos, drive_pasta_id=excluded.drive_pasta_id`,
      [p.id, p.nome, p.cpf, p.telefone || null, p.email || null, p.tipo_deficiencia || null, p.cid || null, p.acompanhante || null,
        p.cpf_acompanhante || null, p.observacoes || null, p.status, p.foto_path || null, JSON.stringify(p.documentos || []), p.drive_pasta_id || null, p.created_at || null])
      cont.pessoas++
    }
    for (const i of d.inscricoes || []) {
      await t(`insert into inscricoes (pessoa_id, evento_id, status, motivo_cancelamento, inscrito_em, cancelado_em,
                 conferido, conferido_em, conferido_por, abada, abada_em, abada_por)
               values ($1,$2,coalesce($3,'ativa'),$4,coalesce($5,now()),$6,coalesce($7,false),$8,$9,coalesce($10,false),$11,$12)
               on conflict (pessoa_id, evento_id) do update set status=excluded.status, motivo_cancelamento=excluded.motivo_cancelamento,
                 cancelado_em=excluded.cancelado_em, conferido=excluded.conferido, conferido_em=excluded.conferido_em,
                 conferido_por=excluded.conferido_por, abada=excluded.abada, abada_em=excluded.abada_em, abada_por=excluded.abada_por`,
      [i.pessoa_id, i.evento_id, i.status, i.motivo_cancelamento || null, i.inscrito_em || null, i.cancelado_em || null,
        i.conferido, i.conferido_em || null, i.conferido_por || null, i.abada, i.abada_em || null, i.abada_por || null])
      cont.inscricoes++
    }
    for (const h of d.historico_cancelamento || []) {
      await t(`insert into historico_cancelamento (id, evento_id, evento_nome, pessoa_id, pessoa_nome, status_anterior, novo_status, data_alteracao, origem, motivo)
               values (coalesce($1, novo_id()),$2,$3,$4,$5,$6,$7,coalesce($8,now()),$9,$10) on conflict (id) do nothing`,
      [h.id || null, h.evento_id, h.evento_nome, h.pessoa_id, h.pessoa_nome, h.status_anterior, h.novo_status, h.data_alteracao || null, h.origem, h.motivo])
      cont.historico++
    }
    return cont
  })
  res.json(n)
}))

// Chave "Avisar pelo WhatsApp" de todos que têm telefone (10+ dígitos). Só admin. GET conta, POST liga.
const TEM_TELEFONE = "length(regexp_replace(coalesce(telefone, ''), '\\D', '', 'g')) >= 10"
api.get('/whatsapp-todos', admin, r(async (req, res) => {
  const x = await q1(`select count(*) filter (where ${TEM_TELEFONE} and not avisar_whatsapp)::int as a_ligar,
    count(*) filter (where avisar_whatsapp)::int as ja_ligados, count(*) filter (where not (${TEM_TELEFONE}))::int as sem_telefone,
    count(*)::int as total from pessoas`)
  res.json(x)
}))
api.post('/whatsapp-todos', admin, r(async (req, res) => {
  const x = await q1(`with l as (update pessoas set avisar_whatsapp = true where ${TEM_TELEFONE} and not avisar_whatsapp returning 1)
    select count(*)::int as ligados from l`)
  res.json(x)
}))

api.post('/resetar', admin, r(async (req, res) => {
  await transacao(async (t) => {
    await t('delete from inscricoes')
    await t('delete from historico_cancelamento')
    await t('delete from pessoas')
    await t('delete from eventos')
    await t("delete from arquivos where bucket in ('fotos','documentos','eventos')")
  })
  res.json({ ok: true })
}))

// ---------------------------------------------------------------- arquivos
const BUCKETS = ['fotos', 'documentos', 'eventos']
const PEDACO = 256 * 1024
const caminhoOk = (p) => p && !p.includes('..') && !p.startsWith('/') && p.length < 400

api.put(/^\/arquivos\/(fotos|documentos|eventos)\/(.+)$/, staff, express.raw({ type: () => true, limit: '25mb' }), r(async (req, res) => {
  const bucket = req.params[0]
  const p = decodeURIComponent(req.params[1])
  if (!caminhoOk(p)) erro('caminho inválido')
  const dados = req.body
  if (!Buffer.isBuffer(dados) || !dados.length) erro('arquivo vazio')
  const mime = String(req.headers['content-type'] || 'application/octet-stream').split(';')[0]
  if (bucket !== 'documentos' && !mime.startsWith('image/')) erro('envie uma imagem')
  if (bucket === 'documentos' && !drive.tipoSeguro(mime)) erro('Só PDF e foto podem ser anexados.')
  await q(`insert into arquivos (bucket, path, mime, tamanho, dados) values ($1,$2,$3,$4,$5)
           on conflict (bucket, path) do update set mime = excluded.mime, tamanho = excluded.tamanho, dados = excluded.dados, created_at = now()`,
  [bucket, p, mime, dados.length, dados])
  res.json({ path: p, url: `/api/arquivos/${bucket}/${encodeURI(p)}` })
}))

api.get(/^\/arquivos\/(fotos|documentos|eventos)\/(.+)$/, r(async (req, res) => {
  const bucket = req.params[0]
  const p = decodeURIComponent(req.params[1])
  if (bucket !== 'eventos') { // imagens de evento são públicas; fotos e documentos pedem login
    const eu = await quem(req)
    if (!eu || eu.trocar_senha) erro('não autenticado', 401)
    if (bucket === 'documentos' && eu.role === 'leitor') erro('sem permissão', 403)
  }
  const a = await q1('select mime, octet_length(dados) as tamanho, extract(epoch from created_at)::bigint as em from arquivos where bucket = $1 and path = $2', [bucket, p])
  if (!a) erro('arquivo não encontrado', 404)
  const seguro = a.mime.startsWith('image/') && a.mime !== 'image/svg+xml' || a.mime === 'application/pdf'
  const etag = `"${a.tamanho}-${a.em}"`
  res.setHeader('ETag', etag)
  res.setHeader('Cache-Control', bucket === 'eventos' ? 'public, max-age=86400' : 'private, max-age=86400')
  if (req.headers['if-none-match'] === etag) return res.status(304).end()
  res.setHeader('Content-Type', seguro ? a.mime : 'application/octet-stream')
  res.setHeader('Content-Length', a.tamanho)
  if (!seguro) res.setHeader('Content-Disposition', 'attachment')
  // lê em pedaços: o pg traz bytea como texto hex (2x o tamanho), e um arquivo inteiro de uma vez enchia a memória
  for (let ini = 1; ini <= a.tamanho; ini += PEDACO) {
    const [{ d }] = await qArquivo('select substring(dados from $3 for $4) as d from arquivos where bucket = $1 and path = $2', [bucket, p, ini, PEDACO])
    if (!res.write(d)) await new Promise((ok) => res.once('drain', ok))
    if (res.destroyed) return
  }
  res.end()
}))

// admin: arquivos maiores que o limite (fotos e imagens de evento antigas, vindas do Base44 sem reduzir)
api.get('/arquivos-grandes', admin, r(async (req, res) => {
  res.json(await q(`select bucket, path, mime, tamanho from arquivos
    where bucket in ('fotos','eventos') and mime like 'image/%' and tamanho > 400000 order by tamanho desc`))
}))

api.delete(/^\/arquivos\/(fotos|documentos|eventos)\/(.+)$/, staff, r(async (req, res) => {
  await q('delete from arquivos where bucket = $1 and path = $2', [req.params[0], decodeURIComponent(req.params[1])])
  res.json({ ok: true })
}))

// ---------------------------------------------------------------- usuários
const PAPEIS = ['admin', 'user', 'leitor']

api.get('/usuarios', staff, r(async (req, res) => {
  res.json((await q('select * from profiles order by nome, email')).map(semSenha))
}))

api.post('/usuarios', staff, r(async (req, res) => {
  const me = req.eu
  const b = req.body || {}
  const podeMexer = async (id) => {
    const alvo = await q1('select role from profiles where id = $1', [id])
    if (!alvo) erro('usuário não encontrado', 404)
    if (me.role === 'admin') return
    if (alvo.role === 'admin') erro('somente admin altera administradores', 403)
    if (alvo.role !== 'leitor' && id !== me.id) erro('somente admin altera contas de usuário da equipe', 403)
  }

  if (b.action === 'create') {
    const usuario = normalizar(b.usuario).replace(/[^a-z0-9._-]/g, '')
    if (!usuario) erro('Informe o usuário')
    const email = loginParaEmail(usuario)
    const role = b.role || 'user'
    if (!PAPEIS.includes(role)) erro('perfil inválido')
    if (me.role !== 'admin' && role !== 'leitor') erro('somente admin cria contas da equipe', 403)
    if (await q1('select 1 from profiles where lower(email) = $1 or lower(email_contato) = $1', [email])) erro('Já existe um usuário com esse login')
    const emailContato = await emailContatoOk(b.email_contato)
    const senha = senhaProvisoria()
    const hash = await bcrypt.hash(senha, 10)
    const p = await q1(`insert into profiles (email, nome, role, acesso_conferidos, acesso_abada, trocar_senha, senha_hash, senha_expira_em, whatsapp, email_contato)
                        values ($1,$2,$3,$4,$5,true,$6,$7,$8,$9) returning id`,
    [email, b.nome || '', role, b.acesso_conferidos !== false, b.acesso_abada !== false, hash, new Date(Date.now() + VALIDADE_PROVISORIA), whatsappOk(b.whatsapp), emailContato])
    return res.json({ ok: true, id: p.id, ...(await codigoOuProvisoria(p.id, whatsappOk(b.whatsapp), senha)) })
  }

  if (b.action === 'update') {
    await podeMexer(b.id)
    if (b.role && !PAPEIS.includes(b.role)) erro('perfil inválido')
    if (b.role && me.role !== 'admin' && b.id !== me.id && b.role !== 'leitor') erro('somente admin muda o perfil para equipe ou admin', 403)
    if (b.id === me.id && ((b.role && b.role !== me.role) || b.ativo === false)) erro('você não pode rebaixar ou desativar a própria conta')
    const sets = []
    const vals = [b.id]
    for (const k of ['nome', 'role', 'acesso_conferidos', 'acesso_abada', 'ativo']) {
      if (b[k] !== undefined) { vals.push(b[k]); sets.push(`${k} = $${vals.length}`) }
    }
    if (b.whatsapp !== undefined) { vals.push(whatsappOk(b.whatsapp)); sets.push(`whatsapp = $${vals.length}`) }
    if (b.email_contato !== undefined) { vals.push(await emailContatoOk(b.email_contato, b.id)); sets.push(`email_contato = $${vals.length}`) }
    if (b.ativo === false) sets.push('sessao_ver = sessao_ver + 1') // derruba a sessão de quem foi desativado
    if (sets.length) await q(`update profiles set ${sets.join(', ')} where id = $1`, vals)
    return res.json({ ok: true })
  }

  if (b.action === 'reset_password') {
    await podeMexer(b.id)
    const senha = senhaProvisoria()
    const hash = await bcrypt.hash(senha, 10)
    const x = await q1(`update profiles set senha_hash = $2, trocar_senha = true, senha_expira_em = $3, sessao_ver = sessao_ver + 1
                        where id = $1 returning whatsapp`, [b.id, hash, new Date(Date.now() + VALIDADE_PROVISORIA)])
    await de.limparEtapas(pool, b.id)
    return res.json({ ok: true, ...(await codigoOuProvisoria(b.id, x?.whatsapp, senha)) })
  }

  // administrador perdeu o celular e os códigos de reserva: outro admin apaga o cadastro do autenticador
  if (b.action === 'reset_2fa') {
    if (me.role !== 'admin') erro('somente admin zera as duas etapas', 403)
    if (b.id === me.id) erro('Para trocar o seu celular, use Configurações > Duas etapas')
    await podeMexer(b.id)
    await txc(async (c) => {
      await de.zerar(c, b.id)
      await c.query('update profiles set sessao_ver = sessao_ver + 1 where id = $1', [b.id])
    })
    console.log('duas_etapas_zeradas', { por: me.id, de: b.id })
    return res.json({ ok: true })
  }

  if (b.action === 'delete') {
    if (me.role !== 'admin') erro('somente admin exclui usuários', 403)
    if (b.id === me.id) erro('você não pode excluir a própria conta')
    await q('delete from profiles where id = $1', [b.id])
    return res.json({ ok: true })
  }

  erro('ação inválida')
}))

// ---------------------------------------------------------------- Google Drive
async function configDrive() {
  const c = await q1('select * from google_config where id = 1')
  if (!c?.refresh_token) erro('Google Drive não conectado. Peça ao administrador para conectar em Configurações.')
  return c
}

api.get('/drive/status', logado(), r(async (req, res) => {
  const c = await q1('select email, refresh_token is not null as conectado, root_folder_id as pasta_raiz, conectado_em from google_config where id = 1')
  res.json(c || { conectado: false })
}))

const voltar = (res, status) => res.redirect(302, `/#Configuracoes?google=${status}`)

app.get('/api/drive/retorno', async (req, res) => {
  const { code, state } = req.query
  if (req.query.error || !code || !state) return voltar(res, 'cancelado')
  try {
    const st = await q1('delete from google_oauth_state where state = $1 returning *', [String(state)])
    if (!st || new Date(st.expira_em) < new Date()) return voltar(res, 'expirado')
    const { tk, email } = await drive.trocarCodigo(String(code))
    await q(`insert into google_config (id, email, refresh_token, root_folder_id, conectado_em, conectado_por)
             values (1, $1, $2, null, now(), $3)
             on conflict (id) do update set email = excluded.email, refresh_token = excluded.refresh_token,
               root_folder_id = null, conectado_em = now(), conectado_por = excluded.conectado_por`, [email, tk.refresh_token, st.user_id])
    await drive.garantirRaiz(q, tk.access_token, {})
    voltar(res, 'ok')
  } catch (e) {
    console.error('Drive (retorno):', e.message)
    voltar(res, 'erro')
  }
})

api.post('/drive/conectar', admin, r(async (req, res) => {
  const state = crypto.randomUUID()
  await q('insert into google_oauth_state (state, user_id) values ($1, $2)', [state, req.eu.id])
  res.json({ url: drive.urlAutorizacao(state, req.body?.email) })
}))

api.post('/drive/desconectar', admin, r(async (req, res) => {
  const c = await q1('select refresh_token from google_config where id = 1')
  if (c?.refresh_token) await drive.revogar(c.refresh_token)
  await q('update google_config set refresh_token = null where id = 1')
  res.json({ ok: true })
}))

// um arquivo por chamada: corpo = o arquivo; dados do cadastro na URL
api.post('/drive/enviar', staff, express.raw({ type: () => true, limit: '25mb' }), r(async (req, res) => {
  const { pessoa_id, nome, pasta_id, arquivo } = req.query
  if (!pessoa_id || !nome) erro('cadastro sem id ou nome')
  const tipo = String(req.headers['content-type'] || '').split(';')[0]
  if (!drive.tipoSeguro(tipo)) erro(`Tipo de arquivo não aceito: ${arquivo || ''}. Envie PDF ou foto.`)
  if (!Buffer.isBuffer(req.body) || !req.body.length) erro('arquivo vazio')
  const cfg = await configDrive()
  const token = await drive.tokenDeAcesso(cfg.refresh_token)
  const raiz = await drive.garantirRaiz(q, token, cfg)
  const pasta = await drive.garantirPastaPessoa(token, raiz, { pessoa_id: String(pessoa_id), nome: String(nome), pasta_id: pasta_id ? String(pasta_id) : undefined })
  const a = await drive.enviarArquivo(token, pasta, { nome: String(arquivo || 'documento'), tipo, dados: req.body })
  res.json({ pasta_id: pasta, arquivo: a })
}))

api.get('/drive/arquivo/:id', staff, r(async (req, res) => {
  const cfg = await configDrive()
  const token = await drive.tokenDeAcesso(cfg.refresh_token)
  const { meta, dados } = await drive.baixar(token, req.params.id)
  const seguro = drive.tipoSeguro(meta.mimeType)
  res.setHeader('Content-Type', seguro ? meta.mimeType : 'application/octet-stream')
  res.setHeader('Content-Disposition', `${seguro ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(meta.name || 'documento')}`)
  res.send(dados)
}))

api.delete('/drive/arquivo/:id', staff, r(async (req, res) => {
  const cfg = await configDrive()
  await drive.lixeira(await drive.tokenDeAcesso(cfg.refresh_token), req.params.id)
  res.json({ ok: true })
}))

api.get('/drive/pasta/:id', staff, r(async (req, res) => {
  const cfg = await configDrive()
  res.json({ arquivos: await drive.listar(await drive.tokenDeAcesso(cfg.refresh_token), req.params.id) })
}))

// ---------------------------------------------------------------- erros da API
api.use((req, res) => res.status(404).json({ error: 'rota não encontrada' }))
api.use((e, req, res, next) => { // eslint-disable-line no-unused-vars
  if (e instanceof ErroApp || e instanceof ErroDuasEtapas) return res.status(e.status).json({ error: e.message })
  if (e.type === 'entity.too.large') return res.status(413).json({ error: 'Arquivo grande demais (máximo 25 MB).' })
  console.error('Erro na API:', e)
  res.status(500).json({ error: 'Erro no servidor. Tente de novo em instantes.' })
})
app.use('/api', api)

// ---------------------------------------------------------------- app (PWA)
app.use(express.static(DIST, {
  index: false,
  setHeaders(res, f) {
    // service worker e index sempre conferidos; o resto tem hash no nome
    if (/(sw\.js|workbox-.*\.js|index\.html|manifest\.webmanifest|registerSW\.js|versao\.txt|tema\.js)$/.test(f)) res.setHeader('Cache-Control', 'no-cache')
    if (f.endsWith('.html')) comCsp(res)
    else if (f.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
  },
}))
app.get('/', (req, res) => { res.setHeader('Cache-Control', 'no-cache'); comCsp(res); res.sendFile(path.join(DIST, 'index.html')) })
app.get('/index.html', (req, res) => res.redirect(301, '/'))
// política de privacidade (LGPD): página pública, fora do app
app.get('/privacidade', (req, res) => { res.setHeader('Cache-Control', 'no-cache'); comCsp(res); res.sendFile(path.join(DIST, 'privacidade.html')) })
app.use((req, res) => { comCsp(res); res.status(404).sendFile(path.join(DIST, '404.html')) })

// ---------------------------------------------------------------- início
async function criarMaster() {
  const tem = await q1("select 1 from profiles where role = 'admin' limit 1")
  if (tem) return
  const login = process.env.MASTER_LOGIN
  const senha = process.env.MASTER_SENHA
  if (!login || !senha) return console.warn('Sem administrador: defina MASTER_LOGIN e MASTER_SENHA para criar o Admin Master.')
  const email = loginParaEmail(process.env.MASTER_EMAIL || login)
  const hash = await bcrypt.hash(senha, 10)
  await q(`insert into profiles (email, nome, role, trocar_senha, senha_hash) values ($1, $2, 'admin', false, $3)
           on conflict ((lower(email))) do update set role = 'admin', ativo = true, senha_hash = excluded.senha_hash`,
  [email, process.env.MASTER_NOME || 'Eric Filipe', hash])
  console.log(`Admin Master criado: ${login}`)
}

await prepararBanco()
await pool.query(de.ddl) // tabelas das duas etapas (idempotente)
await criarMaster()
// limpeza diária das inscrições de eventos que já passaram (04:00 em Brasília ≈ a cada 24h)
setInterval(() => q('select cancelar_inscricoes_expiradas()').catch((e) => console.error('expiradas:', e.message)), 6 * 3600e3)
const servidor = app.listen(PORT, () => console.log(`Sistema PCD v${VERSAO} na porta ${PORT}`))

// atualização na Shard: termina os pedidos em andamento antes de sair (até 10 s)
let saindo = false
for (const sinal of ['SIGTERM', 'SIGINT']) process.once(sinal, () => {
  if (saindo) return
  saindo = true
  console.log(`Encerrando (${sinal})`)
  const forcar = setTimeout(() => { servidor.closeAllConnections(); process.exit(1) }, 10_000)
  servidor.close(async () => { await encerrarBanco().catch(() => {}); clearTimeout(forcar); process.exit(0) })
  servidor.closeIdleConnections()
})
