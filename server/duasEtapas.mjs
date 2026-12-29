// Duas etapas com Google Authenticator (TOTP, RFC 6238) para Admin e Admin Master.
// Mesmo modelo do Técnica Gestão (piloto, 28/12/2026). Só regras e banco: as rotas ficam no servidor do app.
// `c` é uma conexão dentro de transação com c.query(texto, params) → { rows, rowCount }.
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { renderSVG } from "uqr";

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const PASSO = 30;
const sha = (t) => createHash("sha256").update(t).digest("hex");

export function base32(buf) {
  let bits = 0, v = 0, s = "";
  for (const b of buf) {
    v = ((v << 8) | b) & 0xfff; bits += 8;
    while (bits >= 5) { bits -= 5; s += B32[(v >> bits) & 31]; }
  }
  return bits ? s + B32[(v << (5 - bits)) & 31] : s;
}

export function codigoTotp(segredo, passo) {
  const c = Buffer.alloc(8);
  c.writeBigUInt64BE(BigInt(passo));
  const h = createHmac("sha1", segredo).update(c).digest();
  return String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** Passo que bateu (um para cada lado, por causa do relógio do celular) ou null. Passo já usado não vale de novo. */
export function conferirTotp(segredo, codigo, ultimoPasso = 0, agora = Date.now()) {
  if (!/^\d{6}$/.test(codigo)) return null;
  const atual = Math.floor(agora / 1000 / PASSO);
  for (const p of [atual, atual - 1, atual + 1])
    if (p > Number(ultimoPasso) && timingSafeEqual(Buffer.from(codigoTotp(segredo, p)), Buffer.from(codigo))) return p;
  return null;
}

// sem 0/O, 1/I/L: a pessoa copia do papel
const RESERVA = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const novaReserva = () => Array.from({ length: 10 }, () => RESERVA[randomInt(RESERVA.length)]).join("");
export const limparCodigo = (v) => String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20);

export class ErroDuasEtapas extends Error { constructor(status, msg) { super(msg); this.status = status; } }
export const ENTRE_DE_NOVO = "O tempo acabou. Entre de novo com a sua senha.";
export const ERRADO = "Código incorreto ou já usado. Espere o próximo código.";

export const MODOS = ["opcional", "obrigatoria", "desligada"];
/** DUAS_ETAPAS: opcional (padrão), obrigatoria ou desligada. Valor errado: o app não sobe. */
export function lerModo(valor) {
  const m = String(valor ?? "").trim().toLowerCase() || "opcional";
  if (!MODOS.includes(m)) throw new Error(`DUAS_ETAPAS aceita só: ${MODOS.join(", ")} (veio "${valor}").`);
  return m;
}

/**
 * prefixo: nome das tabelas (ex.: "point_analytics." ou "precos_").
 * segredoApp: segredo do servidor que cifra o segredo do autenticador (trocar invalida os cadastros).
 * emissor: nome que aparece no Google Authenticator.
 */
