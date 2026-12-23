import { and, asc, desc, eq, gt, gte, inArray, lt, sql } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { RestaurantConfig } from '../../config/restaurant.js';
import type { Db } from '../../db/client.js';
import { diningTables, reservations, reservationStatus } from '../../db/schema.js';
import { audit } from '../../lib/audit.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { generateCode } from '../../lib/tokens.js';
import { emailSchema, nameSchema, phoneSchema, uuidParam } from '../../lib/validation.js';
import { getOptionalUser } from '../../plugins/auth.js';
import {
  closedHolidayName,
  generateSlots,
  isSlotStart,
  isWithinBookingWindow,
  localDateOf,
  localToUtc,
  hasRoom,
  offsetMinutes,
  reservationEnd,
  type BookedInterval,
} from './availability.js';

/** Status que ocupam lugar no salão. */
const BLOCKING_STATUSES = ['confirmed', 'seated'] as const;

const dateSchema = z.iso.date('Data inválida, use AAAA-MM-DD');
const codeSchema = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{8}$/, 'Código inválido');

const createBody = z.object({
  name: nameSchema,
  phone: phoneSchema,
  email: emailSchema.optional(),
  partySize: z.number().int().min(1),
  startsAt: z.iso.datetime({ offset: true }).transform((value) => new Date(value)),
  notes: z.string().trim().max(500).optional(),
  acceptPrivacy: z.boolean().optional(),
});

type ReservationRow = typeof reservations.$inferSelect;

function toPublicReservation(r: ReservationRow) {
  return {
    code: r.code,
    name: r.name,
    partySize: r.partySize,
    startsAt: r.startsAt,
    endsAt: r.endsAt,
    status: r.status,
    notes: r.notes,
  };
}

/** Texto do aviso que chega no WhatsApp da dona, ex: "Quando: qui., 08/10, 20:00". */
function newReservationMessage(r: ReservationRow, config: RestaurantConfig): string {
  const local = new Date(r.startsAt.getTime() + offsetMinutes(config.utcOffset) * 60_000);
  const when = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'UTC',
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(local);
  return [
    '🌿 Nova reserva pelo site',
    `Nome: ${r.name}`,
    `Pessoas: ${r.partySize}`,
    `Quando: ${when}`,
    // Link que abre a conversa com o cliente num toque (o telefone fica salvo só com DDD + número).
    `WhatsApp do cliente: https://wa.me/55${r.phone}`,
    ...(r.notes ? [`Obs: ${r.notes}`] : []),
    `Código: ${r.code}`,
  ].join('\n');
}

