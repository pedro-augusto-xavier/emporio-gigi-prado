import { and, asc, desc, eq, gte, lt } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { diningTables, reservations, reservationStatus } from '../../db/schema.js';
import { audit } from '../../lib/audit.js';
import { conflict, notFound } from '../../lib/errors.js';
import { codeSchema, emailSchema, nameSchema, phoneSchema, uuidParam } from '../../lib/validation.js';
import { getOptionalUser } from '../../plugins/auth.js';
import { restaurantNow } from '../closures/service.js';
import { closedHolidayName, hasRoom } from './availability.js';
import {
  BLOCKING_STATUSES,
  cancelReservation,
  createReservation,
  dayRange,
  findReservation,
  listSlots,
  loadBookings,
  lockDay,
  newReservationMessage,
  type ReservationRow,
} from './service.js';

const dateSchema = z.iso.date('Data inválida, use AAAA-MM-DD');

const createBody = z.object({
  name: nameSchema,
  phone: phoneSchema,
  email: emailSchema.optional(),
  partySize: z.number().int().min(1),
  startsAt: z.iso.datetime({ offset: true }).transform((value) => new Date(value)),
  notes: z.string().trim().max(500).optional(),
  acceptPrivacy: z.boolean().optional(),
});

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

    const current = await restaurantNow(app.db, config, app.now());
    const slots = await listSlots(app.db, current, app.now(), query.date, query.partySize);

    return {
      date: query.date,
      partySize: query.partySize,
      maxPartySize: config.maxPartySize,
      /** Nome do feriado ou motivo do fechamento, quando a casa fecha nesse dia. */
      closedHoliday: closedHolidayName(query.date, current),
      slots,
    };
  });

  /** Qualquer pessoa pode reservar, com ou sem conta. */
  app.post('/reservations', { config: lookupRateLimit }, async (request, reply) => {
    const body = createBody.parse(request.body);
    const user = await getOptionalUser(request);

    const current = await restaurantNow(app.db, config, app.now());
    const reservation = await createReservation(app.db, current, app.now(), {
      ...body,
      userId: user?.sub,
      // Quem já tem conta aceitou a política no cadastro; visitante precisa aceitar agora.
      privacyAccepted: Boolean(user) || body.acceptPrivacy === true,
    });

    // Sem await: o cliente não espera o WhatsApp, e se o aviso falhar a reserva continua valendo.
    app.notify(newReservationMessage(reservation, config, 'site')).catch((error) => {
      request.log.error({ err: error }, 'Falha ao avisar a reserva no WhatsApp');
    });

    return reply.status(201).send(toPublicReservation(reservation));
  });

  // Consulta/cancelamento sem conta: exige código + telefone, para ninguém ver a reserva alheia.
  async function findByCodeAndPhone(rawCode: unknown, rawPhone: unknown) {
    return findReservation(app.db, codeSchema.parse(rawCode), [phoneSchema.parse(rawPhone)]);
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
    return toPublicReservation(await cancelReservation(app.db, app.now(), reservation));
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
    const { start, end } = dayRange(date, config);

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
      .where(and(gte(reservations.startsAt, start), lt(reservations.startsAt, end)))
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
