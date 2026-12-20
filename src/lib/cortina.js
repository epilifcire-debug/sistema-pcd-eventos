// Cortina do Sistema PCD: duas folhas em tinta fecham do lado de fora para o centro,
// a serrilha de ingresso se desenha na emenda, o selo aparece, a tela troca por baixo
// e as folhas abrem de novo já no painel. Sem dependência, só Web Animations.
//   await cortinaTela(() => irParaOPainel())   // onMeio pode devolver uma Promise

const TINTA = '#1e0b3f'
const VIOLETA = '#a27bff'
const FECHA = 'cubic-bezier(.76,0,.24,1)'
const ABRE = 'cubic-bezier(.65,0,.15,1)'

function el(tag, css, pai) {
  const e = document.createElement(tag)
  e.style.cssText = css
  if (pai) pai.appendChild(e)
  return e
}

function folha(tela, lado) {
  const esquerda = lado === 'esq'
  const f = el('div', `position:absolute;top:0;bottom:0;${esquerda ? 'left:0' : 'right:0'};width:50.5%;background:${TINTA};
    transform:translateX(${esquerda ? '-101%' : '101%'});will-change:transform;
    box-shadow:${esquerda ? '18px' : '-18px'} 0 40px rgba(14,4,32,.45)`, tela)
  // vincos verticais: linhas finas que dão o caimento de tecido
  for (let i = 1; i <= 5; i++) {
    el('div', `position:absolute;top:0;bottom:0;${esquerda ? 'left' : 'right'}:${i * 16}%;width:1px;background:rgba(255,255,255,${0.035 + i * 0.006})`, f)
  }
  // filete violeta na borda de dentro
  el('div', `position:absolute;top:0;bottom:0;${esquerda ? 'right:0' : 'left:0'};width:2px;background:${VIOLETA};opacity:.55`, f)
  return f
}

export function cortinaTela(onMeio = () => {}) {
  if (typeof document === 'undefined') return Promise.resolve(onMeio())
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve(onMeio()).then(() => true)

  const tela = el('div', 'position:fixed;inset:0;z-index:2147483000;overflow:hidden;pointer-events:none', document.body)
  tela.setAttribute('aria-hidden', 'true')
  const esq = folha(tela, 'esq')
  const dir = folha(tela, 'dir')

  const fundo = getComputedStyle(document.body).backgroundColor || '#f4f3f7'
  // serrilha de ingresso na emenda + furos de picote em cima e embaixo
  const emenda = el('div', `position:absolute;top:0;bottom:0;left:50%;width:0;border-left:2px dashed rgba(255,255,255,.42);
    transform:translateX(-1px) scaleY(0);transform-origin:top center`, tela)
  const furo = (pos) => el('div', `position:absolute;left:50%;${pos}:-22px;width:44px;height:44px;margin-left:-22px;border-radius:50%;
    background:${fundo};opacity:0;transform:scale(.4)`, tela)
  const furoCima = furo('top')
  const furoBaixo = furo('bottom')

  // selo no centro
  const selo = el('div', `position:absolute;left:50%;top:50%;transform:translate(-50%,-50%) scale(.86);opacity:0;text-align:center;color:#fff;
    font-family:'Big Shoulders Display',system-ui,sans-serif;line-height:1`, tela)
  el('div', 'font-weight:700;font-size:clamp(40px,8vw,72px);letter-spacing:.02em', selo).textContent = 'SISTEMA PCD'
  el('div', `margin-top:10px;font-family:Onest,system-ui,sans-serif;font-weight:500;font-size:13px;letter-spacing:.32em;color:${VIOLETA}`, selo).textContent = 'EVENTOS'

  const anim = (alvo, quadros, ms, easing, atraso = 0) =>
    alvo.animate(quadros, { duration: ms, easing, delay: atraso, fill: 'forwards' }).finished

  const fechar = () => Promise.all([
    anim(esq, [{ transform: 'translateX(-101%)' }, { transform: 'translateX(0)' }], 620, FECHA),
    anim(dir, [{ transform: 'translateX(101%)' }, { transform: 'translateX(0)' }], 620, FECHA),
    anim(emenda, [{ transform: 'translateX(-1px) scaleY(0)' }, { transform: 'translateX(-1px) scaleY(1)' }], 380, 'cubic-bezier(.3,.7,.2,1)', 520),
    anim(furoCima, [{ opacity: 0, transform: 'scale(.4)' }, { opacity: 1, transform: 'scale(1)' }], 260, 'cubic-bezier(.3,1.4,.5,1)', 560),
    anim(furoBaixo, [{ opacity: 0, transform: 'scale(.4)' }, { opacity: 1, transform: 'scale(1)' }], 260, 'cubic-bezier(.3,1.4,.5,1)', 640),
    anim(selo, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(.86)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)' }], 420, 'cubic-bezier(.2,.8,.2,1)', 560),
  ])

  const abrir = () => Promise.all([
    anim(selo, [{ opacity: 1, transform: 'translate(-50%,-50%) scale(1)' }, { opacity: 0, transform: 'translate(-50%,-50%) scale(1.06)' }], 260, 'ease-in'),
    anim(emenda, [{ opacity: 1 }, { opacity: 0 }], 200, 'ease-in'),
    anim(furoCima, [{ opacity: 1 }, { opacity: 0 }], 200, 'ease-in'),
    anim(furoBaixo, [{ opacity: 1 }, { opacity: 0 }], 200, 'ease-in'),
    anim(esq, [{ transform: 'translateX(0)' }, { transform: 'translateX(-101%)' }], 760, ABRE, 180),
    anim(dir, [{ transform: 'translateX(0)' }, { transform: 'translateX(101%)' }], 760, ABRE, 180),
  ])

  const espera = (ms) => new Promise((r) => setTimeout(r, ms))
  return fechar()
    .then(() => Promise.all([Promise.resolve(onMeio()), espera(380)]))
    .then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    .then(abrir)
    .then(() => true)
    .finally(() => tela.remove())
}
