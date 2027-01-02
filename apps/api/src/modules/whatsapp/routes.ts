import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { lte, sql } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { whatsappConversations, whatsappMessages } from '../../db/schema.js';
import { canNotify } from '../../lib/notify.js';
import { restaurantNow } from '../closures/service.js';
import type { Recipient, WhatsAppConfig, WhatsAppSender } from './client.js';
import { handleTurn, type IncomingContent, type TurnResult } from './conversation.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** A Meta reenvia por até 7 dias o que não recebeu 200: guardar por 8 cobre todos os reenvios. */
const MESSAGE_ID_MS = 8 * DAY;
/** Tamanho máximo que a Meta envia. */
const BODY_LIMIT = 3 * 1024 * 1024;
/** Uma reserva gasta umas 8 mensagens. O limite do dia protege a cota grátis da Meta (mil respostas por mês). */
const SENDER_LIMITS = [
  { max: 20, windowMs: MINUTE },
  { max: 100, windowMs: DAY },
];

/** Só os campos que o bot usa. O que não é mensagem (entregue, lida) vem sem `messages`. */
interface WebhookPayload {
  entry?: {
    changes?: {
      field?: string;
      value?: { metadata?: { phone_number_id?: string }; messages?: WebhookMessage[] };
    }[];
  }[];
}

interface WebhookMessage {
  id: string;
  type: string;
  /** Pode faltar para quem usa nome de usuário no WhatsApp. */
  from?: string;
  from_user_id?: string;
  text?: { body: string };
  interactive?: { button_reply?: { id: string }; list_reply?: { id: string } };
  contacts?: { origin?: string; phones?: { phone?: string; wa_id?: string }[] }[];
}

function readContent(message: WebhookMessage): IncomingContent {
  if (message.type === 'text' && message.text) return { kind: 'text', text: message.text.body };
  const choice = message.interactive?.button_reply ?? message.interactive?.list_reply;
  if (choice) return { kind: 'choice', id: choice.id };
  // Só vale o contato que veio do botão da Meta: é o telefone da própria pessoa.
  const shared = message.contacts?.find((contact) => contact.origin === 'contact_request')?.phones?.[0];
  const phone = shared?.wa_id ?? shared?.phone;
  return phone ? { kind: 'contact', phone } : { kind: 'other' };
}

const digest = (value: string) => createHash('sha256').update(value).digest();
const sameText = (a: unknown, b: string) => typeof a === 'string' && timingSafeEqual(digest(a), digest(b));

/** Erro de banco traz os valores da consulta (nome, telefone) na mensagem: registra só o tipo e o código. */
function safeError(error: unknown) {
  const { name, code, cause } = error as { name?: string; code?: string; cause?: { code?: string } };
  return { name, code: code ?? cause?.code };
}

/** Conta em memória, zerando a cada janela. Basta porque a API roda numa instância só. */
function createLimiter({ max, windowMs }: { max: number; windowMs: number }) {
  let windowStart = 0;
  let counts = new Map<string, number>();
  return (key: string, now: number): boolean => {
    if (now - windowStart >= windowMs) {
      windowStart = now;
      counts = new Map();
    }
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    return count > max;
  };
}

