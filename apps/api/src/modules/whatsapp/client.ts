import type { Env } from '../../env.js';
import { nationalPhone, parseOwnerPhones, phoneVariants } from './phone.js';

const GRAPH_URL = 'https://graph.facebook.com/v27.0';
/** "Recipient phone number not in allowed list": só acontece com o número de teste. */
const NOT_IN_ALLOWED_LIST = 131030;

export interface WhatsAppConfig {
  token: string;
  phoneNumberId: string;
  appSecret: string;
  verifyToken: string;
  ownerPhones: string[];
}

/** Sem as quatro chaves, devolve null e o bot fica desligado. */
export function whatsappConfig(env: Env): WhatsAppConfig | null {
  const {
    WHATSAPP_TOKEN: token,
    WHATSAPP_PHONE_NUMBER_ID: phoneNumberId,
    WHATSAPP_APP_SECRET: appSecret,
    WHATSAPP_VERIFY_TOKEN: verifyToken,
  } = env;
  if (!token || !phoneNumberId || !appSecret || !verifyToken) return null;
  return { token, phoneNumberId, appSecret, verifyToken, ownerPhones: parseOwnerPhones(env.WHATSAPP_OWNER_PHONES) };
}

export interface Option {
  id: string;
  title: string;
}

/** Limites da Meta: 3 botões de 20 letras; lista com 10 linhas de 24 letras. */
export type OutgoingMessage =
  | { kind: 'text'; text: string }
  | { kind: 'buttons'; text: string; options: Option[] }
  | { kind: 'list'; text: string; button: string; options: Option[] }
  /** Botão da Meta que pede o telefone de quem usa nome de usuário. */
  | { kind: 'askContact'; text: string };

/** Quem usa nome de usuário no WhatsApp pode chegar só com o ID da Meta, sem telefone. */
export interface Recipient {
  phone?: string;
  userId?: string;
}

export type WhatsAppSender = (to: Recipient, message: OutgoingMessage) => Promise<void>;

function toPayload(message: OutgoingMessage) {
  if (message.kind === 'text') return { type: 'text', text: { body: message.text } };

  const body = { text: message.text };
  if (message.kind === 'askContact') {
    return { type: 'interactive', interactive: { type: 'request_contact_info', body, action: { name: 'request_contact_info' } } };
  }
  if (message.kind === 'buttons') {
    const buttons = message.options.map((reply) => ({ type: 'reply', reply }));
    return { type: 'interactive', interactive: { type: 'button', body, action: { buttons } } };
  }
  return {
    type: 'interactive',
    interactive: {
      type: 'list',
      body,
      action: { button: message.button, sections: [{ title: 'Opções', rows: message.options }] },
    },
  };
}

export function createWhatsAppSender(config: WhatsAppConfig): WhatsAppSender {
  async function post(address: { to: string } | { recipient: string }, message: OutgoingMessage) {
    const response = await fetch(`${GRAPH_URL}/${config.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        ...address,
        ...toPayload(message),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (response.ok) return null;
    const body = (await response.json().catch(() => null)) as { error?: { code?: number } } | null;
    return { status: response.status, code: body?.error?.code };
  }

  return async (to, message) => {
    let failure = await post(to.phone ? { to: to.phone } : { recipient: to.userId! }, message);

    // O número de teste compara letra por letra com a lista do painel, onde o celular está com o 9.
    if (failure?.code === NOT_IN_ALLOWED_LIST && to.phone) {
      const phone = nationalPhone(to.phone);
      const other = phone && phoneVariants(phone).find((variant) => `55${variant}` !== to.phone);
      if (other) failure = await post({ to: `55${other}` }, message);
    }
    // Só os códigos: o texto do erro da Meta pode trazer o telefone.
    if (failure) throw new Error(`Meta respondeu ${failure.status} (código ${failure.code ?? 'desconhecido'})`);
  };
}
