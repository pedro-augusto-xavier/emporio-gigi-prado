# LGPD: como o sistema trata dados pessoais

Este documento é um guia técnico e **não substitui orientação jurídica**. A Política de Privacidade
publicada no site precisa ser revisada antes de ir ao ar.

## Dados coletados

| Dado | De quem | Para quê | Base legal (art. 7º) | Quanto tempo |
|---|---|---|---|---|
| Nome, e-mail, senha (hash) | Cliente com conta | Login e identificação | Execução de contrato (V) | Até o pedido de exclusão |
| Telefone | Cliente / visitante | Contato sobre reserva ou entrega | Execução de contrato (V) | Até a exclusão; reservas são anonimizadas |
| Dados da reserva (nome, telefone, observações) | Cliente / visitante | Organizar mesas | Execução de contrato (V) | 1 ano depois do dia da reserva, ou antes se a pessoa pedir; depois fica só o registro anônimo |
| Respostas da conversa com o bot (nome, dia, pessoas) | Quem reserva pelo WhatsApp | Montar a reserva | Execução de contrato (V) | Até a conversa terminar ou expirar (30 minutos) |
| Endereço e itens do pedido | Cliente / visitante | Preparar e entregar o pedido | Execução de contrato (V) | Mantido como registro de venda; dados pessoais anonimizados após exclusão |
| Aceite de marketing | Cliente com conta | Enviar promoções | Consentimento (I) | Revogável a qualquer momento |
| Trilha de auditoria (sem dados pessoais) | Equipe | Prestação de contas | Legítimo interesse (IX) | Indeterminado |

O formulário de reserva não pede mais e-mail. O site anterior pedia, como opcional: reservas antigas podem ter um guardado, e o
passo a passo de exclusão ([PEDIDOS-DE-DADOS.md](PEDIDOS-DE-DADOS.md)) apaga ele junto.

## Direitos do titular (art. 18) → rotas da API

| Direito | Rota |
|---|---|
| Confirmação e acesso | `GET /api/me` |
| Correção | `PATCH /api/me` |
| Portabilidade | `GET /api/me/export` (JSON com conta, consentimentos, reservas e pedidos) |
| Revogação do consentimento | `PUT /api/me/consents` |
| Eliminação | `DELETE /api/me` (pede a senha, anonimiza, cancela reservas futuras e pedidos pendentes; bloqueada enquanto houver pedido em andamento, porque o endereço ainda é necessário para a entrega) |

A API deixa visitantes sem conta consultarem e cancelarem reservas e pedidos pelo **código + telefone**, mas o site não
mostra o código: quem quer mudar ou cancelar chama o restaurante no WhatsApp. Outras solicitações
(por exemplo, apagar os dados de uma reserva feita sem conta) chegam pelo WhatsApp do restaurante e são atendidas com o
passo a passo de [PEDIDOS-DE-DADOS.md](PEDIDOS-DE-DADOS.md).

## Bot do WhatsApp

- **Aceite:** o bot mostra o link da Política de Privacidade e só grava a reserva depois do toque em "Aceito".
  Como no site, o aceite de quem não tem conta é exigido, mas não gera registro próprio.
- **Conversa:** a tabela `whatsapp_conversations` guarda só o passo e as respostas da reserva em andamento. A linha
  é apagada quando a conversa termina. Se a pessoa abandona, ela perde a validade em 30 minutos e é apagada na
  próxima mensagem que o bot receber, de qualquer pessoa, ou quando a API ligar.
- **Identificação:** o telefone de quem escreve e o ID da mensagem (que contém o telefone) são guardados
  embaralhados (HMAC). Exceção: quem não mostra o número no WhatsApp e o compartilha pelo botão fica com ele na
  conversa até ela terminar.
- **IDs das mensagens:** apagados depois de 8 dias. Servem só para não responder duas vezes à mesma mensagem.
- **Logs:** não registram telefone, nome nem conteúdo. Erros do bot registram só o tipo e o código.
- **Com quem os dados são compartilhados:** as mensagens passam pela Meta, dona do WhatsApp. O aviso à dona pelo
  CallMeBot está desligado; se for ligado, ela recebe por ele o telefone do cliente a cada reserva e a cada pedido de ajuda.
