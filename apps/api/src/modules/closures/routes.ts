import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { uuidParam } from '../../lib/validation.js';
import { localDateOf } from '../reservations/availability.js';
import { listClosures, removeClosure, reservationsBetween, saveClosure, type Closure } from './service.js';

const dateSchema = z.iso.date('Data inválida, use AAAA-MM-DD');

const closureBody = z.object({
  from: dateSchema,
  until: dateSchema,
  /** Aparece no site e no bot: uma linha só, curta. */
  reason: z
    .string()
    .transform((value) => value.replace(/\s+/g, ' ').trim())
    .pipe(z.string().min(3, 'Escreva o motivo').max(40, 'O motivo pode ter no máximo 40 letras')),
});

const toPublicClosure = ({ from, until, reason }: Closure) => ({ from, until, reason });

export const closureRoutes: FastifyPluginAsync = async (app) => {
  const config = app.restaurant;

  /** O site lê daqui para avisar que a casa fecha. As férias fixas já vão dentro da página. */
  app.get('/closures', async (_request, reply) => {
    void reply.header('cache-control', 'no-store');
    return (await listClosures(app.db, localDateOf(app.now(), config))).map(toPublicClosure);
  });

  // ---- Painel do restaurante -------------------------------------------------

  const staff = { preHandler: app.requireRole('admin', 'staff') };

  app.get('/admin/closures', staff, async () => {
    const now = app.now();
    const today = localDateOf(now, config);
    const list = await listClosures(app.db, today);
    return {
      closures: await Promise.all(
        list.map(async (c) => ({
          id: c.id,
          ...toPublicClosure(c),
          reservations: await reservationsBetween(app.db, config, now, c.from, c.until),
        })),
      ),
      /** Férias publicadas no código: aparecem no painel, mas não mudam por lá. */
      fixed: config.vacation && config.vacation.until >= today ? { ...config.vacation, reason: 'Férias' } : null,
    };
  });

  /** Quem já reservou nos dias escolhidos, para ver antes de fechar. */
  app.get('/admin/closures/reservations', staff, async (request) => {
    const { from, until } = z.object({ from: dateSchema, until: dateSchema }).parse(request.query);
    return reservationsBetween(app.db, config, app.now(), from, until);
  });

  app.post('/admin/closures', staff, async (request, reply) => {
    const saved = await saveClosure(app.db, config, app.now(), closureBody.parse(request.body));
    await audit(app.db, { actorId: request.user.sub, action: 'create', entity: 'closure', entityId: saved.id });
    return reply.status(201).send({ id: saved.id, ...toPublicClosure(saved) });
  });

  app.put('/admin/closures/:id', staff, async (request) => {
    const { id } = uuidParam.parse(request.params);
    const saved = await saveClosure(app.db, config, app.now(), closureBody.parse(request.body), id);
    await audit(app.db, { actorId: request.user.sub, action: 'update', entity: 'closure', entityId: id });
    return { id, ...toPublicClosure(saved) };
  });

  app.delete('/admin/closures/:id', staff, async (request, reply) => {
    const { id } = uuidParam.parse(request.params);
    await removeClosure(app.db, id);
    await audit(app.db, { actorId: request.user.sub, action: 'delete', entity: 'closure', entityId: id });
    return reply.status(204).send();
  });
};
