import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { auditLogs, closures, reservations } from '../src/db/schema.js';
import { testRestaurantConfig } from './fixtures.js';
import { bearer, createTestApp, loginAs, type TestContext } from './helpers.js';
import { createFakeWhatsApp, optionsOf } from './whatsapp-helpers.js';

// Segunda, 05/10/2026, 10:00 em Brasília. Nos testes a casa abre de terça a domingo.
const NOW = new Date('2026-10-05T10:00:00-03:00');

let ctx: TestContext;
let token: string;

beforeAll(async () => {
  ctx = await createTestApp({
    now: NOW,
    restaurant: { ...testRestaurantConfig, vacation: { from: '2026-10-01', until: '2026-10-05' } },
  });
  token = await loginAs(ctx, 'staff');
});
afterAll(() => ctx.close());
beforeEach(async () => {
  ctx.clock.now = NOW;
  await ctx.db.delete(closures);
  await ctx.db.delete(reservations);
});

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';
const call = (method: Method, url: string, payload?: object, auth = token) =>
  ctx.app.inject({ method, url, payload, headers: auth ? bearer(auth) : {} });
const close = (from: string, until = from, reason = 'Manutenção') => call('POST', '/api/admin/closures', { from, until, reason });
const slots = async (date: string) =>
  (await call('GET', `/api/reservations/availability?date=${date}&partySize=2`, undefined, '')).json() as {
    closedHoliday: string | null;
    slots: unknown[];
  };
const book = (startsAt: string, name = 'Ana Souza') =>
  call('POST', '/api/reservations', { name, phone: '22988887777', partySize: 2, startsAt, acceptPrivacy: true }, '');

