// Transição "virar" (efcsys-skills → efeitos-site, ideia do flip-invite-ticket do Originkit),
// aplicada na TELA INTEIRA: o login gira até ficar de lado e o painel termina o giro.
const P = 'perspective(1800px)'
const reduzido = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export function virarSaida(el) {
  if (!el || reduzido()) return Promise.resolve()
  document.documentElement.style.background = '#1b0b33' // fundo visível enquanto a tela está de lado
  document.body.style.overflow = 'hidden'
  return el.animate(
    [{ transform: `${P} rotateY(0)` }, { transform: `${P} rotateY(90deg)` }],
    { duration: 450, easing: 'cubic-bezier(.55,0,.75,.2)', fill: 'forwards' },
  ).finished
}

export async function virarEntrada(el) {
  if (el && !reduzido()) {
    await el.animate(
      [{ transform: `${P} rotateY(-90deg)` }, { transform: `${P} rotateY(0)` }],
      { duration: 550, easing: 'cubic-bezier(.25,.8,.45,1)' },
    ).finished.catch(() => {})
  }
  document.documentElement.style.background = ''
  document.body.style.overflow = ''
}
