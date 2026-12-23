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

## Trocar o site da Vercel pelo Cloudflare (preparado, ainda não está no ar)

O plano grátis da Vercel (Hobby) não aceita uso comercial; o do Cloudflare aceita. A API e o banco não mudam.
O que roda: `apps/web/wrangler.jsonc` (configuração) e `apps/web/cloudflare/worker.ts` (repassa `/api/*` ao Render).

1. Painel do Cloudflare → *Workers & Pages* → *Create* → importar este repositório.
   - Build command: `npm ci && npm run build -w apps/web`
   - Deploy command: `npx wrangler deploy --config apps/web/wrangler.jsonc`
2. Testar no endereço `*.workers.dev`: abrir `/cardapio` direto e fazer uma reserva de teste
   (é a API real: cancele depois).
3. Só então trocar o endereço do site em `apps/web/index.html`, `robots.txt`, `sitemap.xml` e no
   `CORS_ORIGIN` do Render, e tirar o Vercel Analytics (`main.tsx` e o texto da página de privacidade).
4. Deixar a Vercel redirecionando para o endereço novo, para não quebrar links e o Google.
