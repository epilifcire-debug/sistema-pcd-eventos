// Duas etapas pela API, num Postgres local: TESTE_DB=postgres://... node --test tests/duasEtapas.api.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'
import bcrypt from 'bcryptjs'
import { aparelho, subir, totp } from './harness.mjs'

const url = process.env.TESTE_DB
const PORTA = 3920, BASE = `http://127.0.0.1:${PORTA}`
const env = (modo) => ({ DATABASE_URL: url, JWT_SECRET: 'j'.repeat(40), MASTER_LOGIN: 'eric', MASTER_SENHA: 'senhaforte1', DUAS_ETAPAS: modo, NODE_ENV: 'test' })
const srv = (modo) => subir('node', ['server.mjs'], { cwd: new URL('..', import.meta.url).pathname, env: env(modo), porta: PORTA })
const entrar = (a, login = 'eric', senha = 'senhaforte1', etapas = true) => a.req('POST', '/api/login', { login, senha, etapas })

test('duas etapas do Sistema PCD', { skip: !url }, async () => {
  const banco = new pg.Pool({ connectionString: url })
  await banco.query('DROP SCHEMA IF EXISTS sistemapcd CASCADE')
  let s = await srv('opcional')
  try {
    const a = aparelho(BASE), b = aparelho(BASE)
    assert.equal((await entrar(a)).j.role, 'admin', 'opcional sem cadastro: entra só com a senha')
    await entrar(b)
    assert.equal((await a.req('POST', '/api/duas-etapas/iniciar', { senha: 'errada' })).status, 400)
    const qr = (await a.req('POST', '/api/duas-etapas/iniciar', { senha: 'senhaforte1' })).j
    assert.match(qr.endereco, /Sistema%20PCD%3Aeric\?/)
    const at = await a.req('POST', '/api/duas-etapas/ativar', { codigo: totp(qr.chave) })
    assert.equal(at.j.reserva.length, 8)
    assert.equal((await a.req('GET', '/api/eu')).j.duas_etapas_ativo, true)
    assert.equal((await b.req('GET', '/api/eu')).status, 401, 'o outro aparelho cai')

    const c = aparelho(BASE)
    assert.equal((await entrar(c, 'eric', 'senhaforte1', false)).status, 403, 'app antigo sem a tela do código')
    assert.deepEqual((await entrar(c)).j, { etapa: 'codigo' })
    assert.equal((await c.req('GET', '/api/eu')).status, 401)
    assert.equal((await c.req('GET', '/api/etapa')).j.etapa, 'codigo')
    assert.equal((await c.req('POST', '/api/etapa/confirmar', { codigo: '123456' })).status, 400)
    assert.equal((await c.req('POST', '/api/etapa/confirmar', { codigo: at.j.reserva[0] })).j.role, 'admin')
    assert.equal((await c.req('GET', '/api/dados')).status, 200)
    // trocar a senha mantém a segunda etapa nesta sessão
    assert.equal((await c.req('POST', '/api/senha', { senha: 'senhaforte9' })).status, 200)
    assert.equal((await c.req('GET', '/api/eu')).status, 200)
    await c.req('POST', '/api/senha', { senha: 'senhaforte1' })

    // equipe e portaria não mudam
    const hash = await bcrypt.hash('senhaforte2', 4)
    await banco.query(`INSERT INTO sistemapcd.profiles (email, nome, role, trocar_senha, senha_hash) VALUES ('ana@pcd.efcsys.com', 'Ana', 'admin', false, $1), ('leo@pcd.efcsys.com', 'Leo', 'user', false, $1)`, [hash])
    assert.equal((await entrar(aparelho(BASE), 'leo', 'senhaforte2')).j.role, 'user')
    await s.parar()

    s = await srv('obrigatoria')
    const ana = aparelho(BASE)
    assert.deepEqual((await entrar(ana, 'ana', 'senhaforte2')).j, { etapa: 'cadastrar' })
    const qa = (await ana.req('POST', '/api/duas-etapas/iniciar', {})).j
    assert.equal((await ana.req('POST', '/api/duas-etapas/ativar', { codigo: totp(qa.chave) })).j.reserva.length, 8)
    assert.equal((await ana.req('GET', '/api/eu')).j.nome, 'Ana')
    assert.equal((await entrar(aparelho(BASE), 'leo', 'senhaforte2')).j.role, 'user', 'equipe continua só com a senha')
    const leo = aparelho(BASE); await entrar(leo, 'leo', 'senhaforte2')
    assert.equal((await leo.req('GET', '/api/duas-etapas')).status, 403)

    const eric = aparelho(BASE)
    await entrar(eric)
    await eric.req('POST', '/api/etapa/confirmar', { codigo: at.j.reserva[1] })
    const lista = (await eric.req('GET', '/api/usuarios')).j
    const idAna = lista.find((u) => u.nome === 'Ana').id, idEric = lista.find((u) => u.email.startsWith('eric')).id
    assert.equal((await eric.req('GET', '/api/duas-etapas')).j.cadastrados.length, 2)
    assert.equal((await eric.req('POST', '/api/usuarios', { action: 'reset_2fa', id: idEric })).status, 400)
    assert.equal((await eric.req('POST', '/api/usuarios', { action: 'reset_2fa', id: idAna })).status, 200)
    assert.equal((await ana.req('GET', '/api/eu')).status, 401)
    assert.deepEqual((await entrar(aparelho(BASE), 'ana', 'senhaforte2')).j, { etapa: 'cadastrar' })
    await s.parar()

    s = await srv('desligada')
    assert.equal((await entrar(aparelho(BASE))).j.role, 'admin')
  } finally { await s.parar(); await banco.end() }
})
