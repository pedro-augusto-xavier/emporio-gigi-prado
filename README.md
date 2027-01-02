<div align="center">

# 🌿 Empório Gigi Prado

**Site e sistema de reservas de um restaurante de verdade, em Nova Friburgo (RJ)**

[![CI](https://github.com/pedro-augusto-xavier/emporio-gigi-prado/actions/workflows/ci.yml/badge.svg)](https://github.com/pedro-augusto-xavier/emporio-gigi-prado/actions/workflows/ci.yml)
![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-4F6B3A)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?logo=react&logoColor=61DAFB)
![Fastify](https://img.shields.io/badge/Fastify-000000?logo=fastify&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)

### [🔗 emporiogigiprado.com.br](https://emporiogigiprado.com.br)

![Página inicial do Empório Gigi Prado](docs/screenshots/inicio.webp)

</div>

## Sobre

O Empório Gigi Prado é um restaurante e empório numa casa de madeira cercada de jardim, em Mury, Nova Friburgo,
com nota 5,0 no Tripadvisor. Fiz este sistema para ele: um site para os clientes conhecerem a casa, verem o
cardápio e **reservarem mesa online com confirmação na hora**, e uma API com as regras do negócio por trás.

O projeto foi pensado para a rotina real da casa. A dona cozinha e não tem tempo de ficar confirmando reserva, então a
reserva se confirma sozinha e aparece no painel da equipe. Se quiser, o cliente avisa o restaurante pelo WhatsApp, com a
mensagem já pronta.

## Funcionalidades

- **Reserva online:** o cliente escolhe quantas pessoas, o dia e o horário. Horário lotado aparece riscado e não dá para
  escolher. A confirmação sai na hora, com um botão que abre o WhatsApp do restaurante com a mensagem pronta. Grupos com
  mais de 8 pessoas são encaminhados para o WhatsApp.
- **Cardápio em três abas (Almoço, Café e lanches, Bebidas):** 64 itens na ordem do cardápio impresso, com preço em reais
  ou "Consulte".
- **Página inicial:** cardápio, fotos da casa, a chef, encomendas, avaliações do Tripadvisor, reserva, horário de
  funcionamento, perguntas frequentes e endereço. Na abertura, fotos da casa e dos pratos ganham profundidade com WebGL;
  em aparelho que não dá conta, elas ficam paradas.
- **Painel da equipe (`/admin`):** as reservas do dia em ordem de horário, feito para usar no celular durante o
  serviço. Mostra o total de pessoas e quantas já chegaram, abre o WhatsApp do cliente e muda a situação da reserva
  com um toque. Ao cancelar, aparece um botão que abre a conversa do cliente com o aviso já escrito. Só entram admin e
  atendente.
- **Fechar por uns dias:** férias, obra ou evento se marcam no painel, sem mexer no código. O site avisa com o motivo,
  as reservas desses dias travam e tudo volta sozinho depois. Antes de fechar, o painel mostra quem já tinha reservado.
- **Bot no WhatsApp (pronto, ainda não ligado):** o cliente reserva, consulta e cancela por menus e botões, com as
  mesmas regras do site. A dona manda "hoje" ou "amanhã" e recebe a lista de reservas. Quando o bot não resolve, ele
  chama uma pessoa e fica quieto por 12 horas.
- **LGPD:** aceite da política de privacidade na reserva, dados pessoais da reserva apagados 1 ano depois e, na API,
  exportação e exclusão (anonimização) dos dados de quem tem conta.
- **Responsivo e acessível:** funciona do celular ao desktop, as imagens têm descrição para leitor de tela e as animações
  respeitam a opção de "reduzir movimento" do sistema.

## Telas

| Cardápio | Reserva |
|---|---|
| ![Cardápio com o quadro de sugestões do chef e os preços](docs/screenshots/cardapio.webp) | ![Reserva com dias e horários livres](docs/screenshots/reserva.webp) |
| **Varanda** | **Painel da equipe (dados inventados)** |
| ![Foto da varanda de madeira, de frente pro jardim](docs/screenshots/varanda.webp) | ![Painel com as reservas de um dia de exemplo](docs/screenshots/painel.webp) |

<p align="center"><img src="docs/screenshots/celular.webp" alt="Site no celular" width="260"></p>

## Tecnologias

| Parte | Ferramentas |
|---|---|
| **Site** | HTML, CSS e JavaScript, sem framework |
| **Painel** | React 19, TypeScript, Vite, Tailwind CSS 4 |
| **API** | Node.js, Fastify 5, TypeScript, Zod |
| **Banco** | PostgreSQL com Drizzle ORM e migrações versionadas |
| **Testes** | Vitest, Testing Library e PGlite (Postgres real rodando em memória) |
| **Infra** | Docker, GitHub Actions, Cloudflare (site e painel), Render (API) e Neon (banco) |

## Arquitetura

```mermaid
flowchart LR
    U([Cliente e equipe]) --> C["Cloudflare<br/>site e painel"]
    C -- "/api/* (Worker)" --> R["Render<br/>API Fastify em Docker"]
    R --> N[("Neon<br/>PostgreSQL")]
    U -. "mensagem pronta, se o cliente enviar" .-> W([WhatsApp do restaurante])
    M["Meta<br/>WhatsApp Cloud API<br/>(bot, ainda desligado)"] -. "webhook assinado" .-> R
```

Um Worker da Cloudflare repassa `/api/*` para a API. Para o navegador, site e API ficam no mesmo endereço, então não há
problema de CORS e o cookie de sessão pode ser `SameSite=Strict`. O endereço antigo, na Vercel, manda para o novo.

## Destaques técnicos

- **Reserva por lotação, não por mesa.** As mesas da casa se juntam conforme o grupo, então a regra é "no máximo
  30 pessoas ao mesmo tempo". O cálculo considera o **pico de ocupação** durante toda a reserva, e não só o horário
  de chegada.
- **Sem reserva duplicada.** Um *advisory lock* do Postgres por dia impede que dois clientes peguem o último lugar
  ao mesmo tempo. Há um teste que dispara 5 reservas simultâneas e confere que só as que cabem passam.
- **Bot com a API oficial do WhatsApp.** O webhook confere a assinatura HMAC de cada pedido, descarta mensagem
  repetida pelo ID e responde 200 antes de processar. O estado da conversa fica no Postgres, com telefone embaralhado,
  e site e bot chamam a [mesma função de reserva](apps/api/src/modules/reservations/service.ts).
- **Testes com banco de verdade, sem Docker.** Os testes de integração sobem um PostgreSQL em memória (PGlite) com
  as mesmas migrações de produção. Em desenvolvimento, a API também roda com esse banco embutido, então não é
  preciso instalar nada além do Node.
- **Segurança:** senhas com scrypt; access token curto e refresh token rotativo em cookie `httpOnly`, com
  **detecção de reuso** (um token roubado derruba todas as sessões); limite de tentativas no login por IP e por
  conta; cabeçalhos de segurança e validação de toda entrada com Zod.
- **Cardápio como código.** O cardápio fica em [apps/api/src/menu/cardapio.ts](apps/api/src/menu/cardapio.ts).
  Ao subir, a API compara um hash do arquivo com o que está no banco e, se mudou, atualiza tudo numa transação.
  Mudar um preço é editar uma linha e dar push.
- **Regras no servidor:** o preço de um pedido sempre vem do banco, nunca do navegador, e os horários são
  calculados no fuso do restaurante, não no do celular do cliente.
- **LGPD de verdade:** a API recusa reserva sem o aceite da política. Uma rotina apaga os dados pessoais das reservas com
  mais de 1 ano, quando a API liga e uma vez por dia, e mantém só o registro anônimo. Há trilha de auditoria das ações da
  equipe. Os detalhes estão em [docs/LGPD.md](docs/LGPD.md).

**255 testes automatizados**, 171 deles na API, rodam a cada push no GitHub Actions, junto com a checagem de
tipos, o build e a construção da imagem Docker.

## Estrutura

```text
apps/
  api/            API Fastify
    src/modules/  auth, me (LGPD), closures, menu, reservations, orders, tables, whatsapp (bot)
    src/db/       schema, migrações, seed
    drizzle/      migrações SQL geradas
    test/         testes de integração (PGlite) e de regras
  web/            site público e painel
    site/         site público em HTML, CSS e JavaScript
    src/          painel da equipe em React (e as páginas do site antigo)
    cloudflare/   Worker que repassa /api para a API
docs/             LGPD, deploy, identidade visual e prints
```

## Rodando no seu computador

Só precisa do **Node 22+**. Em desenvolvimento a API usa um PostgreSQL embutido, salvo em `apps/api/.data`.

```bash
npm install
cp .env.example .env          # já vem pronto para desenvolvimento
npm run db:seed -w apps/api   # cria o cardápio e um usuário admin
npm test                      # roda os 255 testes
```

Depois, em dois terminais:

```bash
npm run dev:api                                              # API em http://localhost:3333
npm run build -w apps/web && npm run preview -w apps/web     # site e painel em http://localhost:4173
```

Para mexer no painel, com atualização na hora: `npm run dev:web` e http://localhost:5173/admin.

Para conversar com o bot no terminal, sem conta na Meta e sem mexer em nenhum banco:

```bash
npm run bot:sim -w apps/api
```

Para zerar o banco de desenvolvimento, **pare a API**, apague `apps/api/.data` e rode o seed de novo.
O passo a passo de publicação está em [docs/DEPLOY.md](docs/DEPLOY.md).

<details>
<summary><strong>Rotas da API</strong></summary>

| Método | Rota | Quem |
|---|---|---|
| POST | `/api/auth/register` · `/login` · `/refresh` · `/logout` | público |
| GET/PATCH/DELETE | `/api/me` · GET `/api/me/export` · PUT `/api/me/consents` | logado |
| GET | `/api/menu` | público |
| GET | `/api/reservations/availability?date=AAAA-MM-DD&partySize=N` | público |
| POST | `/api/reservations` | público (com ou sem conta) |
| GET / POST | `/api/reservations/:code?phone=` · `/api/reservations/:code/cancel` | público (código + telefone) |
| GET | `/api/me/reservations` | logado |
| * | `/api/admin/menu/*` · `/api/admin/tables` | admin (atendente: só disponibilidade) |
| GET / PATCH | `/api/admin/reservations?date=` · `/:id/status` | admin, atendente |
| GET | `/api/closures` | público (datas e motivo) |
| * | `/api/admin/closures` | admin, atendente |
| GET / POST | `/api/webhooks/whatsapp` | Meta (token e assinatura) |
| * | `/api/orders` · `/api/admin/orders` | pronto na API, desativado no site |

Regras de horário, feriados e lotação: [apps/api/src/config/restaurant.ts](apps/api/src/config/restaurant.ts). Os
fechamentos marcados no painel ficam no banco e somam com elas.

</details>

## Próximos passos

- [ ] Ligar o bot do WhatsApp num número próprio ([passo a passo](docs/DEPLOY.md#bot-do-whatsapp))
- [ ] Perfil no Google
- [ ] Delivery: a API de pedidos já está pronta e testada, mas o restaurante decidiu não oferecer por enquanto

## Créditos

Desenvolvido por **Pedro Augusto Xavier Machado** ([GitHub](https://github.com/pedro-augusto-xavier)).

Código sob a [licença MIT](LICENSE). As fotos ilustrativas das páginas antigas em React são do [Unsplash](https://unsplash.com).
As fotos, o cardápio e a marca do Empório Gigi Prado pertencem ao restaurante.
