#!/usr/bin/env node
// =====================================================================
// Copia tudo do Supabase antigo para o banco da Shard (schema do app).
//   node server/importar-supabase.mjs [--sem-arquivos] [--simular]
//
// Variáveis (no painel da Shard, só enquanto copia):
//   SUPABASE_URL                 https://xxxx.supabase.co
//   SUPABASE_SERVICE_ROLE_KEY    chave secreta (secret / service_role)
//   SENHA_PROVISORIA             senha que todos usam no 1º acesso (depois trocam)
//   SUPABASE_DB_URL (opcional)   conexão Postgres do Supabase: se existir, as senhas atuais são mantidas
//
// Pode rodar mais de uma vez: tudo é atualizado pelo id, nada é apagado.
// Não muda nada no Supabase (só lê).
// =====================================================================
import bcrypt from 'bcryptjs'
import pg from 'pg'
import { q, q1, transacao, prepararBanco, pool } from './db.mjs'

const args = process.argv.slice(2)
const SEM_ARQUIVOS = args.includes('--sem-arquivos')
const SIMULAR = args.includes('--simular')
const URL_SB = (process.env.SUPABASE_URL || '').replace(/\/$/, '')
const CHAVE = process.env.SUPABASE_SERVICE_ROLE_KEY || ''
const SENHA = process.env.SENHA_PROVISORIA || ''

if (!URL_SB || !CHAVE) {
  console.error('Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY nas variáveis do app.')
  process.exit(1)
}
if (!SENHA && !process.env.SUPABASE_DB_URL) {
  console.error('Defina SENHA_PROVISORIA (ou SUPABASE_DB_URL para manter as senhas atuais).')
  process.exit(1)
}

const cab = (extra = {}) => ({
  apikey: CHAVE,
  ...(CHAVE.startsWith('eyJ') ? { Authorization: `Bearer ${CHAVE}` } : {}),
  ...extra,
})

async function sb(caminho, init = {}) {
  const r = await fetch(URL_SB + caminho, { ...init, headers: cab(init.headers) })
  if (!r.ok) throw new Error(`${caminho}: ${r.status} ${(await r.text()).slice(0, 200)}`)
  return r
}

async function tabela(nome, ordem) {
  const todos = []
  for (let de = 0; ; de += 1000) {
    const linhas = await (await sb(`/rest/v1/${nome}?select=*&order=${ordem}&limit=1000&offset=${de}`)).json()
    todos.push(...linhas)
    if (linhas.length < 1000) break
  }
  return todos
}

async function usuariosAuth() {
  const todos = []
  for (let pag = 1; ; pag++) {
    const d = await (await sb(`/auth/v1/admin/users?page=${pag}&per_page=500`)).json()
    const us = d.users || []
    todos.push(...us)
    if (us.length < 500) break
  }
  return todos
}

