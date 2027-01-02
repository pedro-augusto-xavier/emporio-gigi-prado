/**
 * Repassa /api/* para a API no Render, como o rewrite do vercel.json faz hoje.
 * Navegador, site e API ficam no mesmo endereço, e o cookie de login (SameSite=Strict) funciona.
 * Os arquivos do site são servidos direto pelo Cloudflare, sem passar por aqui.
 */

/** O que o Cloudflare passa para cada pedido (só o que se usa aqui). */
interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

interface Env {
  API_URL: string;
  /** Mesma chave do PROXY_SECRET da API (npx wrangler secret put PROXY_SECRET). */
  PROXY_SECRET?: string;
}

/** Os fechamentos da casa, que toda visita pergunta. Veja closuresWithCopy. */
const CLOSURES_PATH = '/api/closures';
/** Acordada, a API responde em menos que isso. Dormindo, leva até um minuto. */
const CLOSURES_WAIT_MS = 2500;
const COPY_SECONDS = 30 * 24 * 60 * 60;

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith('/api/')) return new Response('Não encontrado', { status: 404 });
    if (pathname === CLOSURES_PATH && request.method === 'GET') return closuresWithCopy(request, env, ctx);
    return forward(request, env);
  },
};

/**
 * Com a API dormindo, quem chega primeiro veria o site sem o aviso de fechado. Então cada resposta boa fica
 * guardada aqui, e se a API demorar vale a última. Só o aviso usa a cópia: reserva é sempre com a API.
 */
async function closuresWithCopy(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const cache = (caches as unknown as { default: Cache }).default;
  const key = new URL(CLOSURES_PATH, request.url).href;

  const fresh = forward(request, env).then(async (response) => {
    if (response.ok) {
      const copy = new Response(response.clone().body, {
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': `public, s-maxage=${COPY_SECONDS}` },
      });
      await cache.put(key, copy).catch(() => undefined);
    }
    return response;
  });
  // Mesmo respondendo com a cópia, segue esperando a API (o Cloudflare deixa uns 30 s) para a próxima visita já ver o novo.
  ctx.waitUntil(fresh.catch(() => undefined));

  const first = await Promise.race([
    fresh.catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), CLOSURES_WAIT_MS)),
  ]);
  if (first?.ok) return first;

  const copy = await cache.match(key);
  if (!copy) return first ?? fresh;
  const headers = new Headers(copy.headers);
  headers.set('cache-control', 'no-store');
  headers.set('x-gigi-copia', '1'); // avisa o site que pode ter coisa mais nova
  return new Response(copy.body, { headers });
}

async function forward(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  // O limite de requisições da API é por IP: sem isto, todos os visitantes contariam como um só.
  // Sobrescrever também impede o visitante de inventar o próprio IP.
  const ip = request.headers.get('cf-connecting-ip');
  if (ip) headers.set('x-forwarded-for', ip);
  else headers.delete('x-forwarded-for');
  // Prova para a API que o IP acima foi escrito aqui, e não pelo visitante.
  if (env.PROXY_SECRET) headers.set('x-gigi-proxy', env.PROXY_SECRET);
  else headers.delete('x-gigi-proxy');

  const response = await fetch(new URL(url.pathname + url.search, env.API_URL), {
    method: request.method,
    headers,
    body: request.body,
    redirect: 'manual',
  });
  // Com a API dormindo (plano free), quem responde é o Render, com uma página dele em inglês.
  // Vira um erro que o site e o painel sabem mostrar. `upstream` diz se o pedido pode ter chegado à API.
  if (response.status >= 400 && !response.headers.get('content-type')?.includes('json')) {
    return Response.json(
      { error: 'API_WAKING', message: 'O sistema está acordando. Tente de novo em um minuto.', upstream: response.status },
      { status: 503, headers: { 'retry-after': '15' } },
    );
  }
  return response;
}
