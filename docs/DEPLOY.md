# Deploy

Mesma arquitetura gratuita de **Neon + Render + Vercel**: um `git push` na `main` publica sozinho.

| Peça | Onde | Plano |
|---|---|---|
| Banco PostgreSQL | [Neon](https://neon.tech) | free |
| API (Docker) | [Render](https://render.com) | free (dorme sem uso; a 1ª requisição demora ~1 min) |
| Site (fase 3) | [Vercel](https://vercel.com) | free |

## 1. Banco no Neon

1. Crie uma conta no Neon (pode entrar com o GitHub) e um projeto chamado `gigi`, região **São Paulo** se houver.
2. Em **Connection Details**, copie a connection string **sem pooler** (o host *não* tem `-pooler`).
   Ela parece com `postgresql://usuario:senha@ep-xxx.sa-east-1.aws.neon.tech/neondb?sslmode=require`.
3. Guarde essa string: ela é a senha do banco. **Nunca** coloque no git.

## 2. API no Render

1. Crie uma conta no Render com o GitHub e clique em **New → Blueprint**.
2. Escolha o repositório `TRABALHO-RESTAURANTE-GIGI-`. O Render lê o [render.yaml](../render.yaml).
3. Ele vai pedir as variáveis que não ficam no git:
   - `DATABASE_URL`: a string do Neon
   - `CORS_ORIGIN`: o endereço do site na Vercel (enquanto não existir, use `http://localhost:5173`)
4. Ao terminar, teste `https://gigi-api.onrender.com/api/health`; tem que responder `{"status":"ok"}`.
   As tabelas são criadas sozinhas (migrações rodam a cada deploy).

### Criar o admin e o cardápio no banco de produção

No seu computador, aponte o seed para o Neon **só uma vez** (sem salvar no `.env`):

```bash
# PowerShell
$env:DATABASE_URL="postgresql://...neon.tech/neondb?sslmode=require"
$env:SEED_ADMIN_EMAIL="email-da-gigi@exemplo.com"
$env:SEED_ADMIN_PASSWORD="uma-senha-forte-de-verdade"
npm exec -w apps/api -- tsx src/db/seed.ts
```

## 3. Site na Vercel (fase 3)

O site vai repassar `/api/*` para o Render pela própria Vercel (rewrite). Assim navegador, site e API
ficam no mesmo endereço e o cookie de login continua `SameSite=Strict`.

### Chave entre o site e a API (`PROXY_SECRET`)

O limite de tentativas é por IP. A chave prova que o pedido veio pelo site; sem ela, a API ignora o IP que o
visitante diz ter. A ordem importa: **primeiro na Vercel, depois no Render**. Ao contrário, todos os visitantes
contariam como um só até a Vercel publicar de novo.

1. Gere a chave: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
2. Vercel → projeto → *Settings* → *Environment Variables*: crie `PROXY_SECRET` e faça *Redeploy*.
3. Render → `gigi-api` → *Environment*: crie `PROXY_SECRET` com o mesmo valor.

Para trocar a chave: apague no Render, troque na Vercel e publique, e só então ponha a nova no Render.

## Bot do WhatsApp

O bot só liga com `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET` e `WHATSAPP_VERIFY_TOKEN`
preenchidas. Os nomes dos menus da Meta mudam de vez em quando; estes são de dezembro de 2026.

### Testar com o número de teste da Meta

1. Em [developers.facebook.com](https://developers.facebook.com), crie um app com o caso de uso do WhatsApp.
2. Em **WhatsApp → Configuração da API**: gere o token temporário, copie o **ID do número de telefone** de teste e
   adicione o seu celular à lista de destinatários.
3. Em **Configurações do app → Básico**, copie a **chave secreta do app**.
4. Preencha o `.env` do seu computador (o `WHATSAPP_VERIFY_TOKEN` é você quem inventa) e rode `npm run dev:api`.
5. A Meta precisa de um endereço HTTPS que chegue ao seu computador. Um túnel resolve, por exemplo
   `cloudflared tunnel --url http://localhost:3333`. Enquanto ele estiver aberto, a API local fica na internet:
   feche ao terminar.
6. Em **WhatsApp → Configuração → Webhook**: URL `https://SEU-TUNEL/api/webhooks/whatsapp` e o mesmo token de
   verificação. Depois de verificar, assine o campo **messages**.
7. Mande "oi" do seu celular para o número de teste.

### Antes de usar de verdade

- **Número só para o bot.** O número atual do restaurante continua no aplicativo, porque é para ele que o bot manda
  quem quer falar com uma pessoa (`contact.whatsapp` em `apps/api/src/config/restaurant.ts`).
- **Token de longa duração**, de um *usuário do sistema* no portfólio empresarial, com `whatsapp_business_messaging` e
  `whatsapp_business_management`. O temporário para de funcionar em pouco tempo. Se o token novo tiver validade, anote a data.
- **Política de privacidade.** Devolver os trechos do bot que estão em [LGPD.md](LGPD.md) antes de ligar.
- **CallMeBot configurado**, com o trecho dele de volta na política ([LGPD.md](LGPD.md)) antes. Sem ele a dona não recebe avisos, então o bot não promete resposta: só manda o link do
  WhatsApp do restaurante.
- **Custo:** cada número tem [mil respostas grátis por mês](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing);
  uma reserva gasta umas 8. Acima disso a Meta cobra por mensagem.
- **Render free:** com a API dormindo, a primeira resposta pode demorar cerca de 1 minuto. A Meta reenvia o que não
  foi entregue.
- As variáveis vão em Render → `gigi-api` → *Environment*, e o webhook passa a apontar para
  `https://gigi-api.onrender.com/api/webhooks/whatsapp` (direto na API, sem passar pelo site).

Para desligar o bot, apague `WHATSAPP_TOKEN` no Render.

## Rodando em outro computador

O git guarda o **código** e a **estrutura do banco** (migrações em `apps/api/drizzle/`), nunca os dados.

```bash
git clone https://github.com/pedro-augusto-xavier/TRABALHO-RESTAURANTE-GIGI-.git
cd TRABALHO-RESTAURANTE-GIGI-
npm install
cp .env.example .env
npm run db:seed -w apps/api   # cria o banco local com admin, mesas e cardápio
npm run dev:api
```

## Rollback: voltar quando um deploy deu problema

1. **API (Render):** serviço → *Deploys* → último deploy bom → *Rollback*. Isso desliga o
   deploy automático; ligue de novo em *Settings* só depois de corrigir o código.
   No plano free só ficam os dois deploys anteriores.
2. **Site (Vercel):** *Instant Rollback*. No plano Hobby só volta um deploy.
3. **Banco:** as migrações rodam sozinhas e não têm "desfazer". Por isso, mudança que
   apaga ou renomeia coluna vai em dois deploys. Para dado perdido, o Neon free
   restaura até 6 horas atrás (o que foi gravado depois se perde).
4. Confira `/api/health` e faça uma reserva de teste.

## Site novo no domínio próprio, pelo Cloudflare

O plano grátis da Vercel (Hobby) não aceita uso comercial; o do Cloudflare aceita. O banco não muda.

- **Site público:** `apps/web/site/` (HTML, CSS e JavaScript puros). `site/gerar.mjs` monta tudo em `dist` no `npm run build`.
- **Painel da equipe:** continua em React, só em `/admin` (`apps/web/admin.html`).
- **Horário, feriados, endereço do site e WhatsApp:** `apps/api/src/config/restaurant.ts`. **Cardápio:** `apps/api/src/menu/cardapio.ts`.
  Fechar por uns dias (férias, obra, evento) não precisa de nada disso: é no painel, em **Fechar o restaurante**.
  Um push na `main` publica a API e o site com a mesma regra. As fotos do quadro de giz e os textos ficam em `apps/web/site/`.
- **Cloudflare:** `apps/web/wrangler.jsonc` e `apps/web/cloudflare/worker.ts` (repassa `/api/*` ao Render). O build automático da `main` já está ligado.

Ordem da troca. Fazer com o restaurante fechado (segunda ou terça), porque o passo 5 reinicia a API:

1. Domínio no Registro.br, zona criada no Cloudflare (plano Free) e os dois servidores DNS do Cloudflare no Registro.br.
   Em *Web Analytics* → o domínio → *Manage site* → **Disable**: no plano grátis o Cloudflare liga esse contador
   sozinho, e a política diz que o site não tem. O `script-src 'self'` já impede o script dele de rodar, mas desligue também.
2. Worker `emporio-gigi-prado` → *Settings* → *Variables and Secrets*: segredo `PROXY_SECRET`, igual ao do Render.
3. Mesmo Worker → *Settings* → *Domains & Routes* → *Add* → *Custom Domain*: o domínio sem `www`. O `www` vai por regra de redirecionamento.
4. Render: acrescentar o domínio novo no `CORS_ORIGIN`, separado por vírgula. `CALLMEBOT_PHONE` e `CALLMEBOT_APIKEY` ficam
   vazias: a política não fala do CallMeBot. Para ligar um dia, mudar a política antes (trecho em [LGPD.md](LGPD.md)).
5. Juntar a mudança do site na `main` com **Create a merge commit**, como os PRs anteriores, e conferir `/`, `/privacidade` e `/admin`. Procurar `cloudflareinsights` no código da
   página: não pode aparecer. Fazer uma reserva de teste (é a API real), tocar em **Acompanhar pelo WhatsApp**, enviar, ver a
   mensagem **chegar na Gigi** e cancelar. Quem não toca no botão só aparece no `/admin`: a casa precisa abrir o painel todo dia.
6. Na Vercel, redirecionar tudo para o domínio novo, para não quebrar links nem o Google. Começar com `permanent: false`.

Voltar atrás, também com o restaurante fechado:

1. Na hora: Worker → *Deployments* → versão anterior → *Rollback*. Volta só o Cloudflare.
2. Em seguida, no git: `git switch main`, `git pull`, `git revert -m 1 <commit do merge>` e `git push`. Isso volta o Cloudflare, a Vercel
   e o Render juntos. Se o PR entrou com *Squash and merge*, é `git revert <commit>`, sem o `-m 1`. Sem o revert, o próximo push na `main` publica o site novo outra vez.
3. Se o endereço antigo já redireciona, o revert do redirecionamento vem primeiro.

As reservas não se perdem: o banco não muda nessa troca.
