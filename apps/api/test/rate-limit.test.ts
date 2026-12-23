import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestContext } from './helpers.js';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ rateLimit: true });
});
afterAll(() => ctx.close());

describe('limite de requisições', () => {
  it('bloqueia tentativas excessivas de login (força bruta)', async () => {
    const attempt = () =>
      ctx.app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'alvo@example.com', password: 'chute-qualquer' },
      });

    for (let i = 0; i < 10; i++) expect((await attempt()).statusCode).toBe(401);
    const blocked = await attempt();
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().message).toMatch(/Muitas tentativas/);
  });

  it('inventar um IP por tentativa não fura o limite da conta', async () => {
    const attempt = (i: number, email: string) =>
      ctx.app.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: { 'x-forwarded-for': `203.0.113.${i}` },
        payload: { email, password: `chute-${i}` },
      });

    for (let i = 0; i < 10; i++) expect((await attempt(i, 'dona@example.com')).statusCode).toBe(401);
    // Mudar maiúsculas também não ajuda: é a mesma conta.
    const blocked = await attempt(11, 'DONA@example.com');
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error).toBe('TOO_MANY_ATTEMPTS');
    // As outras contas continuam entrando normalmente.
    expect((await attempt(12, 'outra@example.com')).statusCode).toBe(401);
  });
});

describe('IP do visitante', () => {
  const SECRET = 'chave-de-teste-com-mais-de-32-caracteres';
  let api: TestContext;
  beforeAll(async () => {
    api = await createTestApp({ rateLimit: true, proxySecret: SECRET });
  });
  afterAll(() => api.close());

  // A consulta de reserva aceita 20 pedidos por minuto por IP.
  const lookup = async (forwardedFor: string, secret?: string) => {
    const response = await api.app.inject({
      url: '/api/reservations/ABCD2345?phone=22999990000',
      headers: { 'x-forwarded-for': forwardedFor, ...(secret ? { 'x-gigi-proxy': secret } : {}) },
    });
    return response.statusCode;
  };

  it('chamando a API direto, inventar IPs não dá mais tentativas', async () => {
    for (let i = 0; i < 20; i++) expect(await lookup(`203.0.113.${i}, 198.51.100.1`)).toBe(404);
    expect(await lookup('203.0.113.99, 198.51.100.1')).toBe(429);
    // Chutar a chave também não adianta.
    expect(await lookup('203.0.113.98, 198.51.100.1', 'chave-errada')).toBe(429);
  });

  it('pelo site, cada visitante tem o próprio limite', async () => {
    // Todos passam pelo mesmo servidor do site (último IP), mas são pessoas diferentes.
    for (let i = 0; i < 25; i++) expect(await lookup(`192.0.2.${i}, 198.51.100.2`, SECRET)).toBe(404);

    for (let i = 0; i < 20; i++) expect(await lookup(`192.0.2.200, 198.51.100.${i}`, SECRET)).toBe(404);
    expect(await lookup('192.0.2.200, 198.51.100.99', SECRET)).toBe(429);
  });
});
