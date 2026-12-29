// Ajudantes de teste de API: sobe o servidor do app, guarda cookies por "aparelho" e gera códigos TOTP.
import { spawn } from "node:child_process";
import { codigoTotp } from "../server/duasEtapas.mjs";

export function base32dec(s) {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let bits = 0, v = 0; const out = [];
  for (const ch of s.replace(/\s/g, "")) { v = (v << 5) | A.indexOf(ch); bits += 5; if (bits >= 8) { bits -= 8; out.push((v >> bits) & 255); } }
  return Buffer.from(out);
}
/** Código do passo atual + desvio (o mesmo passo não vale duas vezes: use desvio -1/+1 para o segundo). */
export const totp = (chave, desvio = 0) => codigoTotp(base32dec(chave), Math.floor(Date.now() / 30000) + desvio);

export async function subir(cmd, args, { cwd, env, porta, saude = "/health" }) {
  const p = spawn(cmd, args, { cwd, env: { ...process.env, ...env, PORT: String(porta) }, stdio: ["ignore", "pipe", "pipe"] });
  let log = ""; p.stdout.on("data", (d) => (log += d)); p.stderr.on("data", (d) => (log += d));
  for (let i = 0; i < 120; i++) {
    if (p.exitCode !== null) throw new Error("servidor saiu:\n" + log);
    try { const r = await fetch(`http://127.0.0.1:${porta}${saude}`); if (r.status < 500) return { p, log: () => log, parar: () => new Promise((ok) => { p.once("exit", ok); p.kill(); }) }; } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  p.kill(); throw new Error("servidor não subiu:\n" + log);
}

/** Um navegador: guarda os cookies entre pedidos. */
export function aparelho(base) {
  const jar = new Map();
  return {
    jar,
    async req(metodo, caminho, corpo, extra = {}) {
      const r = await fetch(base + caminho, {
        method: metodo, redirect: "manual",
        headers: { ...(corpo !== undefined ? { "content-type": "application/json" } : {}), cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "), ...extra },
        body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
      });
      for (const c of r.headers.getSetCookie()) { const [kv] = c.split(";"); const i = kv.indexOf("="); const k = kv.slice(0, i), v = kv.slice(i + 1); if (!v || /Max-Age=0\b/i.test(c)) jar.delete(k); else jar.set(k, v); }
      const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
      return { status: r.status, j };
    },
  };
}