export function whatsappRoutes(whatsapp: WhatsAppConfig, send: WhatsAppSender): FastifyPluginAsync {
  // O telefone, o ID da pessoa e o ID da mensagem (que contém o telefone) só vão para o banco embaralhados.
  const pseudonym = (value: string) => createHmac('sha256', whatsapp.appSecret).update(value).digest('hex');

  return async (app) => {
    const running = app.backgroundTasks;
    const limiters = SENDER_LIMITS.map(createLimiter);

    async function cleanUp(): Promise<void> {
      const now = app.now();
      await app.db.delete(whatsappConversations).where(lte(whatsappConversations.expiresAt, now));
      await app.db
        .delete(whatsappMessages)
        .where(lte(whatsappMessages.receivedAt, new Date(now.getTime() - MESSAGE_ID_MS)));
    }

    async function process(key: string, message: WebhookMessage): Promise<void> {
      const to: Recipient = { phone: message.from, userId: message.from_user_id };
      let result: TurnResult;
      try {
        result = await app.db.transaction(async (tx) => {
          // Uma mensagem por vez de cada pessoa: dois toques rápidos não se atropelam.
          await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`whatsapp:${key}`}))`);
          return handleTurn(
            {
              db: tx,
              config: await restaurantNow(tx, app.restaurant, app.now()),
              now: app.now(),
              ownerPhones: whatsapp.ownerPhones,
              ownerAlerts: canNotify(app.env),
            },
            { key, phone: message.from, content: readContent(message) },
          );
        });
      } catch (error) {
        app.log.error({ err: safeError(error) }, 'Falha ao processar mensagem do WhatsApp');
        result = { replies: [{ kind: 'text', text: 'Tive um problema aqui. Tente de novo daqui a pouco, por favor.' }], notices: [] };
      }

      // Só depois de gravado: ninguém recebe um código de reserva que não existe.
      for (const notice of result.notices) {
        app.notify(notice).catch((error) => app.log.error({ err: safeError(error) }, 'Falha ao avisar a dona no WhatsApp'));
      }
      try {
        for (const reply of result.replies) await send(to, reply);
      } catch (error) {
        // A mensagem do envio só tem os códigos da Meta (veja client.ts).
        app.log.error({ reason: (error as Error).message }, 'Falha ao responder no WhatsApp');
      }
    }

    function runInBackground(task: () => Promise<void>): void {
      const promise = task()
        .catch((error) => app.log.error({ err: safeError(error) }, 'Falha no bot do WhatsApp'))
        .finally(() => running.delete(promise));
      running.add(promise);
    }

    // Ao desligar (deploy novo), termina o que já respondeu 200 para a Meta.
    app.addHook('preClose', async () => void (await Promise.all(running)));
    app.addHook('onReady', () => runInBackground(cleanUp));

    // A assinatura é calculada sobre os bytes exatos, então o JSON só é lido depois de conferir.
    app.addContentTypeParser('application/json', { parseAs: 'buffer', bodyLimit: BODY_LIMIT }, (_request, body, next) =>
      next(null, body),
    );

    /** A Meta chama uma vez, ao cadastrar o endereço no painel. */
    app.get('/', async (request, reply) => {
      const query = request.query as Record<string, unknown>;
      const challenge = query['hub.challenge'];
      if (
        query['hub.mode'] !== 'subscribe' ||
        !sameText(query['hub.verify_token'], whatsapp.verifyToken) ||
        typeof challenge !== 'string'
      ) {
        return reply.status(403).send({ error: 'FORBIDDEN', message: 'Token inválido' });
      }
      return reply.type('text/plain').send(challenge);
    });

    // Todos os clientes chegam pelos IPs da Meta. Com o limite comum, um dia cheio bloquearia todo mundo:
    // aqui o limite por IP é folgado (só contra enxurrada) e o que vale é o limite por remetente.
    app.post('/', { config: { rateLimit: { max: 1000, timeWindow: '1 minute' } } }, async (request, reply) => {
      // Sem corpo, o Fastify não passa pelo leitor acima.
      const body = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
      const expected = `sha256=${createHmac('sha256', whatsapp.appSecret).update(body).digest('hex')}`;
      if (body.length === 0 || !sameText(request.headers['x-hub-signature-256'], expected)) {
        return reply.status(401).send({ error: 'INVALID_SIGNATURE', message: 'Assinatura inválida' });
      }

      const payload = JSON.parse(body.toString('utf8')) as WebhookPayload;
      const messages = (payload.entry ?? [])
        .flatMap((entry) => entry.changes ?? [])
        .filter((c) => c.field === 'messages' && c.value?.metadata?.phone_number_id === whatsapp.phoneNumberId)
        .flatMap((change) => change.value?.messages ?? []);

      // Gravar os IDs antes do 200, todos ou nenhum: se o banco falhar, a Meta reenvia; se for repetida, para aqui.
      const accepted = await app.db.transaction(async (tx) => {
        const fresh: { key: string; message: WebhookMessage }[] = [];
        for (const message of messages) {
          const sender = message.from_user_id ?? message.from;
          if (!sender || message.type === 'reaction' || message.type === 'system') continue;
          const key = pseudonym(sender);
          if (limiters.some((isOver) => isOver(key, app.now().getTime()))) continue;
          const inserted = await tx
            .insert(whatsappMessages)
            .values({ id: pseudonym(message.id), receivedAt: app.now() })
            .onConflictDoNothing()
            .returning({ id: whatsappMessages.id });
          if (inserted.length > 0) fresh.push({ key, message });
        }
        return fresh;
      });

      if (accepted.length > 0) {
        runInBackground(async () => {
          for (const { key, message } of accepted) await process(key, message);
          await cleanUp();
        });
      }
      return reply.status(200).send();
    });
  };
}
