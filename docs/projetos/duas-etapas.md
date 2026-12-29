# Duas etapas (Google Authenticator) para os administradores
Status: programado e testado na branch `duas-etapas` (29/12/2026). Não publicar antes de 30/12 (Pré-Réveillon em 29/12). Depois: publicar, o Eric cadastrar o celular e ligar `obrigatoria`.

## Problema e objetivo
Regra do Eric (28/12/2026): Admin e Admin Master entram só com senha **e** código do Google Authenticator. No Sistema PCD o papel de administração é `admin` (o Admin Master é o primeiro admin). Equipe (`user`) e portaria (`leitor`) não mudam. Mesmo modelo do Técnica Gestão (piloto).

## Como funciona
`DUAS_ETAPAS`: `opcional` (padrão), `obrigatoria`, `desligada` (emergência).
- `POST /api/login` e `POST /api/codigo/confirmar` (senha nova pelo WhatsApp): senha certa de admin cobrado não cria sessão; abre a etapa (cookie `pcd_etapa`, 10 min, só em `/api`) e responde `{ etapa: 'codigo' | 'cadastrar' }`. Recuperar a senha pelo WhatsApp não pula o autenticador.
- `GET /api/etapa`, `POST /api/etapa/confirmar`, `POST /api/duas-etapas/iniciar`, `POST /api/duas-etapas/ativar`, `GET /api/duas-etapas` (admin) e a ação `reset_2fa` em `POST /api/usuarios` (admin, para outro admin).
- A sessão (JWT) leva `d: 1` quando nasceu com a segunda etapa; `quem()` (caminho de toda rota) recusa a sessão de admin cobrado sem ele. Trocar a senha mantém o `d` da sessão atual.
- Ativar soma 1 em `sessao_ver`: os outros aparelhos saem e quem ativou entra com sessão nova.
- Telas: código nas 6 caixas animadas (o mesmo `CodigoOtp` do código do WhatsApp) com "usar código de reserva", cadastro com QR, "Abrir no autenticador" e chave para copiar; cartão em Configurações; etiqueta e botão "Zerar duas etapas" em Usuários.

## Regras
Iguais ao Técnica: TOTP SHA-1/6 números/30 s com um passo de tolerância e sem repetir passo; 5 erros matam a etapa; 10 erros em 15 min ou 30 em 24 h travam o autenticador (a reserva continua valendo); 8 códigos de reserva de uso único (só o hash no banco); segredo cifrado (AES-256-GCM) com o `JWT_SECRET`; trocar de celular pede senha e código atual; ninguém zera o próprio cadastro.

## Dados
Tabelas `duas_etapas`, `codigos_reserva`, `etapas_pendentes` e `erros_2fa` no schema do app, criadas ao subir por `server/duasEtapas.mjs`. Nada é apagado. Pacote novo: `uqr` (desenha o QR no servidor, sem dependências).

## Riscos e como voltar atrás
- Perdeu celular e reserva: outro admin zera em Usuários. Admin único: `DUAS_ETAPAS=desligada`, entrar, cadastrar de novo em Configurações e voltar a variável.
- Trocar o `JWT_SECRET` apaga os cadastros (e derruba as sessões, como já acontecia).
- Voltar ao deploy anterior é seguro: as tabelas novas ficam sem uso.

## Testes
`TESTE_DB=... node --test tests/duasEtapas.test.mjs tests/duasEtapas.api.test.mjs` (vetores da RFC 6238, regras no banco e a API nos três modos); `npm run teste:offline` continua passando.