async function listarBucket(bucket, prefixo = '') {
  const achados = []
  for (let de = 0; ; de += 1000) {
    const itens = await (await sb(`/storage/v1/object/list/${bucket}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix: prefixo, limit: 1000, offset: de, sortBy: { column: 'name', order: 'asc' } }),
    })).json()
    for (const it of itens) {
      const caminho = prefixo ? `${prefixo}/${it.name}` : it.name
      if (it.id === null || it.id === undefined) achados.push(...(await listarBucket(bucket, caminho))) // pasta
      else if (it.name !== '.emptyFolderPlaceholder') achados.push({ path: caminho, mime: it.metadata?.mimetype, tamanho: it.metadata?.size })
    }
    if (itens.length < 1000) break
  }
  return achados
}

const reescreverImagem = (u) => {
  const m = /\/storage\/v1\/object\/public\/eventos\/(.+)$/.exec(u || '')
  return m ? `/api/arquivos/eventos/${m[1]}` : u || null
}

async function main() {
  await prepararBanco()
  const rel = {}

  // ---------------- leitura no Supabase
  console.log('Lendo o Supabase…')
  const [perfis, usuarios, eventos, pessoas, inscricoes, historico] = await Promise.all([
    tabela('profiles', 'created_at'),
    usuariosAuth(),
    tabela('eventos', 'created_at'),
    tabela('pessoas', 'created_at'),
    tabela('inscricoes', 'id'),
    tabela('historico_cancelamento', 'data_alteracao'),
  ])
  let google = []
  try { google = await tabela('google_config', 'id') } catch (e) { console.warn('google_config não lida:', e.message) }

  // senhas atuais (opcional): direto do banco do Supabase
  const hashes = new Map()
  if (process.env.SUPABASE_DB_URL) {
    const c = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } })
    await c.connect()
    for (const u of (await c.query('select id, encrypted_password from auth.users')).rows) if (u.encrypted_password) hashes.set(u.id, u.encrypted_password)
    await c.end()
    console.log(`Senhas atuais lidas: ${hashes.size}`)
  }
  const emailDe = new Map(usuarios.map((u) => [u.id, u.email]))
  console.log(`Supabase: ${perfis.length} usuários, ${eventos.length} eventos, ${pessoas.length} pessoas, ${inscricoes.length} inscrições, ${historico.length} no histórico`)
  if (SIMULAR) { await pool.end(); return }

  const hashProv = SENHA ? await bcrypt.hash(SENHA, 10) : null

  // ---------------- dados
  await transacao(async (t) => {
    for (const p of perfis) {
      const email = (p.email || emailDe.get(p.id) || '').toLowerCase()
      if (!email) continue
      let hash = hashes.get(p.id) || hashProv
      let trocar = hashes.has(p.id) ? !!p.trocar_senha : true
      // mesmo login já criado aqui (ex.: o Admin Master do primeiro boot): fica a senha dele e o id do Supabase
      const [ja] = await t('select id, senha_hash, trocar_senha from profiles where lower(email) = $1', [email])
      if (ja && ja.id !== p.id) {
        if (!hashes.has(p.id)) { hash = ja.senha_hash; trocar = ja.trocar_senha }
        await t('delete from profiles where id = $1', [ja.id])
      }
      await t(`insert into profiles (id, nome, email, role, acesso_conferidos, acesso_abada, ativo, trocar_senha, senha_hash, created_at)
               values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
               on conflict (id) do update set nome=excluded.nome, email=excluded.email, role=excluded.role,
                 acesso_conferidos=excluded.acesso_conferidos, acesso_abada=excluded.acesso_abada, ativo=excluded.ativo`,
      [p.id, p.nome || '', email, p.role, p.acesso_conferidos, p.acesso_abada, p.ativo, trocar, hash, p.created_at])
    }

    for (const e of eventos) {
      await t(`insert into eventos (id, nome, data, local, descricao, ativo, imagem_url, created_at, updated_at)
               values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
               on conflict (id) do update set nome=excluded.nome, data=excluded.data, local=excluded.local, descricao=excluded.descricao,
                 ativo=excluded.ativo, imagem_url=excluded.imagem_url`,
      [e.id, e.nome, e.data, e.local, e.descricao, e.ativo, reescreverImagem(e.imagem_url), e.created_at, e.updated_at])
    }

    await t('drop index if exists pessoas_cpf_unico')
    for (const p of pessoas) {
      await t(`insert into pessoas (id, nome, cpf, telefone, email, tipo_deficiencia, cid, acompanhante, cpf_acompanhante, observacoes,
                 status, foto_path, documentos, drive_pasta_id, created_at, updated_at)
               values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15,$16)
               on conflict (id) do update set nome=excluded.nome, cpf=excluded.cpf, telefone=excluded.telefone, email=excluded.email,
                 tipo_deficiencia=excluded.tipo_deficiencia, cid=excluded.cid, acompanhante=excluded.acompanhante,
                 cpf_acompanhante=excluded.cpf_acompanhante, observacoes=excluded.observacoes, status=excluded.status,
                 foto_path=excluded.foto_path, documentos=excluded.documentos, drive_pasta_id=excluded.drive_pasta_id`,
      [p.id, p.nome, p.cpf || '', p.telefone, p.email, p.tipo_deficiencia, p.cid, p.acompanhante, p.cpf_acompanhante, p.observacoes,
        p.status || 'ativo', p.foto_path, JSON.stringify(p.documentos || []), p.drive_pasta_id || null, p.created_at, p.updated_at])
    }
    const [dup] = await t("select count(*)::int as n from (select cpf_digitos from pessoas where cpf_digitos <> '' group by 1 having count(*) > 1) d")
    if (dup.n === 0) await t("create unique index if not exists pessoas_cpf_unico on pessoas (cpf_digitos) where cpf_digitos <> ''")
    else rel.cpf_repetidos = dup.n

    for (const i of inscricoes) {
      await t(`insert into inscricoes (id, pessoa_id, evento_id, status, motivo_cancelamento, inscrito_em, cancelado_em,
                 conferido, conferido_em, conferido_por, abada, abada_em, abada_por)
               values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
               on conflict (pessoa_id, evento_id) do update set status=excluded.status, motivo_cancelamento=excluded.motivo_cancelamento,
                 cancelado_em=excluded.cancelado_em, conferido=excluded.conferido, conferido_em=excluded.conferido_em,
                 conferido_por=excluded.conferido_por, abada=excluded.abada, abada_em=excluded.abada_em, abada_por=excluded.abada_por`,
      [i.id, i.pessoa_id, i.evento_id, i.status, i.motivo_cancelamento, i.inscrito_em, i.cancelado_em,
        i.conferido, i.conferido_em, i.conferido_por, i.abada, i.abada_em, i.abada_por])
    }
    await t("select setval(pg_get_serial_sequence('inscricoes','id'), greatest((select coalesce(max(id),0) from inscricoes), 1))")

    for (const h of historico) {
      await t(`insert into historico_cancelamento (id, evento_id, evento_nome, pessoa_id, pessoa_nome, status_anterior, novo_status, data_alteracao, origem, motivo)
               values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict (id) do nothing`,
      [h.id, h.evento_id, h.evento_nome, h.pessoa_id, h.pessoa_nome, h.status_anterior, h.novo_status, h.data_alteracao, h.origem, h.motivo])
    }

    // ligação com o Google Drive: continua funcionando sem reconectar (mesmo Client ID)
    const g = google.find((x) => x.id === 1)
    if (g?.refresh_token) {
      await t(`insert into google_config (id, email, refresh_token, root_folder_id, conectado_em, conectado_por)
               values (1,$1,$2,$3,$4,$5)
               on conflict (id) do update set email=excluded.email, refresh_token=excluded.refresh_token,
                 root_folder_id=excluded.root_folder_id, conectado_em=excluded.conectado_em`,
      [g.email, g.refresh_token, g.root_folder_id, g.conectado_em, g.conectado_por])
      rel.google_drive = 'ligação copiada'
    }
  })

  // ---------------- arquivos
  if (!SEM_ARQUIVOS) {
    for (const bucket of ['fotos', 'documentos', 'eventos']) {
      let lista = []
      try { lista = await listarBucket(bucket) } catch (e) { console.warn(`Pasta ${bucket} não lida: ${e.message}`); continue }
      const ja = new Set((await q('select path from arquivos where bucket = $1', [bucket])).map((x) => x.path))
      const faltam = lista.filter((a) => !ja.has(a.path))
      let ok = 0
      const falhas = []
      for (let i = 0; i < faltam.length; i += 5) {
        await Promise.all(faltam.slice(i, i + 5).map(async (a) => {
          try {
            const r = await sb(`/storage/v1/object/${bucket}/${a.path.split('/').map(encodeURIComponent).join('/')}`)
            const dados = Buffer.from(await r.arrayBuffer())
            const mime = a.mime || r.headers.get('content-type') || 'application/octet-stream'
            await q(`insert into arquivos (bucket, path, mime, tamanho, dados) values ($1,$2,$3,$4,$5)
                     on conflict (bucket, path) do update set mime=excluded.mime, tamanho=excluded.tamanho, dados=excluded.dados`,
            [bucket, a.path, mime, dados.length, dados])
            ok++
          } catch (e) {
            falhas.push(`${a.path}: ${e.message}`)
          }
        }))
        if ((i / 5) % 20 === 0) console.log(`  ${bucket}: ${ja.size + ok}/${lista.length}`)
      }
      rel[`arquivos_${bucket}`] = { no_supabase: lista.length, na_shard: ja.size + ok, falhas: falhas.length }
      if (falhas.length) console.warn(`Falhas em ${bucket}:\n  ` + falhas.slice(0, 10).join('\n  '))
    }
  }

  // ---------------- conferência das contagens
  const conta = async (t) => (await q1(`select count(*)::int as n from ${t}`)).n
  rel.usuarios = { supabase: perfis.length, shard: await conta('profiles') }
  rel.eventos = { supabase: eventos.length, shard: await conta('eventos') }
  rel.pessoas = { supabase: pessoas.length, shard: await conta('pessoas') }
  rel.inscricoes = { supabase: inscricoes.length, shard: await conta('inscricoes') }
  rel.historico = { supabase: historico.length, shard: await conta('historico_cancelamento') }
  const semFoto = await q1(`select count(*)::int as n from pessoas p where p.foto_path is not null
                            and not exists (select 1 from arquivos a where a.bucket = 'fotos' and a.path = p.foto_path)`)
  rel.fotos_de_perfil_faltando = semFoto.n
  rel.senhas = hashes.size ? `mantidas para ${hashes.size} usuário(s)` : 'provisória para todos (troca no 1º acesso)'
  console.log('\nRESULTADO\n' + JSON.stringify(rel, null, 2))
  await pool.end()
}

main().catch(async (e) => {
  console.error('Falhou:', e.message)
  await pool.end().catch(() => {})
  process.exit(1)
})