- **Comandos da dona:** "hoje" e "amanhã" mostram nomes de clientes, e só respondem aos números de
  `WHATSAPP_OWNER_PHONES`. Se a dona trocar de número, atualize a variável no mesmo dia.

## O que a política do site ainda não diz, porque o site não tem

A política em `apps/web/site/privacidade.html` só descreve o que está ligado. Ao ligar uma destas coisas, devolver o
trecho **antes**, mudar a data da página e a `POLICY_VERSION`, e pedir pra Gigi ler:

- **Bot do WhatsApp** (o bot manda o link da política e pede o aceite, então o trecho tem que estar lá):
  - Em "Quais dados coletamos": "Na reserva pelo WhatsApp: nome, telefone, dia, horário e número de pessoas. As respostas
    que você dá ao atendimento automático valem por 30 minutos e são apagadas depois; só a reserva fica guardada."
  - Em "Para que usamos": "Se você usa nosso atendimento automático no WhatsApp, as mensagens passam pela Meta, a empresa
    dona do WhatsApp. Quando você precisa falar com uma pessoa, seu telefone é enviado à equipe do mesmo jeito."
- **Aviso automático pelo CallMeBot** (a API manda sozinha, assim que `CALLMEBOT_PHONE` e `CALLMEBOT_APIKEY` são
  preenchidas no Render): "Quando você reserva, nome, telefone e detalhes da reserva são enviados ao WhatsApp do restaurante
  por um serviço de mensagens (CallMeBot), só para avisar a equipe da sua reserva." Hoje quem avisa é o próprio cliente,
  se quiser, pelo botão da reserva confirmada, e o painel mostra todas.
- **Conta de cliente** (a API tem, o site não oferece): "Se você criar uma conta: nome, e-mail, telefone e senha. A senha é
  guardada de forma embaralhada e nem nós conseguimos vê-la."
- **Promoções:** "Promoções, só se você autorizar, e você pode desistir a qualquer momento."
- **Contador de visitas:** trocar a frase "nem contador de visitas" e liberar o endereço dele no `script-src` de
  `apps/web/public/_headers` e `apps/web/vercel.json`.

## Medidas de segurança (art. 46)

- Senhas com **scrypt** + salt; nunca são registradas em log nem devolvidas pela API.
- Refresh token em cookie `httpOnly` + `SameSite=Strict`, guardado no banco **apenas como hash**,
  com rotação e detecção de reuso (token roubado derruba todas as sessões).
- Access token de 15 minutos.
- Limite de requisições por IP (geral e mais rígido no login, cadastro e consulta de reservas).
- Cabeçalhos de segurança (Helmet), CORS restrito às origens configuradas.
- Validação de toda entrada com Zod; consultas parametrizadas pelo ORM (sem SQL injection).
- Logs com `authorization` e `cookie` mascarados e sem os parâmetros do endereço (podem conter telefone).
- Webhook do WhatsApp aceita só pedidos com a assinatura da Meta (HMAC-SHA256).
- Controle de acesso por papel (`admin`, `staff`, `kitchen`, `courier`, `customer`).
- Consentimento registrado com a **versão da política** (`POLICY_VERSION`) e histórico imutável.

## Pendências antes de publicar

- [x] Política de Privacidade: quem atende os pedidos é a Gigi, pelo WhatsApp da casa, sem CNPJ na página (decidido por ela em 28/12/2026).
- [ ] Redigir Termos de Uso.
- [ ] HTTPS obrigatório em produção (`COOKIE_SECURE=true`).
- [ ] Backup do banco criptografado e com retenção definida.
- [x] Prazo das reservas: 1 ano (decidido pela Gigi em 28/12/2026). A limpeza está em `apps/api/src/modules/reservations/retention.ts`:
  roda quando a API liga e uma vez por dia, tira nome, telefone, e-mail, observações e a ligação com a conta, e registra só a
  quantidade em `audit_logs`. Mudou o prazo, mude a política junto.
