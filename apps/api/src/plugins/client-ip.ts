import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';

/** Cabeçalho com a chave que só o site (Vercel ou Cloudflare) e a API conhecem. */
export const PROXY_HEADER = 'x-gigi-proxy';

const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * O limite de requisições é por IP, e o IP chega no X-Forwarded-For: "visitante, proxy 1, proxy 2".
 * Quem chama a API direto pode inventar o começo dessa lista, mas não o fim, que é o Render que escreve.
 *
 * - Com a chave certa, o pedido veio pelo site, que já trocou o cabeçalho pelo IP verdadeiro: vale o primeiro.
 * - Sem a chave, vale só o último.
 *
 * Precisa ser registrado antes do limite de requisições.
 */
export function registerClientIp(app: FastifyInstance, secret: string | undefined): void {
  if (!secret) {
    if (app.env.NODE_ENV === 'production') {
      app.log.warn('PROXY_SECRET não definido: o limite por IP pode ser burlado com X-Forwarded-For');
    }
    return;
  }
  const expected = digest(secret);

  app.addHook('onRequest', async (request) => {
    const { headers } = request.raw;
    const received = headers[PROXY_HEADER];
    delete headers[PROXY_HEADER];
    if (typeof received === 'string' && timingSafeEqual(digest(received), expected)) return;

    const forwarded = headers['x-forwarded-for'];
    if (forwarded) headers['x-forwarded-for'] = String(forwarded).split(',').at(-1)!.trim();
  });
}
