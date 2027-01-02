import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import { sql } from 'drizzle-orm';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { defaultRestaurantConfig, type RestaurantConfig } from './config/restaurant.js';
import type { Db } from './db/client.js';
import type { Env } from './env.js';
import { AppError } from './lib/errors.js';
import { createWhatsAppNotifier, type Notifier } from './lib/notify.js';
import { authRoutes } from './modules/auth/routes.js';
import { closureRoutes } from './modules/closures/routes.js';
import { meRoutes } from './modules/me/routes.js';
import { menuRoutes } from './modules/menu/routes.js';
import { orderRoutes } from './modules/orders/routes.js';
import { reservationRoutes } from './modules/reservations/routes.js';
import { tableRoutes } from './modules/tables/routes.js';
import { createWhatsAppSender, whatsappConfig, type WhatsAppSender } from './modules/whatsapp/client.js';
import { whatsappRoutes } from './modules/whatsapp/routes.js';
import { registerClientIp } from './plugins/client-ip.js';
import { registerAuth } from './plugins/auth.js';

export interface AppDeps {
  db: Db;
  env: Env;
  restaurant?: RestaurantConfig;
  /** Relógio injetável para os testes não dependerem da data atual. */
  now?: () => Date;
  /** Limite de requisições por IP. Só os testes desligam. */
  rateLimit?: boolean;
  /** Aviso para o celular da dona. Padrão: WhatsApp pelo CallMeBot. */
  notify?: Notifier;
  /** Envio das respostas do bot. Padrão: API da Meta. */
  sendWhatsApp?: WhatsAppSender;
  /** Destino dos logs. Só os testes trocam, para conferir o que é registrado. */
  logStream?: { write(line: string): void };
}

declare module 'fastify' {
  interface FastifyInstance {
    db: Db;
    env: Env;
    /** Regras fixas da casa. Para saber se um dia abre, use restaurantNow: ele soma os fechamentos do painel. */
    restaurant: RestaurantConfig;
    now: () => Date;
    notify: Notifier;
    /** O que ainda está rodando depois da resposta (mensagens do bot). */
    backgroundTasks: Set<Promise<void>>;
  }
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { env } = deps;

  const app = Fastify({
    trustProxy: true,
    logger:
      env.NODE_ENV === 'test' && !deps.logStream
        ? false
        : {
            level: env.NODE_ENV === 'production' ? 'info' : 'debug',
            // Nunca registrar credenciais ou cookies nos logs.
            redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
            // Sem a parte depois do "?": ela pode levar telefone (consulta de reserva) ou senha (webhook da Meta).
            serializers: {
              req: (request) => ({
                method: request.method,
                url: request.url?.split('?')[0],
                remoteAddress: request.ip,
              }),
            },
            ...(deps.logStream ? { stream: deps.logStream } : {}),
          },
  });

  app.decorate('db', deps.db);
  app.decorate('env', env);
  app.decorate('restaurant', deps.restaurant ?? defaultRestaurantConfig);
  app.decorate('now', deps.now ?? (() => new Date()));
  app.decorate('notify', deps.notify ?? createWhatsAppNotifier(env));
  app.decorate('backgroundTasks', new Set<Promise<void>>());

  await app.register(helmet);
  await app.register(cors, { origin: env.CORS_ORIGIN, credentials: true });
  registerClientIp(app, env.PROXY_SECRET);
  if (deps.rateLimit !== false) await app.register(rateLimit, { max: 300, timeWindow: '1 minute' });
  await app.register(cookie);
  await app.register(jwt, { secret: env.JWT_SECRET, sign: { expiresIn: '15m' } });
  registerAuth(app);

  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: 'VALIDATION_ERROR',
        message: 'Dados inválidos',
        issues: error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
      });
    }
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({ error: error.code, message: error.message });
    }
    // O plugin de limite responde em inglês, e esta mensagem aparece na tela.
    if (error.statusCode === 429) {
      return reply.status(429).send({ error: 'TOO_MANY_REQUESTS', message: 'Muitas tentativas. Espere um minuto e tente de novo.' });
    }
    if (error.statusCode && error.statusCode < 500) {
      return reply.status(error.statusCode).send({ error: error.code ?? 'REQUEST_ERROR', message: error.message });
    }
    request.log.error(error);
    return reply.status(500).send({ error: 'INTERNAL_ERROR', message: 'Erro interno' });
  });

  app.setNotFoundHandler((_request, reply) => {
    reply.status(404).send({ error: 'NOT_FOUND', message: 'Rota não encontrada' });
  });

  const whatsapp = whatsappConfig(env);
  if (!whatsapp && (env.WHATSAPP_TOKEN || env.WHATSAPP_PHONE_NUMBER_ID || env.WHATSAPP_APP_SECRET || env.WHATSAPP_VERIFY_TOKEN)) {
    app.log.warn('Bot do WhatsApp desligado: faltam variáveis WHATSAPP_* (veja .env.example)');
  }

  await app.register(
    async (api) => {
      api.get('/health', async () => {
        await api.db.execute(sql`select 1`);
        return { status: 'ok' };
      });
      await api.register(authRoutes, { prefix: '/auth' });
      await api.register(meRoutes, { prefix: '/me' });
      await api.register(menuRoutes);
      await api.register(tableRoutes);
      await api.register(closureRoutes);
      await api.register(reservationRoutes);
      await api.register(orderRoutes);
      if (whatsapp) {
        await api.register(whatsappRoutes(whatsapp, deps.sendWhatsApp ?? createWhatsAppSender(whatsapp)), {
          prefix: '/webhooks/whatsapp',
        });
      }
    },
    { prefix: '/api' },
  );

  return app;
}
