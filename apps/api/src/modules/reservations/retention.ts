import { and, lt, ne, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../../db/client.js';
import { reservations } from '../../db/schema.js';
import { audit } from '../../lib/audit.js';

/** Prazo que a Política de Privacidade promete. Mudou aqui, mude o texto lá (apps/web/site/privacidade.html). */
export const RETENTION_YEARS = 1;

const REMOVED_NAME = 'Titular removido';
const REMOVED_PHONE = '00000000000';
const DAY_MS = 24 * 60 * 60 * 1000;

/** Reserva com início antes deste instante já passou do prazo. */
export function retentionCutoff(now: Date): Date {
  const cutoff = new Date(now);
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - RETENTION_YEARS);
  return cutoff;
}

/**
 * Apaga os dados pessoais das reservas vencidas. A linha fica, sem dono, como na exclusão
 * pedida pelo titular (modules/me/routes.ts): a casa não perde a contagem de pessoas.
 */
export async function anonymizeOldReservations(db: Db, now: Date): Promise<number> {
  return db.transaction(async (tx) => {
    const removed = await tx
      .update(reservations)
      .set({ name: REMOVED_NAME, phone: REMOVED_PHONE, email: null, notes: null, userId: null })
      .where(
        and(
          lt(reservations.startsAt, retentionCutoff(now)),
          // Um cliente pode ter digitado só zeros no telefone: a linha só conta como limpa com os dois campos trocados.
          or(ne(reservations.phone, REMOVED_PHONE), ne(reservations.name, REMOVED_NAME)),
        ),
      )
      .returning({ id: reservations.id });
    if (removed.length > 0) {
      await audit(tx, { actorId: null, action: `retention:${removed.length}`, entity: 'reservation' });
    }
    return removed.length;
  });
}

/**
 * Limpa quando a API liga e uma vez por dia. No plano grátis do Render ela dorme sem visita,
 * então quem garante a limpeza é a volta dela. Uma falha aqui não derruba a API: tenta no dia seguinte.
 */
export function scheduleRetention(app: FastifyInstance): { run: () => Promise<void> } {
  const run = async () => {
    try {
      const count = await anonymizeOldReservations(app.db, app.now());
      if (count > 0) app.log.info(`Limpeza: ${count} reserva(s) com mais de ${RETENTION_YEARS} ano sem dados pessoais`);
    } catch (error) {
      app.log.error({ type: error instanceof Error ? error.name : 'desconhecido' }, 'Limpeza das reservas antigas falhou');
    }
  };
  const timer = setInterval(run, DAY_MS);
  timer.unref();
  app.addHook('onClose', async () => clearInterval(timer));
  return { run };
}
