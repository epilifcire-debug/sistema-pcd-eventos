# Sistema PCD v2.8.0 — revisão de padrões, visual e dinamismo

Pedido do Eric (29/12/2026): revisar o PCD contra o EFCsys.md e as skills, como foi feito no Wine v2.0.2, e trazer dinamismo leve.
Base: branch `duas-etapas` (v2.7.0, ainda não publicada). Nada vai ao ar antes de 30/12 (Pré-Réveillon em 29/12) e sem o sim do Eric.
Nível Elefante e Peixinho: **Completo** (o app guarda dado de PCD: deficiência, CID, laudo, CPF). 3 revisores sem memória da conversa.

## O que já estava certo (não mexer)
404 do ingresso (HTML e dentro do app), tela de erro, aviso de versão nova, versão no login e abaixo do "by: efcsys" com link www,
login por usuário ou e-mail, código de 6 números pelo WhatsApp (sem WhatsApp, o admin redefine), logos sem fundo, campos de 16px,
entalhe, `prefers-reduced-motion` global, encerramento calmo, nosniff/frame/referrer, portaria recebe só nome, CPF, foto e acompanhante
e não abre documentos, exclusão apaga foto, documentos e pasta do Drive, listas de 20 em 20, faixa laranja de "sem internet" com a conferência offline.

## Mudanças

### 1. Animação própria: `rampa` (tabela "Quem usa qual" do efeitos-site)
- `src/lib/transicoes-login.js` passa à versão atual da skill (aceita função como tipo e tem `abrirApp`).
- `src/lib/rampa.js`: só a função `rampa` de `assinaturas.js`.
- Troca dentro do card (entrar ↔ recuperar ↔ duas etapas): `rampa` no lugar de `cortina`.
- Entrada depois do login: `transicaoTela(rampa)` em tinta #1e0b3f com filete violeta #a27bff, no lugar da `cortinaTela` (some `cortina.js`).
- Abertura já logado: `#abertura` no começo do `<body>` do `index.html` (modelo `abertura.html`, CSS puro, 300 ms, "Tentar de novo" aos 10 s),
  fundo tinta e logo da Point. `abrirApp(rampa)` quando a moldura do painel está na tela e a primeira carga terminou;
  `abrirApp(rampa, { anima: false })` na tela de login, na troca de senha, na conta sem acesso e na tela de erro.
- Os textos "Carregando…" e "Carregando perfil…" em tela cheia saem: a camada da abertura cobre essa espera.
- Ao publicar: registrar o PCD com `rampa` na tabela do efcsys-skills e tirar a linha da tabela "a trocar".

### 2. Telas
- Aviso de versão nova mostra `v2.8.0 → v2.9.0` (versão nova lida de `/versao.txt` sem cache) e o botão fica em "Atualizando…" sem tela branca.
- Tela de erro ganha "Detalhes para o suporte" recolhido com botão "Copiar detalhes" (mensagem do erro, versão e tela), sem stack aberto.
- Esqueletos (`.sk`, atraso de 150 ms, `aria-busy`, parado com reduzir movimento) nas listas de Cadastros, Conferência e Relatórios
  enquanto a primeira carga não terminou. Nunca mais que 10 s (depois disso vale o estado vazio/erro que já existe).