/** Trava por dia: duas operações ao mesmo tempo não conseguem passar da lotação. */
async function lockDay(tx: Db, startsAt: Date, config: RestaurantConfig): Promise<void> {
  const lockKey = `reservations:${localDateOf(startsAt, config)}`;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${lockKey}))`);
}

/** Reservas que ocupam lugar em algum momento entre `from` e `to`. */
async function loadBookings(db: Db, from: Date, to: Date): Promise<BookedInterval[]> {
  return db
    .select({ partySize: reservations.partySize, startsAt: reservations.startsAt, endsAt: reservations.endsAt })
    .from(reservations)
    .where(
      and(
        inArray(reservations.status, [...BLOCKING_STATUSES]),
        lt(reservations.startsAt, to),
        gt(reservations.endsAt, from),
      ),
    );
}

export const reservationRoutes: FastifyPluginAsync = async (app) => {
  const config = app.restaurant;
  const lookupRateLimit = { rateLimit: { max: 20, timeWindow: '1 minute' } };

  app.get('/reservations/availability', async (request) => {
    const query = z
      .object({
        date: dateSchema,
        partySize: z.coerce.number().int().min(1).max(config.maxPartySize),
      })
      .parse(request.query);

    const now = app.now();
    const dayStart = localToUtc(query.date, '00:00', config);
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
    const booked = await loadBookings(app.db, dayStart, dayEnd);

    const slots = generateSlots(query.date, config)
      .filter((slot) => isWithinBookingWindow(slot, now, config))
      .map((slot) => ({
        startsAt: slot.toISOString(),
        available: hasRoom(config.seatCapacity, query.partySize, slot, reservationEnd(slot, config), booked),
      }));

    return {
      date: query.date,
      partySize: query.partySize,
      maxPartySize: config.maxPartySize,
      /** Nome do feriado, quando a casa fecha nesse dia. */
      closedHoliday: closedHolidayName(query.date, config),
      slots,
    };
  });

  /** Qualquer pessoa pode reservar, com ou sem conta. */
  app.post('/reservations', { config: lookupRateLimit }, async (request, reply) => {
    const body = createBody.parse(request.body);
    const user = await getOptionalUser(request);

    // Quem já tem conta aceitou a política no cadastro; visitante precisa aceitar agora.
    if (!user && body.acceptPrivacy !== true) {
      throw badRequest('PRIVACY_REQUIRED', 'É preciso aceitar a Política de Privacidade para reservar');
    }
    if (body.partySize > config.maxPartySize) {
      throw badRequest(
        'PARTY_TOO_LARGE',
        `Para grupos com mais de ${config.maxPartySize} pessoas, fale com a gente pelo WhatsApp`,
      );
    }
    const closedHoliday = closedHolidayName(localDateOf(body.startsAt, config), config);
    if (closedHoliday) {
      throw badRequest('CLOSED_HOLIDAY', `Não abrimos neste dia (${closedHoliday}). Escolha outro dia, por favor`);
    }
    if (!isSlotStart(body.startsAt, config)) {
      throw badRequest('INVALID_SLOT', 'Horário fora do funcionamento ou fora da grade de horários');
    }
    if (!isWithinBookingWindow(body.startsAt, app.now(), config)) {
      throw badRequest(
        'OUTSIDE_BOOKING_WINDOW',
        `Reservas com no mínimo ${config.minAdvanceMinutes} minutos e no máximo ${config.maxAdvanceDays} dias de antecedência`,
      );
    }

    const startsAt = body.startsAt;
    const endsAt = reservationEnd(startsAt, config);

    const reservation = await app.db.transaction(async (tx) => {
      await lockDay(tx, startsAt, config);

      const booked = await loadBookings(tx, startsAt, endsAt);
      if (!hasRoom(config.seatCapacity, body.partySize, startsAt, endsAt, booked)) {
        throw conflict('NO_AVAILABILITY', 'Esse horário está lotado. Escolha outro horário, por favor');
      }

      const [created] = await tx
        .insert(reservations)
        .values({
          code: generateCode(),
          userId: user?.sub ?? null,
          name: body.name,
          phone: body.phone,
          email: body.email ?? null,
          partySize: body.partySize,
          startsAt,
          endsAt,
          notes: body.notes ?? null,
        })
        .returning();
      return created!;
    });

    // Sem await: o cliente não espera o WhatsApp, e se o aviso falhar a reserva continua valendo.
    app.notify(newReservationMessage(reservation, config)).catch((error) => {
      request.log.error({ err: error }, 'Falha ao avisar a reserva no WhatsApp');
    });

    return reply.status(201).send(toPublicReservation(reservation));
  });

  // Consulta/cancelamento sem conta: exige código + telefone, para ninguém ver a reserva alheia.
  async function findByCodeAndPhone(rawCode: unknown, rawPhone: unknown) {
    const code = codeSchema.parse(rawCode);
    const phone = phoneSchema.parse(rawPhone);
    const [reservation] = await app.db
      .select()
      .from(reservations)
      .where(and(eq(reservations.code, code), eq(reservations.phone, phone)))
      .limit(1);
    if (!reservation) throw notFound('Reserva não encontrada');
    return reservation;
  }

  app.get('/reservations/:code', { config: lookupRateLimit }, async (request) => {
    const { code } = request.params as { code: string };
    const { phone } = (request.query ?? {}) as { phone?: string };
    return toPublicReservation(await findByCodeAndPhone(code, phone));
  });

  app.post('/reservations/:code/cancel', { config: lookupRateLimit }, async (request) => {
    const { code } = request.params as { code: string };
    const { phone } = (request.body ?? {}) as { phone?: string };
    const reservation = await findByCodeAndPhone(code, phone);

    if (reservation.status !== 'confirmed' || reservation.startsAt <= app.now()) {
      throw conflict('CANNOT_CANCEL', 'Esta reserva não pode mais ser cancelada');
    }
    const [updated] = await app.db
      .update(reservations)
      .set({ status: 'cancelled' })
      .where(eq(reservations.id, reservation.id))
      .returning();
    return toPublicReservation(updated!);
  });

  app.get('/me/reservations', { preHandler: app.authenticate }, async (request) => {
    const rows = await app.db
      .select()
      .from(reservations)
      .where(eq(reservations.userId, request.user.sub))
      .orderBy(desc(reservations.startsAt));
    return rows.map(toPublicReservation);
  });

  // ---- Painel do restaurante -------------------------------------------------

  const staff = { preHandler: app.requireRole('admin', 'staff') };

  app.get('/admin/reservations', staff, async (request) => {
    const { date } = z.object({ date: dateSchema }).parse(request.query);
    const dayStart = localToUtc(date, '00:00', config);
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

    return app.db
      .select({
        id: reservations.id,
        code: reservations.code,
        name: reservations.name,
        phone: reservations.phone,
        email: reservations.email,
        partySize: reservations.partySize,
        startsAt: reservations.startsAt,
        endsAt: reservations.endsAt,
        status: reservations.status,
        notes: reservations.notes,
        table: { id: diningTables.id, label: diningTables.label },
      })
      .from(reservations)
      // Mesa é opcional (as mesas se juntam na hora): reserva sem mesa vem com table = null.
      .leftJoin(diningTables, eq(diningTables.id, reservations.tableId))
      .where(and(gte(reservations.startsAt, dayStart), lt(reservations.startsAt, dayEnd)))
      .orderBy(asc(reservations.startsAt));
  });

  app.patch('/admin/reservations/:id/status', staff, async (request) => {
    const { id } = uuidParam.parse(request.params);
    const { status } = z.object({ status: z.enum(reservationStatus.enumValues) }).parse(request.body);
    const occupiesSeat = (s: string) => (BLOCKING_STATUSES as readonly string[]).includes(s);

    const updated = await app.db.transaction(async (tx) => {
      const [current] = await tx.select().from(reservations).where(eq(reservations.id, id)).limit(1);
      if (!current) throw notFound('Reserva não encontrada');

      // Voltar a ocupar lugar (ex.: cancelada -> confirmada) só se ainda couber gente no horário.
      if (occupiesSeat(status) && !occupiesSeat(current.status)) {
        await lockDay(tx, current.startsAt, config);
        const booked = await loadBookings(tx, current.startsAt, current.endsAt);
        if (!hasRoom(config.seatCapacity, current.partySize, current.startsAt, current.endsAt, booked)) {
          throw conflict('NO_AVAILABILITY', 'Esse horário já está lotado, não dá para reativar a reserva');
        }
      }

      const [row] = await tx.update(reservations).set({ status }).where(eq(reservations.id, id)).returning();
      return row!;
    });
    await audit(app.db, { actorId: request.user.sub, action: `status:${status}`, entity: 'reservation', entityId: id });
    return { id: updated.id, ...toPublicReservation(updated) };
  });
};
