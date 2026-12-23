import { and, asc, eq, gt, gte, inArray, lt, sql } from 'drizzle-orm';
import type { RestaurantConfig } from '../../config/restaurant.js';
import type { Db } from '../../db/client.js';
import { reservations } from '../../db/schema.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { generateCode } from '../../lib/tokens.js';
import {
  closedHolidayName,
  generateSlots,
  hasRoom,
  isSlotStart,
  isWithinBookingWindow,
  localDateOf,
  localToUtc,
  offsetMinutes,
  reservationEnd,
  type BookedInterval,
} from './availability.js';

// Regras de reserva usadas pelo site (routes.ts) e pelo bot do WhatsApp (modules/whatsapp).

/** Status que ocupam lugar no salão. */
export const BLOCKING_STATUSES = ['confirmed', 'seated'] as const;

export type ReservationRow = typeof reservations.$inferSelect;

export interface NewReservation {
  name: string;
  phone: string;
  email?: string;
  partySize: number;
  startsAt: Date;
  notes?: string;
  userId?: string;
  /** Aceite da Política de Privacidade, agora ou no cadastro da conta. */
  privacyAccepted: boolean;
}

/** Trava por dia: duas operações ao mesmo tempo não conseguem passar da lotação. */
export async function lockDay(tx: Db, startsAt: Date, config: RestaurantConfig): Promise<void> {
  const lockKey = `reservations:${localDateOf(startsAt, config)}`;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${lockKey}))`);
}

/** Reservas que ocupam lugar em algum momento entre `from` e `to`. */
export async function loadBookings(db: Db, from: Date, to: Date): Promise<BookedInterval[]> {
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

export function dayRange(date: string, config: RestaurantConfig): { start: Date; end: Date } {
  const start = localToUtc(date, '00:00', config);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}

/** Horários de um dia que ainda podem ser reservados, dizendo em quais cabe o grupo. */
export async function listSlots(db: Db, config: RestaurantConfig, now: Date, date: string, partySize: number) {
  const { start, end } = dayRange(date, config);
  const booked = await loadBookings(db, start, end);
  return generateSlots(date, config)
    .filter((slot) => isWithinBookingWindow(slot, now, config))
    .map((slot) => ({
      startsAt: slot,
      available: hasRoom(config.seatCapacity, partySize, slot, reservationEnd(slot, config), booked),
    }));
}

/** Confere todas as regras (aceite, grupo, feriado, horário, antecedência e lotação) e grava a reserva. */
export async function createReservation(
  db: Db,
  config: RestaurantConfig,
  now: Date,
  input: NewReservation,
): Promise<ReservationRow> {
  const { startsAt, partySize } = input;
  if (!input.privacyAccepted) {
    throw badRequest('PRIVACY_REQUIRED', 'É preciso aceitar a Política de Privacidade para reservar');
  }
  if (partySize > config.maxPartySize) {
    throw badRequest(
      'PARTY_TOO_LARGE',
      `Para grupos com mais de ${config.maxPartySize} pessoas, fale com a gente pelo WhatsApp`,
    );
  }
  const closedHoliday = closedHolidayName(localDateOf(startsAt, config), config);
  if (closedHoliday) {
    throw badRequest('CLOSED_HOLIDAY', `Não abrimos neste dia (${closedHoliday}). Escolha outro dia, por favor`);
  }
  if (!isSlotStart(startsAt, config)) {
    throw badRequest('INVALID_SLOT', 'Horário fora do funcionamento ou fora da grade de horários');
  }
  if (!isWithinBookingWindow(startsAt, now, config)) {
    throw badRequest(
      'OUTSIDE_BOOKING_WINDOW',
      `Reservas com no mínimo ${config.minAdvanceMinutes} minutos e no máximo ${config.maxAdvanceDays} dias de antecedência`,
    );
  }

  const endsAt = reservationEnd(startsAt, config);
  return db.transaction(async (tx) => {
    await lockDay(tx, startsAt, config);

    const booked = await loadBookings(tx, startsAt, endsAt);
    if (!hasRoom(config.seatCapacity, partySize, startsAt, endsAt, booked)) {
      throw conflict('NO_AVAILABILITY', 'Esse horário está lotado. Escolha outro horário, por favor');
    }

    const [created] = await tx
      .insert(reservations)
      .values({
        code: generateCode(),
        userId: input.userId ?? null,
        name: input.name,
        phone: input.phone,
        email: input.email ?? null,
        partySize,
        startsAt,
        endsAt,
        notes: input.notes ?? null,
      })
      .returning();
    return created!;
  });
}

/** Exige código + telefone, para ninguém ver a reserva alheia. */
export async function findReservation(db: Db, code: string, phones: string[]): Promise<ReservationRow> {
  const [reservation] = await db
    .select()
    .from(reservations)
    .where(and(eq(reservations.code, code), inArray(reservations.phone, phones)))
    .limit(1);
  if (!reservation) throw notFound('Reserva não encontrada');
  return reservation;
}

export function canCancel(reservation: ReservationRow, now: Date): boolean {
  return reservation.status === 'confirmed' && reservation.startsAt > now;
}

export async function cancelReservation(db: Db, now: Date, reservation: ReservationRow): Promise<ReservationRow> {
  if (!canCancel(reservation, now)) {
    throw conflict('CANNOT_CANCEL', 'Esta reserva não pode mais ser cancelada');
  }
  const [updated] = await db
    .update(reservations)
    .set({ status: 'cancelled' })
    .where(eq(reservations.id, reservation.id))
    .returning();
  return updated!;
}

/** Reservas que valem num dia (sem canceladas e sem quem não veio), por horário. */
export async function listActiveReservations(db: Db, config: RestaurantConfig, date: string) {
  const { start, end } = dayRange(date, config);
  return db
    .select({ name: reservations.name, partySize: reservations.partySize, startsAt: reservations.startsAt })
    .from(reservations)
    .where(
      and(
        gte(reservations.startsAt, start),
        lt(reservations.startsAt, end),
        inArray(reservations.status, ['confirmed', 'seated', 'completed']),
      ),
    )
    .orderBy(asc(reservations.startsAt));
}

/** Data e hora no fuso do restaurante, ex: "qui., 08/10, 20:00". */
export function formatWhen(instant: Date, config: RestaurantConfig): string {
  const local = new Date(instant.getTime() + offsetMinutes(config.utcOffset) * 60_000);
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'UTC',
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(local);
}

/** Texto do aviso que chega no WhatsApp da dona. */
export function newReservationMessage(
  r: ReservationRow,
  config: RestaurantConfig,
  origin: 'site' | 'WhatsApp',
): string {
  return [
    `🌿 Nova reserva pelo ${origin}`,
    `Nome: ${r.name}`,
    `Pessoas: ${r.partySize}`,
    `Quando: ${formatWhen(r.startsAt, config)}`,
    // Link que abre a conversa com o cliente num toque (o telefone fica salvo só com DDD + número).
    `WhatsApp do cliente: https://wa.me/55${r.phone}`,
    ...(r.notes ? [`Obs: ${r.notes}`] : []),
    `Código: ${r.code}`,
  ].join('\n');
}
