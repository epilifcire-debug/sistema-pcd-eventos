# Mapa de dados — Sistema PCD Eventos (LGPD)

Atualizado na v2.8.0 (29/12/2026). Orientação técnica, não parecer jurídico: por ter dado sensível (deficiência, CID, laudo),
vale revisar com advogado. **Controlador:** [a preencher pela Point do Ingresso / Augustus Produções]. **Operador:** EFCsys (desenvolvimento e hospedagem).

| Dado | Para quê | Base legal | Quem vê | Vai para onde | Apaga quando |
|---|---|---|---|---|---|
| Nome, CPF | identificar a pessoa PCD e o acompanhante no credenciamento e na entrada | art. 11, II, b (obrigação legal de acessibilidade) / execução do serviço do evento [confirmar com o controlador] | equipe e admin; portaria vê nome e CPF mascarado (***.456.789-**) | banco na Shard Cloud | exclusão do cadastro ou pedido do titular |
| Telefone, e-mail | contato e avisos do evento | execução do serviço | equipe e admin | banco na Shard Cloud; WhatsApp pelo bot da Agenda quando "avisar no WhatsApp" está ligado (o admin pode ligar para todos com telefone; confirmar a base com o controlador) | exclusão do cadastro ou pedido do titular |
| Tipo de deficiência, CID | conferir o direito ao acesso PCD | art. 11 (dado sensível) [confirmar base com o controlador] | equipe e admin; **portaria não vê** | banco na Shard Cloud | **prazo a decidir pelo controlador**; hoje fica até a exclusão do cadastro (o cadastro é reaproveitado em eventos seguintes). A skill sugere poucos dias depois do evento |
| Laudo e fotos de documento | comprovar o direito ao acesso PCD | art. 11 (dado sensível) | equipe e admin; **portaria não abre** | Google Drive da conta da equipe (`Documentos PcD / <nome>`), servidores fora do Brasil | **prazo a decidir pelo controlador**; a exclusão do cadastro apaga a pasta no Drive |
| Foto de rosto (perfil) | reconhecer a pessoa na entrada pela foto (conferência humana, sem reconhecimento facial automático) | execução do serviço | equipe, admin e portaria | banco na Shard Cloud; aparelho da portaria (pacote offline) | exclusão do cadastro; no aparelho, ao sair ou 1 dia depois do evento |
| Nome e CPF do acompanhante | entrada do acompanhante | execução do serviço | equipe e admin; portaria vê o nome | banco na Shard Cloud | junto com o cadastro |
| Observações | detalhes de atendimento | execução do serviço | equipe e admin | banco na Shard Cloud | junto com o cadastro |
| Inscrições, conferência, retirada de abadá | controle de entrada por evento | execução do serviço | equipe, admin e portaria do evento | banco; aparelho da portaria (pacote offline) | inscrições de eventos passados são canceladas sozinhas; pacote no aparelho sai 1 dia depois do evento |
| Contas da equipe (nome, login, e-mail, WhatsApp, senha cifrada, duas etapas cifradas) | acesso ao sistema | execução do serviço | admin | banco na Shard Cloud; WhatsApp pelo bot da Agenda (código de 6 números) | exclusão da conta pelo admin |
| Código de senha (6 números) | criar ou recuperar a senha | execução do serviço | ninguém (guardado cifrado) | bot da Agenda (WhatsApp) | vale 10 min, uma vez |
| Sessão (cookie) | manter o login | execução do serviço | — | navegador | ao sair ou vencer |

## Pacote offline da portaria
Guarda só id, nome, CPF mascarado, os 6 dígitos do meio do CPF (para a busca), foto e acompanhante. A equipe guarda os 11 dígitos do CPF.
Nada de CID, deficiência, telefone, e-mail ou observações no aparelho. Sair do app apaga tudo; pacotes antigos foram enxugados na v2.8.0.

## Serviços externos
- **Shard Cloud** (hospedagem e banco PostgreSQL) — [confirmar o país dos servidores].
- **Google Drive** (documentos) — Google, servidores fora do Brasil (transferência internacional).
- **WhatsApp** pelo bot da Agenda Point, na própria Shard (código de senha e avisos do evento).

## Quem apaga
O Admin Master atende os pedidos de acesso, correção e exclusão e faz a exclusão no sistema (Eric, 29/12/2026).

## Pendências com o controlador
1. Nome, CNPJ e contato do controlador e do encarregado (DPO) na página `/privacidade`.
2. Base legal do CID e do laudo.
3. Prazo para apagar laudo e CID depois do evento.
4. Canal para o titular pedir acesso, correção e exclusão (quem atende é o Admin Master).
