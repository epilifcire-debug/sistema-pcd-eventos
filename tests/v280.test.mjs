// v2.8.0 (revisão de padrões): CPF da portaria, busca, pacote enxuto, CSP, privacidade e saúde.
// TESTE_DB=postgres://... node --test tests/v280.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'
import bcrypt from 'bcryptjs'
import { aparelho, subir } from './harness.mjs'
import { cpfConfere } from '../src/lib/utils.js'
import { enxugarPessoa, mascararCpf } from '../src/lib/offline.js'

test('busca e pacote enxuto (sem servidor)', () => {
  const equipe = { id: 'a', nome: 'Ana', cpf: '123.456.789-09', cpf_digitos: '12345678909', cid: 'F84', telefone: '79999999999', observacoes: 'x', foto_path: 'f.jpg', acompanhante: 'Bia' }
  const e = enxugarPessoa(equipe, false)
  assert.deepEqual(Object.keys(e).sort(), ['acompanhante', 'cpf', 'cpf_digitos', 'foto_path', 'id', 'nome'])
  const p = enxugarPessoa(equipe, true)
  assert.equal(p.cpf, '***.456.789-**')
  assert.equal(p.cpf_meio, '456789')
  assert.equal(p.cpf_digitos, undefined, 'portaria não guarda os 11 dígitos')
  assert.equal(p.cid, undefined)
  assert.deepEqual(enxugarPessoa(p, true), p, 'regravar de novo não muda nada')
  assert.ok(cpfConfere(p, '12345678909'), 'CPF inteiro acha pela parte do meio')
  assert.ok(cpfConfere(p, '99945678900'), 'mesmo meio também confere (a portaria compara a foto)')
  assert.ok(cpfConfere(p, '4567'), 'pedaço do meio')
  assert.ok(!cpfConfere(p, '123'), 'começo do CPF a portaria não tem')
  assert.ok(cpfConfere(e, '123'), 'equipe acha por qualquer parte')
  assert.equal(mascararCpf('123'), '***')
})

const url = process.env.TESTE_DB
const PORTA = 3921, BASE = `http://127.0.0.1:${PORTA}`
test('servidor v2.8.0', { skip: !url }, async () => {
  const banco = new pg.Pool({ connectionString: url })
  await banco.query('DROP SCHEMA IF EXISTS sistemapcd CASCADE')
  const s = await subir('node', ['server.mjs'], { cwd: new URL('..', import.meta.url).pathname, porta: PORTA,
    env: { DATABASE_URL: url, JWT_SECRET: 'j'.repeat(40), MASTER_LOGIN: 'eric', MASTER_SENHA: 'senhaforte1', NODE_ENV: 'test' } })
  try {
    // cabeçalhos e páginas
    const raiz = await fetch(BASE + '/')
    assert.match(raiz.headers.get('content-security-policy-report-only') || '', /script-src 'self'/)
    assert.equal(raiz.headers.get('content-security-policy'), null, 'nesta versão a CSP só relata')
    const priv = await fetch(BASE + '/privacidade')
    assert.equal(priv.status, 200)
    assert.match(await priv.text(), /Privacidade/)
    assert.match((await fetch(BASE + '/versao.txt')).headers.get('cache-control') || '', /no-cache/)
    const h = await (await fetch(BASE + '/health')).json()
    assert.equal(h.ok, true)

    // portaria recebe o CPF mascarado
    const adm = aparelho(BASE)
    assert.equal((await adm.req('POST', '/api/login', { login: 'eric', senha: 'senhaforte1', etapas: true })).j.role, 'admin')
    const ev = (await adm.req('POST', '/api/eventos', { nome: 'Teste', data: new Date().toISOString().slice(0, 10), ativo: true })).j
    const id = crypto.randomUUID()
    const sp = await adm.req('POST', '/api/pessoas', { pessoa: { id, nome: 'Ana Teste', cpf: '123.456.789-09', cid: 'F84' }, eventos: [ev.id], novo: true })
    assert.equal(sp.status, 200, JSON.stringify(sp.j))
    const cria = await adm.req('POST', '/api/usuarios', { action: 'create', usuario: 'porta1', nome: 'Porta', role: 'leitor' })
    assert.equal(cria.status, 200, JSON.stringify(cria.j))
    await banco.query("update sistemapcd.profiles set trocar_senha = false, senha_hash = $1 where id = $2", [await bcrypt.hash('porta123', 10), cria.j.id])
    const porta = aparelho(BASE)
    assert.equal((await porta.req('POST', '/api/login', { login: 'porta1', senha: 'porta123' })).j.role, 'leitor')
    const d = (await porta.req('GET', '/api/dados')).j
    const ana = d.pessoas.find((x) => x.id === id)
    assert.equal(ana.cpf, '***.456.789-**')
    assert.equal(ana.cpf_meio, '456789')
    assert.equal(ana.cpf_digitos, undefined)
    assert.equal(ana.cid, undefined)
    const equipe = (await adm.req('GET', '/api/dados')).j.pessoas.find((x) => x.id === id)
    assert.equal(equipe.cpf_digitos, '12345678909', 'equipe continua com o CPF inteiro')
  } finally {
    await s.parar()
    await banco.end()
  }
})

test('saúde responde 503 com o banco fora', { skip: !url }, async () => {
  const s = await subir('node', ['server.mjs'], { cwd: new URL('..', import.meta.url).pathname, porta: PORTA + 1,
    env: { DATABASE_URL: url, JWT_SECRET: 'j'.repeat(40), NODE_ENV: 'test' } })
  const u = new URL(url); u.pathname = '/postgres' // o próprio banco não pode se trancar
  const banco = new pg.Pool({ connectionString: u.toString() })
  try {
    // derruba as conexões do app e trava novas por um instante
    const db = new URL(url).pathname.slice(1)
    await banco.query(`alter database "${db}" with allow_connections false`)
    await banco.query(`select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()`, [db])
    const r = await fetch(`http://127.0.0.1:${PORTA + 1}/health`)
    assert.equal(r.status, 503)
    assert.deepEqual(await r.json(), { ok: false })
  } finally {
    await banco.query(`alter database "${new URL(url).pathname.slice(1)}" with allow_connections true`)
    await banco.end()
    await s.parar()
  }
})
