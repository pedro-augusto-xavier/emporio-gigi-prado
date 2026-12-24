import { afterEach, expect, it } from 'vitest';
import { createTestApp, type TestContext } from './helpers.js';

let ctx: TestContext | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});

it('o log registra a rota, mas não o telefone que vem no endereço', async () => {
  const lines: string[] = [];
  ctx = await createTestApp({ logStream: { write: (line) => void lines.push(line) } });

  await ctx.app.inject({ url: '/api/reservations/ABCD2345?phone=22999990000' });

  const log = lines.join('\n');
  expect(log).toContain('/api/reservations/ABCD2345');
  expect(log).not.toContain('22999990000');
});
