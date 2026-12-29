// node --test tests/duasEtapas.test.mjs  (precisa de TESTE_DB=postgres://... num banco de teste)
import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { codigoTotp, conferirTotp, criarDuasEtapas, lerModo, ErroDuasEtapas } from "../server/duasEtapas.mjs";

test("vetores da RFC 6238 (SHA-1, 8 dígitos cortados para 6)", () => {
  const s = Buffer.from("12345678901234567890");
  // RFC: T=59 → 94287082, T=1111111109 → 07081804, T=2000000000 → 69279037 (últimos 6 dígitos)
  assert.equal(codigoTotp(s, Math.floor(59 / 30)), "287082");
  assert.equal(codigoTotp(s, Math.floor(1111111109 / 30)), "081804");
  assert.equal(codigoTotp(s, Math.floor(2000000000 / 30)), "279037");
});
test("tolerância de um passo e passo repetido", () => {
  const s = Buffer.from("12345678901234567890"), agora = 1111111109_000, p = Math.floor(1111111109 / 30);
  assert.equal(conferirTotp(s, codigoTotp(s, p - 1), 0, agora), p - 1);
  assert.equal(conferirTotp(s, codigoTotp(s, p + 1), 0, agora), p + 1);
  assert.equal(conferirTotp(s, codigoTotp(s, p - 2), 0, agora), null);
  assert.equal(conferirTotp(s, codigoTotp(s, p), p, agora), null);
});
test("modo", () => {
  assert.equal(lerModo(undefined), "opcional");
  assert.equal(lerModo(" Obrigatoria "), "obrigatoria");
  assert.throws(() => lerModo("sim"));
});

const url = process.env.TESTE_DB;
test("fluxo no banco", { skip: !url }, async () => {
  const pool = new pg.Pool({ connectionString: url });
  const tx = async (fn) => { const c = await pool.connect(); try { await c.query("BEGIN"); const r = await fn(c); await c.query("COMMIT"); return r; } catch (e) { await c.query("ROLLBACK"); throw e; } finally { c.release(); } };
  await pool.query("DROP SCHEMA IF EXISTS t2fa CASCADE; CREATE SCHEMA t2fa");
  const d = criarDuasEtapas({ prefixo: "t2fa.", segredoApp: "x".repeat(32), emissor: "Teste", modo: "opcional" });
  await pool.query(d.ddl);
  await pool.query(d.ddl); // idempotente
  const uid = "u1";
  assert.equal(d.cobrado(true, false), false);
  assert.equal(d.cobrado(false, true), false);
  assert.equal(d.cobrado(true, true), true);

  // cadastro depois da senha (etapa "cadastrar")
  const tok = await tx((c) => d.novaEtapa(c, uid, "cadastrar"));
  const e = await tx((c) => d.lerEtapa(c, tok, "cadastrar"));
  assert.ok(e);
  assert.equal(await tx((c) => d.lerEtapa(c, tok, "codigo")), null);
  const q1 = await tx((c) => d.iniciar(c, uid, "eric", { de: e.token_hash }));
  const q2 = await tx((c) => d.iniciar(c, uid, "eric", { de: e.token_hash }));
  assert.equal(q1.chave, q2.chave, "recarregar no meio mostra o mesmo QR");
  assert.match(q1.svg, /^<svg/);
  const segredo = base32dec(q1.chave);
  const agora = () => codigoTotp(segredo, Math.floor(Date.now() / 30000));
  assert.equal(await tx((c) => d.ativar(c, uid, e.token_hash, "000000")), null);
  const reserva = await tx((c) => d.ativar(c, uid, e.token_hash, agora()));
  assert.equal(reserva.length, 8);
  assert.equal(await tx((c) => d.lerEtapa(c, tok, "cadastrar")), null, "ativar fecha as etapas abertas");
  assert.ok(await tx((c) => d.cadastrado(c, uid)));

  // o mesmo código não vale duas vezes
  assert.equal(await tx((c) => d.segundaEtapa(c, uid, agora())), false);
  // reserva vale uma vez, com ou sem traço e minúsculas
  assert.equal(await tx((c) => d.segundaEtapa(c, uid, reserva[0].toLowerCase())), true);
  assert.equal(await tx((c) => d.segundaEtapa(c, uid, reserva[0])), false);
  assert.deepEqual(await tx((c) => d.resumo(c, uid)), { ativo: true, reserva: 7, modo: "opcional" });

  // etapa "cadastrar" antiga não troca um cadastro já feito
  const tok2 = await tx((c) => d.novaEtapa(c, uid, "cadastrar"));
  const e2 = await tx((c) => d.lerEtapa(c, tok2, "cadastrar"));
  await assert.rejects(tx((c) => d.iniciar(c, uid, "eric", { de: e2.token_hash })), ErroDuasEtapas);
  // pelo Perfil: sem o código atual não troca
  assert.equal(await tx((c) => d.iniciar(c, uid, "eric", { codigoAtual: "123456" })), null);
  assert.ok(await tx((c) => d.iniciar(c, uid, "eric", { codigoAtual: reserva[1] })));

  // 5 erros matam a etapa
  const tok3 = await tx((c) => d.novaEtapa(c, uid, "codigo"));
  for (let i = 0; i < 5; i++) await tx(async (c) => d.errouEtapa(c, await d.lerEtapa(c, tok3, "codigo")));
  assert.equal(await tx((c) => d.lerEtapa(c, tok3, "codigo")), null);

  // 10 erros do autenticador travam; a reserva continua valendo
  for (let i = 0; i < 10; i++) await tx((c) => d.segundaEtapa(c, uid, "111111")).catch(() => {});
  await assert.rejects(tx((c) => d.segundaEtapa(c, uid, agora())), /Muitos códigos/);
  assert.equal(await tx((c) => d.segundaEtapa(c, uid, reserva[2])), true);

  // dois pedidos ao mesmo tempo com a mesma reserva: só um passa
  const r = await Promise.all([tx((c) => d.segundaEtapa(c, uid, reserva[3])), tx((c) => d.segundaEtapa(c, uid, reserva[3]))]);
  assert.deepEqual(r.sort(), [false, true]);

  await tx((c) => d.zerar(c, uid));
  assert.equal(await tx((c) => d.cadastrado(c, uid)), false);

  // modo desligada: perfil troca só com a senha
  const off = criarDuasEtapas({ prefixo: "t2fa.", segredoApp: "x".repeat(32), emissor: "Teste", modo: "desligada" });
  assert.equal(off.cobrado(true, true), false);
  await pool.end();
});

function base32dec(s) {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let bits = 0, v = 0; const out = [];
  for (const ch of s) { v = (v << 5) | A.indexOf(ch); bits += 5; if (bits >= 8) { bits -= 8; out.push((v >> bits) & 255); } }
  return Buffer.from(out);
}
