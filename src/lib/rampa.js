// Assinatura do Sistema PCD (efcsys-skills → efeitos-site → assinaturas.js): uma rampa de acesso sobe até cobrir
// e continua subindo para dar passagem. Usada na troca do card, na entrada depois do login e na abertura já logado.
const lim = (t) => (t < 0 ? 0 : t > 1 ? 1 : t)
const suave = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2)
const f = (n) => +n.toFixed(2)

export function rampa(p, saindo) {
  const e = 145 * suave(lim(p)), a = 145 - e, b = 101 - e
  return saindo ? `polygon(-1% -1%,101% -1%,101% ${f(b)}%,-1% ${f(a)}%)` : `polygon(-1% ${f(a)}%,101% ${f(b)}%,101% 146%,-1% 146%)`
}

export const CORES_RAMPA = { corpo: '#1e0b3f', borda: '#a27bff' }
