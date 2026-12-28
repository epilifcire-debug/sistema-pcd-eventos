# Sistema PCD Eventos

Cadastro de PCD, inscrição em eventos, conferência (check-in) com horário, retirada de abadá, relatórios, banco de fotos, Google Drive dos documentos e gestão de usuários. PWA instalável, funciona offline na portaria.

**Versão 2** · React + Vite (PWA) servido por um servidor Node/Express próprio, com banco **PostgreSQL da Shard Cloud** (schema `sistemapcd` dentro do banco `efcsys`). Sem Supabase.

```
server.mjs                    → servidor: entrega o app e a API (/api/...)
server/schema.sql             → banco completo (roda sozinho no primeiro boot, pode repetir)
server/db.mjs                 → conexão com o Postgres
server/drive.mjs              → envio dos documentos para o Google Drive
src/                          → app React
.shardcloud                   → configuração da Aplicação na Shard Cloud
.env.example                  → variáveis que vão no painel da Shard
dist/                         → app já montado (vai no repositório; a Shard não monta nada)
```

## Aviso no WhatsApp do PCD (v2.1.0)
No cadastro há a chave **Avisar pelo WhatsApp** (desligada por padrão; só liga com telefone preenchido). Com ela ligada, o bot da Agenda Point (repo `bot-agenda-point`, v0.3.0+) manda no WhatsApp da pessoa, pelo número da loja, cada evento marcado para ela: cadastro novo diz que o cadastro foi realizado e a solicitação feita; cadastro que já existia diz que a solicitação de gratuidade foi recebida e que o cadastro já estava feito. O bot só lê o banco (`pessoas.avisar_whatsapp`, nome, telefone e o evento, com o horário de `eventos.hora`).

Em **Configurações** (só admin) há o botão *Ligar aviso de todos com telefone*, que mostra quantos cadastros serão ligados antes de confirmar (v2.2.0). O cadastro de evento tem o campo **Horário**, que aparece no lembrete do dia do evento.

## Publicar na Shard Cloud
1. A Aplicação é criada a partir deste repositório; o `.shardcloud` define Node, 512 MB e o subdomínio; o domínio é sistemapcd.efcsys.com (CNAME shardweb.app na Hostinger).
2. **A Shard não monta o app (v2.6.0):** o `dist/` vai no repositório e o comando de início é `node --max-semi-space-size=2 server.mjs`. O `.npmrc` (`omit=dev`) faz a Shard instalar só os 5 pacotes do servidor (express, cookie-parser, jsonwebtoken, bcryptjs, pg). Montar na subida chegava a 477 MB de 512.
3. **Quem muda o código** roda `npm ci --include=dev`, `npm run build` e commita o `dist/` junto. O GitHub confere (CI) se o `dist/` está em dia; o servidor avisa no log se o `dist/versao.txt` for de outra versão.
4. Cadastre no painel as variáveis do `.env.example`. `JWT_SECRET` precisa ter 32 caracteres ou mais.
5. No primeiro boot o servidor cria o schema e, se ainda não houver admin, cria o Admin Master com `MASTER_LOGIN` e `MASTER_SENHA`.
6. Conferir: `https://sistemapcd.efcsys.com/health` (ou `/api/saude`) responde `{"ok":true,"versao":"2.x.x"}` e a versão aparece na tela de login.

## Memória (v2.6.0)
- Fotos e imagens são lidas do banco em pedaços de 256 KB, por 2 conexões próprias, com ETag (o navegador que já tem a foto recebe 304 sem ler o banco).
- Em **Configurações → Geral**, o admin vê **Fotos pesadas** (acima de 400 KB, vindas do Base44 sem reduzir) e pode reduzi-las no navegador com a mesma regra das fotos novas (1200 px; imagem de evento 1600 px). A original não fica guardada: baixe o ZIP antes se quiser cópia.
- **Listas de 20 em 20 (v2.6.1):** Cadastros, Conferência, Banco de dados e Inscritos do evento mostram 20 pessoas e só baixam as fotos dessas 20; ao rolar até o fim entram mais 20 (ou no botão Carregar mais). Relatórios e Impressão mostram tudo, porque vão para o papel.
- Na atualização, o servidor termina os pedidos em andamento antes de sair (até 10 s).

