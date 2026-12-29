// Tema escolhido no aparelho, antes de pintar a tela (síncrono, fora do bundle para a CSP não precisar de script inline).
// O app abre claro até a pessoa escolher o escuro no botão; a cor do topo (theme-color) segue o tema do app, não o do celular.
(function () {
  var t = null
  try { t = localStorage.getItem('tema') } catch (e) {}
  var escuro = t === 'dark' || t === 'escuro'
  if (escuro) document.documentElement.classList.add('dark')
  var metas = document.querySelectorAll('meta[name="theme-color"]')
  for (var i = 0; i < metas.length; i++) metas[i].setAttribute('content', escuro ? '#1b1230' : '#ffffff')
})()
