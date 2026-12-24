import { createHmac } from 'node:crypto';
import type { AppDeps } from '../src/app.js';
import type { Option, OutgoingMessage, Recipient } from '../src/modules/whatsapp/client.js';
import { createTestApp, type TestContext } from './helpers.js';

export const OWNER = '5522999990000';
const PHONE_NUMBER_ID = '100200300';
const APP_SECRET = 'segredo-de-teste-do-app';

export const whatsappEnv = {
  WHATSAPP_TOKEN: 'token-de-teste',
  WHATSAPP_PHONE_NUMBER_ID: PHONE_NUMBER_ID,
  WHATSAPP_APP_SECRET: APP_SECRET,
  WHATSAPP_VERIFY_TOKEN: 'verificacao-de-teste',
  WHATSAPP_OWNER_PHONES: '+55 (22) 99999-0000',
  // Só para o bot saber que a dona recebe avisos: quem envia é o notify de mentira.
  CALLMEBOT_PHONE: '+5522999990000',
  CALLMEBOT_APIKEY: 'chave-de-teste',
};

/** Quem escreve: telefone, ID da Meta, ou os dois. */
export type Sender = string | { phone?: string; userId?: string };

export const optionsOf = (message?: OutgoingMessage): Option[] => (message && 'options' in message ? message.options : []);

/** Faz o papel da Meta: manda webhooks assinados para a API e guarda as respostas do bot. */
export async function createFakeWhatsApp(options: Parameters<typeof createTestApp>[0] = {}) {
  const sent: { to: Recipient; message: OutgoingMessage }[] = [];
  const notices: string[] = [];
  const send: AppDeps['sendWhatsApp'] = async (to, message) => void sent.push({ to, message });
  const ctx: TestContext = await createTestApp({
    notify: async (text) => void notices.push(text),
    sendWhatsApp: send,
    ...options,
    env: { ...whatsappEnv, ...options.env },
  });
  let nextId = 0;

  function payload(from: Sender, content: Record<string, unknown>, id = `wamid.${++nextId}`, phoneNumberId = PHONE_NUMBER_ID) {
    const sender = typeof from === 'string' ? { phone: from } : from;
    const message = { id, timestamp: '0', from: sender.phone, from_user_id: sender.userId, ...content };
    const value = { messaging_product: 'whatsapp', metadata: { phone_number_id: phoneNumberId }, messages: [message] };
    return { object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'messages', value }] }] };
  }

  /** Entrega um webhook e espera o bot terminar. */
  async function post(body: unknown, signature?: string) {
    const raw = JSON.stringify(body);
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/webhooks/whatsapp',
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': signature ?? `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`,
      },
      payload: raw,
    });
    await Promise.all(ctx.app.backgroundTasks);
    return response;
  }

  async function receive(from: Sender, content: Record<string, unknown>): Promise<OutgoingMessage[]> {
    const before = sent.length;
    await post(payload(from, content));
    return sent.slice(before).map((item) => item.message);
  }

  return {
    ctx,
    sent,
    notices,
    payload,
    post,
    write: (from: Sender, body: string) => receive(from, { type: 'text', text: { body } }),
    tap: (from: Sender, id: string) => receive(from, { type: 'interactive', interactive: { type: 'list_reply', list_reply: { id } } }),
    receive,
  };
}