## Google Drive
Use o mesmo cliente OAuth do Google Cloud. Em **URIs de redirecionamento autorizados** precisa estar `https://SEU_ENDERECO/api/drive/retorno` (shardweb.app e o domínio próprio). Coloque `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` no painel. A ligação com a pasta já vem do Supabase na importação; se precisar, reconecte em Configurações.

## Desenvolvimento
```bash
npm ci --include=dev
npm run build && node --env-file=.env server.mjs   # app + API na porta do .env
npm run dev                                       # Vite com proxy /api → localhost:3000
```

## Perfis
- **Admin**: tudo, inclusive usuários e configurações.
- **Equipe**: cadastros, eventos, conferência e relatórios.
- **Portaria** (leitor): só a conferência, com dados mínimos da pessoa; troca a senha provisória no primeiro acesso.

## Segurança e LGPD (v2.3.0)
- **Senha provisória:** cada conta nova ou senha redefinida recebe uma senha aleatória, mostrada uma vez a quem criou ou redefiniu. Ela vale 48 horas; depois disso o login recusa e é preciso redefinir de novo. Contas que ainda estavam com a senha antiga de redefinição ficam bloqueadas até o admin redefinir.
- **Tentativas de login:** 8 erros em 15 minutos por aparelho, ou 20 no mesmo login vindos de qualquer lugar, bloqueiam por 15 minutos. O servidor só confia no endereço informado pelo proxy da Shard.
- **Equipe x Admin:** só admin restaura backup, cria contas da equipe e muda o perfil de alguém para Equipe ou Admin. A Equipe cria e cuida só das contas da portaria.
- **Excluir cadastro:** apaga foto e documentos do sistema e manda a pasta da pessoa no Google Drive para a lixeira.
- **Senha provisória de 6 números (v2.5.1):** quando aparece na tela (conta sem WhatsApp ou envio que falhou), a senha provisória é só 6 números aleatórios, como o código do WhatsApp. Continua valendo 48 horas e é trocada no primeiro acesso; o limite de tentativas de login segue igual.
- **Código automático ao criar ou redefinir usuário (v2.5.0):** em Usuários, ao criar uma conta ou tocar em *Redefinir senha*, se a pessoa tem WhatsApp cadastrado o sistema manda sozinho o código de 6 números pelo bot da loja; a pessoa entra em *Criar ou recuperar senha*, digita o usuário, toca em *Já recebi o código* e cria a senha. A senha provisória só aparece na tela quando não há WhatsApp ou quando o envio falha (com o motivo).
- **Telefone no padrão (v2.4.1):** todo telefone aparece e é digitado como (00)00000-0000 (fixo: (00)0000-0000), no cadastro, na lista, na impressão e no WhatsApp dos usuários. Números antigos com espaço ou com 55 na frente aparecem no mesmo padrão; o bot continua lendo só os números.
- **Criar ou recuperar senha (v2.4.0):** na tela de login, *Criar ou recuperar senha* manda um código de 6 números para o WhatsApp cadastrado na conta (campo WhatsApp em Usuários), pelo bot da Agenda. O código vale 10 minutos, serve uma vez e aceita 5 erros; com ele a pessoa cria a senha e já entra. Nenhuma senha passa pelo WhatsApp, e no banco fica só o HMAC do código. Limites: 3 códigos por hora por login e 10 por aparelho. A resposta é a mesma exista ou não a conta. Variáveis: `BOT_URL` e `BOT_INTEGRACAO_TOKEN` (igual ao `PCD_INTEGRACAO_TOKEN` do bot, v0.7.0+).
- **Login (v2.4.0):** cada conta tem um usuário (obrigatório) e um e-mail opcional, sem confirmação; dá para entrar com qualquer um dos dois.
- **Celulares da portaria:** a lista offline de um evento sai do aparelho sozinha dois dias depois da data do evento (se não houver conferência esperando envio), e tudo sai ao sair da conta.

by: efcsys · https://www.efcsys.com
