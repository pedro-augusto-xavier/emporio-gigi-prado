/**
 * Repassa /api/* para a API no Render, como o rewrite do vercel.json faz hoje.
 * Navegador, site e API ficam no mesmo endereço, e o cookie de login (SameSite=Strict) funciona.
 * Os arquivos do site são servidos direto pelo Cloudflare, sem passar por aqui.
 */
interface Env {
  API_URL: string;
  /** Mesma chave do PROXY_SECRET da API (npx wrangler secret put PROXY_SECRET). */
  PROXY_SECRET?: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return new Response('Não encontrado', { status: 404 });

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
  },
};
