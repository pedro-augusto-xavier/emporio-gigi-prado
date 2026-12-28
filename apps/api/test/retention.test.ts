import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { auditLogs, reservations } from '../src/db/schema.js';
import { anonymizeOldReservations, retentionCutoff, scheduleRetention } from '../src/modules/reservations/retention.js';
import { createTestApp, registerUser, type TestContext } from './helpers.js';

const NOW = new Date('2028-01-10T15:00:00Z');
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ now: NOW });
});
afterAll(() => ctx.close());
beforeEach(async () => {
  await ctx.db.delete(reservations);
  await ctx.db.delete(auditLogs);
});

let n = 0;
async function add(startsAt: string, extra: Partial<typeof reservations.$inferInsert> = {}) {
  const start = new Date(startsAt);
  const [row] = await ctx.db
    .insert(reservations)
    .values({
      code: `TESTE${n++}`,
      name: 'Ana Teste',
      phone: '22999991234',
      email: 'ana@example.com',
      notes: 'cadeirinha',
      partySize: 4,
      startsAt: start,
      endsAt: new Date(start.getTime() + 90 * 60_000),
      status: 'completed',
      ...extra,
    })
    .returning();
  return row!;
}
const read = async (id: string) => (await ctx.db.select().from(reservations).where(eq(reservations.id, id)))[0]!;

describe('limpeza das reservas com mais de 1 ano', () => {
  it('conta o prazo por ano de calendário, inclusive em 29 de fevereiro', () => {
    expect(retentionCutoff(NOW).toISOString()).toBe('2027-01-10T15:00:00.000Z');
    expect(retentionCutoff(new Date('2028-02-29T12:00:00Z')).toISOString()).toBe('2027-03-01T12:00:00.000Z');
  });

  it('apaga os dados pessoais das vencidas e guarda o registro anônimo', async () => {
    const old = await add('2027-01-10T14:59:00Z');
    expect(await anonymizeOldReservations(ctx.db, NOW)).toBe(1);
    expect(await read(old.id)).toMatchObject({
      name: 'Titular removido',
      phone: '00000000000',
      email: null,
      notes: null,
      userId: null,
      partySize: 4,
      status: 'completed',
      startsAt: old.startsAt,
      code: old.code,
    });
  });

  it('limpa também quem digitou só zeros no telefone', async () => {
    const old = await add('2026-05-01T15:00:00Z', { phone: '00000000000' });
    expect(await anonymizeOldReservations(ctx.db, NOW)).toBe(1);
    expect(await read(old.id)).toMatchObject({ name: 'Titular removido', email: null, notes: null });
    expect(await anonymizeOldReservations(ctx.db, NOW)).toBe(0);
  });

  it('não toca em quem está no prazo nem nas reservas futuras', async () => {
    const kept = [
      await add('2027-01-10T15:00:00Z'),
      await add('2027-06-01T15:00:00Z'),
      await add('2028-01-12T15:00:00Z', { status: 'confirmed' }),
    ];
    expect(await anonymizeOldReservations(ctx.db, NOW)).toBe(0);
    for (const row of kept) expect(await read(row.id)).toEqual(row);
    expect(await ctx.db.select().from(auditLogs)).toHaveLength(0);
  });

  it('solta a reserva vencida da conta do cliente', async () => {
    const { user } = await registerUser(ctx.app, { email: 'limpeza@example.com' });
    const old = await add('2026-05-01T15:00:00Z', { userId: user.id });
    await anonymizeOldReservations(ctx.db, NOW);
    expect((await read(old.id)).userId).toBeNull();
  });

  it('registra a limpeza sem dado pessoal e não repete o que já limpou', async () => {
    await add('2026-05-01T15:00:00Z');
    await add('2026-05-02T15:00:00Z');
    expect(await anonymizeOldReservations(ctx.db, NOW)).toBe(2);
    expect(await anonymizeOldReservations(ctx.db, NOW)).toBe(0);
    const logs = await ctx.db.select().from(auditLogs);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ action: 'retention:2', entity: 'reservation', actorId: null, entityId: null });
  });

  it('roda sozinha uma vez por dia e para quando a API fecha', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const other = await createTestApp({ db: ctx.db, now: NOW });
      // o hook onClose só entra antes de a API ficar pronta, então aqui o agendamento usa uma casca dela
      const closing: (() => Promise<void>)[] = [];
      const shell = { db: ctx.db, now: () => NOW, log: other.app.log, addHook: (_: string, fn: () => Promise<void>) => closing.push(fn) };
      scheduleRetention(shell as unknown as Parameters<typeof scheduleRetention>[0]);
      const old = await add('2026-05-01T15:00:00Z');
      vi.advanceTimersByTime(24 * 60 * 60 * 1000);
      await vi.waitFor(async () => expect((await read(old.id)).phone).toBe('00000000000'));
      expect(vi.getTimerCount()).toBe(1);
      for (const fn of closing) await fn();
      expect(vi.getTimerCount()).toBe(0);
      await other.close();
    } finally {
      vi.useRealTimers();
    }
  });

  it('uma falha não derruba a API nem leva dado pessoal pro log', async () => {
    const lines: unknown[] = [];
    const broken = {
      db: { transaction: () => Promise.reject(new Error('Failed query: params: Ana Teste,22999991234')) },
      now: () => NOW,
      log: { info: () => {}, error: (...args: unknown[]) => lines.push(args) },
      addHook: () => {},
    };
    const { run } = scheduleRetention(broken as unknown as Parameters<typeof scheduleRetention>[0]);
    await expect(run()).resolves.toBeUndefined();
    expect(lines).toHaveLength(1);
    expect(JSON.stringify(lines)).not.toMatch(/Ana|22999991234/);
  });
});
