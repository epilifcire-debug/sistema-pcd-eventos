// Conexão com o Postgres da Shard (banco efcsys), num schema só deste app.
import fs from 'node:fs'
import pg from 'pg'

export const SCHEMA = (process.env.DB_SCHEMA || 'sistemapcd').replace(/[^a-z0-9_]/gi, '')

// SSL: aceita ?ssl=true ou ?sslmode=require na URL (ou DATABASE_SSL=true) sem exigir certificado verificado.
function conexao(url) {
  let u
  try { u = new URL(url) } catch { return { connectionString: url, ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : false } }
  const pede = ['true', 'require', 'verify-ca', 'verify-full', 'prefer'].includes(String(u.searchParams.get('ssl') || u.searchParams.get('sslmode') || '').toLowerCase()) || process.env.DATABASE_SSL === 'true'
  ;['ssl', 'sslmode', 'sslrootcert', 'sslcert', 'sslkey'].forEach((k) => u.searchParams.delete(k))
  return { connectionString: u.toString(), ssl: pede ? { rejectUnauthorized: false } : false }
}

if (!process.env.DATABASE_URL) {
  console.error('Falta DATABASE_URL nas variáveis do app.')
  process.exit(1)
}

// bigint (id das inscrições) volta como número, não texto
pg.types.setTypeParser(20, (v) => Number(v))
// date volta como "AAAA-MM-DD" (sem fuso)
pg.types.setTypeParser(1082, (v) => v)

export const pool = new pg.Pool({ ...conexao(process.env.DATABASE_URL), max: 6, options: `-c search_path=${SCHEMA},public` })

// fotos e imagens lidas em pedaços usam só 2 conexões: cada conexão guarda o buffer do maior pedaço que já leu
const poolArquivos = new pg.Pool({ ...conexao(process.env.DATABASE_URL), max: 2, idleTimeoutMillis: 10_000, options: `-c search_path=${SCHEMA},public` })
// conexão parada caiu (banco reiniciou, manutenção da Shard): só registra; o pool abre outra no próximo pedido.
// Sem isto o processo inteiro cai com o erro solto do pg.
for (const [nome, p] of [['banco', pool], ['arquivos', poolArquivos]]) p.on('error', (e) => console.error(`pool ${nome}: conexão caiu (${e.code || e.message})`))
export const qArquivo = async (sql, params) => (await poolArquivos.query(sql, params)).rows
export const encerrarBanco = () => Promise.all([pool.end(), poolArquivos.end()])

export const q = async (sql, params) => (await pool.query(sql, params)).rows
export const q1 = async (sql, params) => (await pool.query(sql, params)).rows[0] || null

export async function transacao(fn) {
  const c = await pool.connect()
  try {
    await c.query('begin')
    const r = await fn((sql, params) => c.query(sql, params).then((x) => x.rows))
    await c.query('commit')
    return r
  } catch (e) {
    await c.query('rollback').catch(() => {})
    throw e
  } finally {
    c.release()
  }
}

export async function prepararBanco() {
  await pool.query(`create schema if not exists ${SCHEMA}`)
  await pool.query(fs.readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'))
}
