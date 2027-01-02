import { and, asc, eq, gte, inArray, lt, lte, ne, sql } from 'drizzle-orm';
import { closedDays, type RestaurantConfig } from '../../config/restaurant.js';
import type { Db } from '../../db/client.js';
import { closures, reservations } from '../../db/schema.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { localDateOf } from '../reservations/availability.js';
import { BLOCKING_STATUSES, dayRange } from '../reservations/service.js';

// Fechamentos marcados no painel: férias, obra, evento. O site lê de GET /closures e as reservas passam por restaurantNow.

/** Até onde dá para marcar. Segura também o ano digitado errado. */
export const MAX_DAYS_AHEAD = 366;
const DAY_MS = 24 * 60 * 60 * 1000;

export type Closure = typeof closures.$inferSelect;
export type ClosureInput = Pick<Closure, 'from' | 'until' | 'reason'>;

/** Fechamentos que ainda não acabaram, em ordem. O que já passou fica no banco, mas não vale mais nada. */
export async function listClosures(db: Db, today: string): Promise<Closure[]> {
  return db.select().from(closures).where(gte(closures.until, today)).orderBy(asc(closures.from));
}

/** As regras da casa somadas aos fechamentos do painel, que ganham de feriado e de horário especial. */
export function withClosures(config: RestaurantConfig, list: readonly ClosureInput[]): RestaurantConfig {
  if (list.length === 0) return config;
  const closed = list.map((c) => closedDays(c.reason, c.from, c.until));
  return { ...config, holidays: Object.assign({}, config.holidays, ...closed) };
}

/** Regras que valem agora. Tudo que pergunta "a casa abre neste dia?" passa por aqui. */
export async function restaurantNow(db: Db, config: RestaurantConfig, now: Date): Promise<RestaurantConfig> {
  return withClosures(config, await listClosures(db, localDateOf(now, config)));
}

/** Reservas de pé entre dois dias. Fechar não cancela nenhuma: a casa vê quem é e fala com cada um. */
export async function reservationsBetween(db: Db, config: RestaurantConfig, now: Date, from: string, until: string) {
  const start = dayRange(from, config).start;
  return db
    .select({
      id: reservations.id,
      name: reservations.name,
      phone: reservations.phone,
      partySize: reservations.partySize,
      startsAt: reservations.startsAt,
    })
    .from(reservations)
    .where(
      and(
        inArray(reservations.status, [...BLOCKING_STATUSES]),
        gte(reservations.startsAt, start > now ? start : now),
        lt(reservations.startsAt, dayRange(until, config).end),
      ),
    )
    .orderBy(asc(reservations.startsAt));
}

const brazilian = (date: string) => date.split('-').reverse().join('/');

/** Confere as datas e grava. Com `id`, muda um fechamento que já existe. */
export async function saveClosure(
  db: Db,
  config: RestaurantConfig,
  now: Date,
  input: ClosureInput,
  id?: string,
): Promise<Closure> {
  const today = localDateOf(now, config);
  const last = localDateOf(new Date(now.getTime() + MAX_DAYS_AHEAD * DAY_MS), config);
  return db.transaction(async (tx) => {
    // Duas telas salvando juntas: a segunda espera e enxerga o que a primeira gravou.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('closures'))`);

    const [current] = id ? await tx.select().from(closures).where(eq(closures.id, id)).limit(1) : [];
    if (id && !current) throw notFound('Este fechamento não existe mais');

    if (input.until < input.from) throw badRequest('INVALID_PERIOD', 'O último dia não pode ser antes do primeiro');
    // Quem já está fechado pode mudar o fim sem mexer no começo, que ficou para trás.
    if (input.from < today && input.from !== current?.from) {
      throw badRequest('INVALID_PERIOD', 'O primeiro dia já passou. Escolha de hoje em diante');
    }
    if (input.until < today) throw badRequest('INVALID_PERIOD', 'O último dia já passou. Para abrir hoje, use "Reabrir"');
    if (input.until > last) throw badRequest('INVALID_PERIOD', `Dá para marcar até ${brazilian(last)}. Confira o ano`);

    const [other] = await tx
      .select()
      .from(closures)
      .where(and(lte(closures.from, input.until), gte(closures.until, input.from), id ? ne(closures.id, id) : undefined))
      .limit(1);
    if (other) {
      throw conflict(
        'CLOSURE_OVERLAP',
        `Já tem um fechamento nesses dias: ${other.reason}, de ${brazilian(other.from)} a ${brazilian(other.until)}. Mude as datas dele`,
      );
    }

    const [saved] = current
      ? await tx.update(closures).set(input).where(eq(closures.id, current.id)).returning()
      : await tx.insert(closures).values(input).returning();
    return saved!;
  });
}

/** Reabrir ou desistir de fechar: os dias voltam na hora ao horário normal. */
export async function removeClosure(db: Db, id: string): Promise<void> {
  const removed = await db.delete(closures).where(eq(closures.id, id)).returning({ id: closures.id });
  if (removed.length === 0) throw notFound('Este fechamento não existe mais');
}