export function criarDuasEtapas({ prefixo, segredoApp, emissor, modo }) {
  if (!segredoApp || segredoApp.length < 16) throw new Error("Duas etapas: falta o segredo do servidor (16+ caracteres).");
  const T = (n) => `${prefixo}${n}`;
  const chave = Buffer.from(hkdfSync("sha256", segredoApp, "", "duas-etapas", 32));
  const hmac = (t) => createHmac("sha256", chave).update(t).digest("hex");
  const hashReserva = (userId, codigo) => hmac(`reserva:${userId}:${codigo}`);

  // o id da pessoa entra na conta: segredo copiado para outra linha do banco não abre
  function cifrar(segredo, userId) {
    const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", chave, iv).setAAD(Buffer.from(String(userId)));
    const dados = Buffer.concat([c.update(segredo), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), dados]).toString("base64");
  }
  function decifrar(texto, userId) {
    const b = Buffer.from(texto, "base64");
    const d = createDecipheriv("aes-256-gcm", chave, b.subarray(0, 12)).setAAD(Buffer.from(String(userId))).setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]);
  }

  const ddl = `
    CREATE TABLE IF NOT EXISTS ${T("duas_etapas")} (
      user_id      text PRIMARY KEY,
      segredo      text,                        -- cifrado (AES-256-GCM)
      segredo_novo text,                        -- esperando o primeiro código; o antigo vale até lá
      novo_de      text,                        -- etapa que gerou o segredo_novo (nulo: veio do Perfil)
      ativo_em     timestamptz,
      ultimo_passo bigint NOT NULL DEFAULT 0    -- o mesmo código não vale duas vezes
    );
    CREATE TABLE IF NOT EXISTS ${T("codigos_reserva")} (
      user_id     text NOT NULL,
      codigo_hash text NOT NULL,
      usado_em    timestamptz,
      PRIMARY KEY (user_id, codigo_hash)
    );
    CREATE TABLE IF NOT EXISTS ${T("etapas_pendentes")} (  -- senha certa, falta o código
      token_hash text PRIMARY KEY,
      user_id    text NOT NULL,
      tipo       text NOT NULL CHECK (tipo IN ('codigo', 'cadastrar')),
      tentativas integer NOT NULL DEFAULT 0,
      expira_em  timestamptz NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ${T("erros_2fa")} (
      user_id   text NOT NULL,
      criado_em timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS ${prefixo.replace(/\W/g, "_")}erros_2fa_idx ON ${T("erros_2fa")} (user_id, criado_em);`;

  const cadastrado = async (c, userId) =>
    (await c.query(`SELECT 1 FROM ${T("duas_etapas")} WHERE user_id = $1 AND ativo_em IS NOT NULL`, [String(userId)])).rowCount > 0;
  /** Admin que precisa do código para ter sessão. */
  const cobrado = (admin, jaCadastrado) => !!admin && modo !== "desligada" && (!!jaCadastrado || modo === "obrigatoria");

  async function novaEtapa(c, userId, tipo) {
    const token = randomBytes(32).toString("base64url");
    await c.query(`DELETE FROM ${T("etapas_pendentes")} WHERE expira_em < now()`);
    await c.query(`INSERT INTO ${T("etapas_pendentes")} (token_hash, user_id, tipo, expira_em) VALUES ($1, $2, $3, now() + interval '10 minutes')`,
      [sha(token), String(userId), tipo]);
    return token;
  }
  /** Etapa aberta por este navegador depois da senha certa, travada até o fim da transação. */
  async function lerEtapa(c, token, tipo) {
    if (!token || String(token).length > 100) return null;
    return (await c.query(`SELECT token_hash, user_id FROM ${T("etapas_pendentes")}
      WHERE token_hash = $1 AND tipo = $2 AND expira_em > now() AND tentativas < 5 FOR UPDATE`, [sha(String(token)), tipo])).rows[0] ?? null;
  }
  const errouEtapa = (c, e) => c.query(`UPDATE ${T("etapas_pendentes")} SET tentativas = tentativas + 1 WHERE token_hash = $1`, [e.token_hash]);
  const fecharEtapa = (c, e) => c.query(`DELETE FROM ${T("etapas_pendentes")} WHERE token_hash = $1`, [e.token_hash]);
  /** Senha nova, ativação ou cadastro zerado: etapas abertas da pessoa deixam de valer. */
  const limparEtapas = (c, userId) => c.query(`DELETE FROM ${T("etapas_pendentes")} WHERE user_id = $1`, [String(userId)]);

  /** Trava a pessoa (pedidos ao mesmo tempo não passam do limite) e devolve o cadastro dela. */
  async function travar(c, userId) {
    await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`2fa:${userId}`]);
    return (await c.query(`SELECT segredo, segredo_novo, novo_de, ativo_em, ultimo_passo FROM ${T("duas_etapas")} WHERE user_id = $1`, [String(userId)])).rows[0] ?? null;
  }
  /** Confere e conta o erro: 10 em 15 min ou 30 em 24 h travam o autenticador (o código de reserva continua valendo). */
  async function conferir(c, userId, cifrado, codigo, ultimo) {
    const n = (await c.query(`SELECT count(*) FILTER (WHERE criado_em > now() - interval '15 minutes')::int AS curto, count(*)::int AS longo
      FROM ${T("erros_2fa")} WHERE user_id = $1 AND criado_em > now() - interval '24 hours'`, [String(userId)])).rows[0];
    if (n.curto >= 10 || n.longo >= 30) throw new ErroDuasEtapas(429, "Muitos códigos errados. Use um código de reserva ou tente mais tarde.");
    const passo = conferirTotp(decifrar(cifrado, userId), codigo, ultimo);
    if (passo === null) await c.query(`INSERT INTO ${T("erros_2fa")} (user_id) VALUES ($1)`, [String(userId)]);
    return passo;
  }
  const usarReserva = async (c, userId, codigo) => (await c.query(
    `UPDATE ${T("codigos_reserva")} SET usado_em = now() WHERE user_id = $1 AND codigo_hash = $2 AND usado_em IS NULL`,
    [String(userId), hashReserva(userId, codigo)])).rowCount === 1;
  async function usarAutenticador(c, userId, codigo) {
    const d = await travar(c, userId);
    if (!d?.ativo_em) return false;
    const passo = await conferir(c, userId, d.segredo, codigo, d.ultimo_passo);
    if (passo === null) return false;
    await c.query(`UPDATE ${T("duas_etapas")} SET ultimo_passo = $2 WHERE user_id = $1`, [String(userId), passo]);
    return true;
  }
  /** 6 números: autenticador. Qualquer outra coisa: código de reserva. */
  function segundaEtapa(c, userId, codigo) {
    const v = limparCodigo(codigo);
    if (!v) return false;
    return /^\d{6}$/.test(v) ? usarAutenticador(c, userId, v) : usarReserva(c, userId, v);
  }
  async function gerarReserva(c, userId) {
    const lista = Array.from({ length: 8 }, novaReserva);
    await c.query(`DELETE FROM ${T("codigos_reserva")} WHERE user_id = $1`, [String(userId)]);
    await c.query(`INSERT INTO ${T("codigos_reserva")} (user_id, codigo_hash) SELECT $1, unnest($2::text[])`, [String(userId), lista.map((x) => hashReserva(userId, x))]);
    return lista.map((x) => `${x.slice(0, 5)}-${x.slice(5)}`);
  }

  /**
   * Começa o cadastro. de = hash da etapa "cadastrar" (logo depois da senha) ou null (pelo Perfil, com a senha já conferida).
   * Já cadastrado: pelo Perfil pede o código atual (ou de reserva); em "desligada" a senha basta (saída de quem perdeu tudo).
   * Devolve { endereco, chave, svg } ou null (código atual errado).
   */
  async function iniciar(c, userId, conta, { de = null, codigoAtual } = {}) {
    const d = await travar(c, userId);
    if (d?.ativo_em) {
      if (de) throw new ErroDuasEtapas(400, ENTRE_DE_NOVO); // cadastrou por outro aparelho enquanto isto estava aberto
      if (modo !== "desligada" && !(await segundaEtapa(c, userId, codigoAtual))) return null;
    }
    let segredo;
    // a página recarregou no meio (ida ao autenticador): mesma etapa, mesmo QR
    if (de && d?.segredo_novo && d.novo_de === de) segredo = decifrar(d.segredo_novo, userId);
    else {
      segredo = randomBytes(20);
      await c.query(`INSERT INTO ${T("duas_etapas")} (user_id, segredo_novo, novo_de) VALUES ($1, $2, $3)
        ON CONFLICT (user_id) DO UPDATE SET segredo_novo = excluded.segredo_novo, novo_de = excluded.novo_de`, [String(userId), cifrar(segredo, userId), de]);
    }
    const endereco = `otpauth://totp/${encodeURIComponent(`${emissor}:${conta}`)}?secret=${base32(segredo)}&issuer=${encodeURIComponent(emissor)}`;
    return { endereco, chave: base32(segredo), svg: renderSVG(endereco, { border: 2 }) };
  }
  /** Confere o primeiro código e ativa. Devolve os 8 códigos de reserva (mostrados uma vez) ou null. Quem chama cria a sessão nova. */
  async function ativar(c, userId, de, codigo) {
    const d = await travar(c, userId);
    if (!d?.segredo_novo || d.novo_de !== de || (de && d.ativo_em)) throw new ErroDuasEtapas(400, ENTRE_DE_NOVO);
    const passo = await conferir(c, userId, d.segredo_novo, limparCodigo(codigo), 0);
    if (passo === null) return null;
    await c.query(`UPDATE ${T("duas_etapas")} SET segredo = segredo_novo, segredo_novo = NULL, novo_de = NULL, ativo_em = now(), ultimo_passo = $2 WHERE user_id = $1`,
      [String(userId), passo]);
    await limparEtapas(c, userId);
    return gerarReserva(c, userId);
  }
  /** O Master apaga o cadastro de outro admin (perdeu o celular e os códigos de reserva). */
  async function zerar(c, userId) {
    await c.query(`DELETE FROM ${T("duas_etapas")} WHERE user_id = $1`, [String(userId)]);
    await c.query(`DELETE FROM ${T("codigos_reserva")} WHERE user_id = $1`, [String(userId)]);
    await limparEtapas(c, userId);
  }
  async function resumo(c, userId) {
    const ativo = await cadastrado(c, userId);
    const reserva = (await c.query(`SELECT count(*)::int AS n FROM ${T("codigos_reserva")} WHERE user_id = $1 AND usado_em IS NULL`, [String(userId)])).rows[0].n;
    return { ativo, reserva, modo };
  }
  const cadastrados = async (c) => (await c.query(`SELECT user_id FROM ${T("duas_etapas")} WHERE ativo_em IS NOT NULL`)).rows.map((r) => r.user_id);

  return { modo, ddl, cadastrado, cobrado, novaEtapa, lerEtapa, errouEtapa, fecharEtapa, limparEtapas, segundaEtapa, iniciar, ativar, zerar, resumo, cadastrados };
}
