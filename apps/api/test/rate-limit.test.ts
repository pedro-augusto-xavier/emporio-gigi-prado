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