### 3. Base de celular
- `theme-color` claro (#f4f3f7… topo branco #ffffff) e escuro (#1b1230), atualizado também pelo botão de tema.
- `viewport` com `interactive-widget=resizes-content`.
- Tailwind `future.hoverOnlyWhenSupported` (hover não fica preso depois do toque).
- `:active` em todo botão: `scale(.97)` 100 ms (CSS global em `button, [role=button], a.btn`), parado com reduzir movimento.
- `min-h-screen`/`h-screen` → `min-h-dvh`/`h-dvh`.
- `transition-all` → propriedade declarada; textos de 11px → 12px.
- `touch-action: manipulation` e `user-select: none` só em controles.

### 4. Dados de PCD (LGPD)
- `docs/dados.md`: mapa (dado, para quê, base legal, quem vê, para onde vai, quando apaga). Prazo de laudo/CID: **a decidir pela Point**;
  enquanto não houver decisão, nada é apagado automaticamente (o cadastro é reaproveitado em eventos seguintes).
- `/privacidade` (HTML estático com a identidade do ingresso), escrita a partir do `docs/dados.md`; controlador e contato marcados
  `[a preencher pela Point do Ingresso]`, sem inventar. Lista Shard (Brasil?), Google Drive (fora do Brasil) e WhatsApp pelo bot da Agenda.
- Aviso de uma frase no formulário de cadastro com link para `/privacidade`; link também no rodapé do login.
- Portaria (`leitor`) recebe o CPF mascarado `***.456.789-**` e só os 6 dígitos do meio para a busca (`cpf_meio`), sem `cpf_digitos`.
  A busca da portaria compara: 11 dígitos digitados → confere os 6 do meio; menos de 11 → procura dentro dos 6 do meio.
  Pacotes offline baixados pela portaria seguem o mesmo formato. Equipe e admin continuam vendo o CPF inteiro.

### 5. Servidor
- CSP: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self';
  connect-src 'self'; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://accounts.google.com; object-src 'none'`.
  O script de tema inline do `index.html` vira `/tema.js` (sem `unsafe-inline` em script).
- `/health` e `/api/saude` respondem 503 `{ ok: false }` quando o banco não responde (hoje caem no 500 genérico).
- Limite de tentativas continua em memória (um processo só na Shard; levar para o banco fica para depois, anotado).

### 6. Dinamismo leve (só CSS/transform/opacity, parado com reduzir movimento)
- Conferência: barra "X de Y conferidos" no topo do evento, enchendo com `transform: scaleX` 300 ms a cada marcação.
- Relatórios: números dos cards contando até o total (requestAnimationFrame, `tabular-nums`, ~600 ms; com reduzir movimento, número direto).
- Cadastros: os primeiros 20 entram em cascata (30 ms por item, total ≤ 200 ms), só na primeira carga.
- 404: o canhoto destaca levemente ao abrir (translateX 6px + rotação 1°, 300 ms).

## Versão e prévia
- `package.json` 2.8.0, `dist/` refeito e commitado, testes das duas etapas e `teste:offline` de novo.
- Prévia navegável: página estática com login (troca com rampa), entrada, abertura, conferência com a barra, relatórios contando,
  aviso de versão, 404, erro com detalhes e a página de privacidade, publicada como artefato para o Eric ver no celular.

## Riscos e volta atrás
- CSP pode bloquear algo não previsto: conferir no console da prévia e do app local; volta é tirar o cabeçalho.
- Abertura presa: CSS mostra "Tentar de novo" aos 10 s; `abrirApp` também é chamado na tela de erro.
- CPF mascarado muda o que a portaria vê: busca por CPF inteiro continua achando a pessoa (teste automático).
- Volta: a main não muda até o sim; depois, redeploy do commit anterior na Shard.

## Ajustes depois dos 3 revisores (todos bloquearam; corrigido no plano)
1. **Abertura não espera os dados.** `abrirApp(rampa)` assim que há sessão, perfil e a moldura do painel montada (inclusive sessão offline da portaria).
   A espera dos dados fica com os esqueletos: Cadastros, Conferência, Relatórios, Eventos e Calendário (tudo que vem da mesma carga).
2. **Pacotes offline antigos.** Ao abrir o app, os pacotes já guardados são regravados só com os campos da conferência
   (id, nome, cpf, cpf_digitos ou cpf_meio, foto_path, acompanhante); para a portaria, CPF mascarado, `cpf_meio` e sem `cpf_digitos`.
   Pacotes novos já nascem assim, para qualquer perfil. A busca usa `cpf_meio` quando existir e `cpf_digitos` quando não.
   Celulares da portaria com o JS antigo deixam de achar por CPF (nome continua) até aceitar a atualização: publicar com folga antes do próximo evento.
3. **CSP em modo só relatório** (`Content-Security-Policy-Report-Only`) nesta versão, só nas respostas HTML (`/`, `index.html`, `404.html`, `/privacidade`),
   para não deixar PDF de laudo em branco nem travar a portaria. Bloquear de verdade numa versão seguinte, depois de conferir o console. HSTS de 180 dias sem subdomínios.
   "Tentar de novo" da abertura é link `<a href="/">`, sem script inline.
4. **/privacidade fora do fallback do service worker** (`navigateFallbackDenylist`) e servida por rota própria no servidor.
5. **Imagens de evento de fora**: conferir no banco antes de ativar a CSP de verdade.
6. Contadores partem do valor anterior e duram 300 ms; cascata com `min(i, 6) × 30 ms` só na primeira montagem da lista.
7. `theme-color`: `/tema.js` (síncrono) e o botão de tema trocam o conteúdo das duas tags.
8. Foco no primeiro campo depois de cada troca com `rampa`. `user-select: none` nunca em campo.
9. `/health` com prazo curto na consulta ao banco (2 s); foto para a portaria com `Cache-Control: private, no-store`.
10. Máscara do CPF feita no SQL e segura para CPF com menos de 11 dígitos. Ajuda no campo de busca da portaria: "nome ou CPF".

## Feito na branch (29/12)
- Tudo das seções 1 a 6, com os ajustes dos revisores. Esqueleto mostrado no lugar da tela inteira de dados (menu, topo e abas prontos),
  e não dentro de cada página; os títulos das páginas aparecem junto com os dados.
- Achado nos testes: o servidor caía quando o banco derrubava as conexões (erro solto do `pg`). `server/db.mjs` agora só registra e reconecta.
- Testes: `tests/v280.test.mjs` (CPF mascarado na portaria, equipe com CPF inteiro, busca, pacote enxuto, CSP em relatório, /privacidade,
  versao.txt sem cache, /health 503 com o banco fora), duas etapas e `teste:offline` passando. Sem navegador aqui: telas não vistas rodando.
- Fica para depois: foto da portaria sem cache do navegador, limite de tentativas no banco, CSP bloqueando de verdade.