describe('fechar pelo painel', () => {
  it('fecha do primeiro ao último dia e volta ao normal sozinho', async () => {
    expect((await slots('2026-10-07')).slots.length).toBeGreaterThan(0);
    const created = await close('2026-10-07', '2026-10-09');
    expect(created.statusCode).toBe(201);

    for (const day of ['2026-10-07', '2026-10-08', '2026-10-09']) {
      expect(await slots(day)).toMatchObject({ closedHoliday: 'Manutenção', slots: [] });
    }
    for (const day of ['2026-10-06', '2026-10-10']) {
      const open = await slots(day);
      expect(open.closedHoliday).toBeNull();
      expect(open.slots.length).toBeGreaterThan(0);
    }
  });

  it('o servidor recusa a reserva nesses dias, com o motivo', async () => {
    await close('2026-10-07', '2026-10-07', 'Evento fechado');
    const refused = await book('2026-10-07T12:00:00-03:00');
    expect(refused.statusCode).toBe(400);
    expect(refused.json()).toMatchObject({ error: 'CLOSED_HOLIDAY', message: expect.stringContaining('Evento fechado') });
    expect((await book('2026-10-08T12:00:00-03:00')).statusCode).toBe(201);
  });

  it('ganha do feriado que tem horário especial', async () => {
    expect((await slots('2026-10-16')).slots.length).toBeGreaterThan(0);
    await close('2026-10-16');
    expect(await slots('2026-10-16')).toMatchObject({ closedHoliday: 'Manutenção', slots: [] });
  });

  it('o site recebe só datas e motivo, sem login, e só do que ainda não acabou', async () => {
    await close('2026-10-20', '2026-10-21', 'Férias');
    await close('2026-10-07');
    const response = await call('GET', '/api/closures', undefined, '');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual([
      { from: '2026-10-07', until: '2026-10-07', reason: 'Manutenção' },
      { from: '2026-10-20', until: '2026-10-21', reason: 'Férias' },
    ]);

    // 23:59 do último dia ainda vale; à meia-noite de Brasília sai (em UTC já era dia 8 às 21h do dia 7).
    ctx.clock.now = new Date('2026-10-07T23:59:00-03:00');
    expect((await call('GET', '/api/closures', undefined, '')).json()).toHaveLength(2);
    ctx.clock.now = new Date('2026-10-08T00:00:00-03:00');
    expect((await call('GET', '/api/closures', undefined, '')).json()).toHaveLength(1);
  });

  it('reabrir solta os dias na hora', async () => {
    const { id } = (await close('2026-10-05', '2026-10-09')).json() as { id: string };
    expect((await slots('2026-10-07')).slots).toHaveLength(0);
    expect((await call('DELETE', `/api/admin/closures/${id}`)).statusCode).toBe(204);
    expect((await slots('2026-10-07')).slots.length).toBeGreaterThan(0);
    expect((await call('DELETE', `/api/admin/closures/${id}`)).statusCode).toBe(404);
  });

  it('mudar as datas solta os dias antigos e fecha os novos', async () => {
    const { id } = (await close('2026-10-07', '2026-10-08')).json() as { id: string };
    const changed = await call('PUT', `/api/admin/closures/${id}`, { from: '2026-10-08', until: '2026-10-09', reason: 'Férias' });
    expect(changed.json()).toEqual({ id, from: '2026-10-08', until: '2026-10-09', reason: 'Férias' });
    expect((await slots('2026-10-07')).closedHoliday).toBeNull();
    expect((await slots('2026-10-09')).closedHoliday).toBe('Férias');
  });

  it('já fechado: dá para mudar o fim, mas não o começo que passou', async () => {
    const { id } = (await close('2026-10-05', '2026-10-09')).json() as { id: string };
    ctx.clock.now = new Date('2026-10-07T10:00:00-03:00');
    const url = `/api/admin/closures/${id}`;
    expect((await call('PUT', url, { from: '2026-10-05', until: '2026-10-07', reason: 'Férias' })).statusCode).toBe(200);
    expect((await call('PUT', url, { from: '2026-10-06', until: '2026-10-07', reason: 'Férias' })).statusCode).toBe(400);
    expect((await call('PUT', url, { from: '2026-10-05', until: '2026-10-06', reason: 'Férias' })).statusCode).toBe(400);
  });

  it.each([
    ['último dia antes do primeiro', { from: '2026-10-09', until: '2026-10-08', reason: 'Férias' }],
    ['dia que já passou', { from: '2026-10-04', until: '2026-10-08', reason: 'Férias' }],
    ['ano digitado errado', { from: '2026-10-07', until: '2062-10-08', reason: 'Férias' }],
    ['data que não existe', { from: '2027-02-30', until: '2027-03-01', reason: 'Férias' }],
    ['sem motivo', { from: '2026-10-07', until: '2026-10-08', reason: '   ' }],
    ['motivo comprido demais', { from: '2026-10-07', until: '2026-10-08', reason: 'a'.repeat(41) }],
  ])('recusa %s', async (_name, body) => {
    expect((await call('POST', '/api/admin/closures', body)).statusCode).toBe(400);
    expect(await ctx.db.select().from(closures)).toHaveLength(0);
  });

  it('não deixa dois fechamentos no mesmo dia, nem salvando juntos', async () => {
    const both = await Promise.all([close('2026-10-07', '2026-10-09'), close('2026-10-09', '2026-10-12')]);
    expect(both.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    const other = both.find((r) => r.statusCode === 409)!.json() as { message: string };
    expect(other.message).toMatch(/Já tem um fechamento nesses dias: Manutenção, de \d\d\/10\/2026/);
    expect((await close('2026-10-13')).statusCode).toBe(201);
  });
});

describe('reservas que já existem', () => {
  it('mostra quem reservou antes de fechar e depois, sem cancelar ninguém', async () => {
    await book('2026-10-07T12:00:00-03:00', 'Ana Souza');
    await book('2026-10-08T21:00:00-03:00', 'Bruno Lima'); // 00:00 UTC do dia 9
    await book('2026-10-10T12:00:00-03:00', 'Fora do período');
    const [cancelled] = await ctx.db.insert(reservations).values({
      code: 'CANCELAD', name: 'Já cancelada', phone: '22988887777', partySize: 2, status: 'cancelled',
      startsAt: new Date('2026-10-07T12:00:00-03:00'), endsAt: new Date('2026-10-07T13:30:00-03:00'),
    }).returning();
    expect(cancelled).toBeTruthy();

    const names = (list: { name: string }[]) => list.map((r) => r.name);
    const before = await call('GET', '/api/admin/closures/reservations?from=2026-10-07&until=2026-10-08');
    expect(names(before.json())).toEqual(['Ana Souza', 'Bruno Lima']);

    await close('2026-10-07', '2026-10-08');
    const { closures: list } = (await call('GET', '/api/admin/closures')).json() as {
      closures: { reservations: { name: string; phone: string }[] }[];
    };
    expect(names(list[0]!.reservations)).toEqual(['Ana Souza', 'Bruno Lima']);
    const rows = await ctx.db.select().from(reservations);
    expect(rows.filter((r) => r.status === 'confirmed')).toHaveLength(3);
  });

  it('de hoje, só conta quem ainda vai chegar', async () => {
    await book('2026-10-06T12:00:00-03:00', 'Almoço');
    await book('2026-10-06T19:00:00-03:00', 'Jantar');
    ctx.clock.now = new Date('2026-10-06T15:00:00-03:00');
    const list = await call('GET', '/api/admin/closures/reservations?from=2026-10-06&until=2026-10-06');
    expect((list.json() as { name: string }[]).map((r) => r.name)).toEqual(['Jantar']);
  });
});

describe('painel e permissões', () => {
  it('mostra as férias fixas do código enquanto não acabam', async () => {
    const fixed = async () => ((await call('GET', '/api/admin/closures')).json() as { fixed: unknown }).fixed;
    expect(await fixed()).toEqual({ from: '2026-10-01', until: '2026-10-05', reason: 'Férias' });
    ctx.clock.now = new Date('2026-10-06T00:00:00-03:00');
    token = await loginAs(ctx, 'staff');
    expect(await fixed()).toBeNull();
  });

  it('só a equipe fecha, muda ou reabre', async () => {
    const customer = await loginAs(ctx, 'customer');
    const body = { from: '2026-10-07', until: '2026-10-07', reason: 'Férias' };
    const id = '00000000-0000-4000-8000-000000000000';
    for (const [auth, status] of [['', 401], [customer, 403]] as const) {
      expect((await call('GET', '/api/admin/closures', undefined, auth)).statusCode).toBe(status);
      expect((await call('GET', '/api/admin/closures/reservations?from=2026-10-07&until=2026-10-07', undefined, auth)).statusCode).toBe(status);
      expect((await call('POST', '/api/admin/closures', body, auth)).statusCode).toBe(status);
      expect((await call('PUT', `/api/admin/closures/${id}`, body, auth)).statusCode).toBe(status);
      expect((await call('DELETE', `/api/admin/closures/${id}`, undefined, auth)).statusCode).toBe(status);
    }
    expect(await ctx.db.select().from(closures)).toHaveLength(0);
  });

  it('fica registrado quem fechou e quem reabriu', async () => {
    const { id } = (await close('2026-10-07')).json() as { id: string };
    await call('DELETE', `/api/admin/closures/${id}`);
    const logs = (await ctx.db.select().from(auditLogs)).filter((l) => l.entityId === id);
    expect(logs.map((l) => [l.entity, l.action]).sort()).toEqual([['closure', 'create'], ['closure', 'delete']]);
  });
});

describe('bot do WhatsApp', () => {
  it('não oferece o dia fechado e diz o motivo para quem digita', async () => {
    const bot = await createFakeWhatsApp({ now: NOW });
    try {
      await bot.ctx.db.insert(closures).values({ from: '2026-10-07', until: '2026-10-08', reason: 'Evento fechado' });
      await bot.write('5522988887777', 'oi');
      const days = optionsOf((await bot.tap('5522988887777', 'menu:reservar')).at(-1));
      expect(days.map((o) => o.id)).toContain('date:2026-10-06');
      expect(days.map((o) => o.id)).not.toContain('date:2026-10-07');
      const [answer] = await bot.write('5522988887777', '07/10');
      expect(answer!.text).toBe('Não abrimos quarta-feira, 07/10 (Evento fechado).');
    } finally {
      await bot.ctx.close();
    }
  });
});
