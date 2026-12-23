import { eq } from 'drizzle-orm';
import { contact, type RestaurantConfig } from '../../config/restaurant.js';
import type { Db } from '../../db/client.js';
import { whatsappConversations } from '../../db/schema.js';
import { AppError } from '../../lib/errors.js';
import { codeSchema, nameSchema } from '../../lib/validation.js';
import { generateSlots, isWithinBookingWindow, localDateOf } from '../reservations/availability.js';
import {
  canCancel,
  cancelReservation,
  createReservation,
  findReservation,
  formatWhen,
  listActiveReservations,
  listSlots,
  newReservationMessage,
} from '../reservations/service.js';
import type { Option, OutgoingMessage } from './client.js';
import { dayLabel, parseDay, parseTime, whyNotBookable } from './dates.js';
import { nationalPhone, phoneVariants } from './phone.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const CONVERSATION_MS = 30 * MINUTE;
/** Depois de passar para uma pessoa, o bot fica quieto por 12 horas. */
const MUTED_MS = 12 * 60 * MINUTE;
/** Mensagens seguidas sem entender até passar para uma pessoa. */
const MAX_MISSES = 3;
const LIST_ROWS = 10;
/** Limite de um texto no WhatsApp. */
const TEXT_LIMIT = 4096;

export type Step =
  | 'menu'
  | 'phone'
  | 'date'
  | 'party'
  | 'time'
  | 'name'
  | 'consent'
  | 'confirm'
  | 'code'
  | 'cancel'
  | 'cancelConfirm'
  | 'muted';

/** O que a pessoa já respondeu. Some junto com a conversa. */
export interface ConversationData {
  page?: number;
  /** Para onde ir depois que a pessoa compartilhar o telefone. */
  next?: 'date' | 'code';
  phone?: string;
  date?: string;
  partySize?: number;
  startsAt?: string;
  name?: string;
  code?: string;
}

export type IncomingContent =
  | { kind: 'text'; text: string }
  | { kind: 'choice'; id: string }
  | { kind: 'contact'; phone: string }
  | { kind: 'other' };

export interface TurnInput {
  /** Identificador embaralhado da pessoa (veja routes.ts). */
  key: string;
  /** Número que a Meta informou, se informou. Só ele vale para reconhecer a dona. */
  phone?: string;
  content: IncomingContent;
}

export interface TurnResult {
  replies: OutgoingMessage[];
  /** Avisos para a dona, mandados pelo mesmo caminho das reservas do site. */
  notices: string[];
}

interface Context {
  /** Transação com a conversa travada. */
  db: Db;
  config: RestaurantConfig;
  now: Date;
  ownerPhones: string[];
  /** A dona recebe os avisos (CallMeBot configurado)? Sem isso, ninguém saberia que há um cliente esperando. */
  ownerAlerts: boolean;
}

interface Prompt {
  message: OutgoingMessage;
  /** Todas as opções do passo, inclusive as que ficaram em outra página da lista. */
  options: Option[];
}

const MENU_OPTIONS: Option[] = [
  { id: 'menu:reservar', title: 'Reservar' },
  { id: 'menu:minha', title: 'Minha reserva' },
  { id: 'menu:pessoa', title: 'Falar com o restaurante' },
  { id: 'menu:cardapio', title: 'Ver o cardápio' },
];
const MORE = 'page:more';
const FIRST = 'page:first';
const BIG_GROUP = 'party:big';

const text = (value: string): OutgoingMessage => ({ kind: 'text', text: value });
const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim();
const people = (n: number) => (n === 1 ? '1 pessoa' : `${n} pessoas`);

/** "Amanhã!" -> "amanha" */
const normalize = (value: string) =>
  oneLine(value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}:/ ]/gu, ' '));

const timeLabel = (instant: Date, config: RestaurantConfig) => formatWhen(instant, config).slice(-5);

/** A lista do WhatsApp tem no máximo 10 linhas: o resto vai para "Ver mais". */
function listPrompt(body: string, button: string, options: Option[], page = 0): Prompt {
  if (options.length <= LIST_ROWS) return { message: { kind: 'list', text: body, button, options }, options };
  const size = LIST_ROWS - 1;
  const lastPage = Math.ceil(options.length / size) - 1;
  const start = Math.min(page, lastPage) * size;
  const rows = options.slice(start, start + size);
  const hasMore = page < lastPage;
  const navigation = hasMore ? { id: MORE, title: 'Ver mais' } : { id: FIRST, title: 'Voltar ao começo' };
  return {
    message: { kind: 'list', text: body, button, options: [...rows, navigation] },
    options: [...options, navigation],
  };
}

function buttonsPrompt(body: string, options: Option[]): Prompt {
  return { message: { kind: 'buttons', text: body, options }, options };
}

const textPrompt = (body: string): Prompt => ({ message: text(body), options: [] });

function openDays({ config, now }: Context): string[] {
  return Array.from({ length: config.maxAdvanceDays + 1 }, (_, i) =>
    localDateOf(new Date(now.getTime() + i * DAY), config),
  ).filter((date) => generateSlots(date, config).some((slot) => isWithinBookingWindow(slot, now, config)));
}

async function freeSlots({ db, config, now }: Context, data: ConversationData): Promise<Option[]> {
  const slots = await listSlots(db, config, now, data.date!, data.partySize!);
  return slots
    .filter((slot) => slot.available)
    .map((slot) => ({ id: `time:${slot.startsAt.toISOString()}`, title: timeLabel(slot.startsAt, config) }));
}

/** A pergunta de cada passo. */
async function buildPrompt(ctx: Context, step: Step, data: ConversationData): Promise<Prompt> {
  const { config } = ctx;
  switch (step) {
    case 'date':
      return listPrompt(
        'Para qual dia?',
        'Escolher o dia',
        openDays(ctx).map((date) => ({ id: `date:${date}`, title: dayLabel(date) })),
        data.page,
      );
    case 'party':
      return listPrompt(
        'Para quantas pessoas?',
        'Escolher',
        [
          ...Array.from({ length: config.maxPartySize }, (_, i) => ({ id: `party:${i + 1}`, title: people(i + 1) })),
          { id: BIG_GROUP, title: `Mais de ${config.maxPartySize}` },
        ],
        data.page,
      );
    case 'time':
      return listPrompt(
        `Horários livres para ${people(data.partySize!)}, ${dayLabel(data.date!)}:`,
        'Escolher o horário',
        await freeSlots(ctx, data),
        data.page,
      );
    case 'name':
      return textPrompt('Em nome de quem fica a reserva?');
    case 'phone':
      return {
        message: { kind: 'askContact', text: 'Preciso do seu telefone para cuidar da reserva. Toque no botão para compartilhar.' },
        options: [],
      };
    case 'consent':
      return buttonsPrompt(
        `Vou guardar seu nome e telefone só para cuidar da reserva. Veja a Política de Privacidade: ${contact.siteUrl}/privacidade\n\nVocê aceita?`,
        [
          { id: 'consent:yes', title: 'Aceito' },
          { id: 'consent:no', title: 'Não aceito' },
        ],
      );
    case 'confirm':
      return buttonsPrompt(
        [
          'Confira a reserva:',
          `Nome: ${data.name}`,
          `Pessoas: ${data.partySize}`,
          `Quando: ${formatWhen(new Date(data.startsAt!), config)}`,
        ].join('\n'),
        [
          { id: 'confirm:yes', title: 'Confirmar' },
          { id: 'confirm:no', title: 'Desistir' },
        ],
      );
    case 'code':
      return textPrompt('Qual é o código da reserva? São 8 letras e números.');
    case 'cancel':
      return buttonsPrompt('Quer fazer alguma coisa com esta reserva?', [
        { id: 'cancel:ask', title: 'Cancelar reserva' },
        { id: 'cancel:back', title: 'Voltar ao menu' },
      ]);
    case 'cancelConfirm':
      return buttonsPrompt('Tem certeza de que quer cancelar? Não dá para desfazer.', [
        { id: 'cancelConfirm:yes', title: 'Sim, cancelar' },
        { id: 'cancelConfirm:no', title: 'Não, manter' },
      ]);
    case 'menu':
    case 'muted':
      return listPrompt('Como posso ajudar?', 'Ver opções', MENU_OPTIONS);
  }
}

async function ownerSummary({ db, config, now }: Context, day: 'hoje' | 'amanha'): Promise<OutgoingMessage[]> {
  const date = localDateOf(new Date(now.getTime() + (day === 'hoje' ? 0 : DAY)), config);
  const title = `📅 ${day === 'hoje' ? 'Hoje' : 'Amanhã'}, ${dayLabel(date)}`;
  const rows = await listActiveReservations(db, config, date);
  if (rows.length === 0) return [text(`${title}\nNenhuma reserva.`)];

  const total = rows.reduce((sum, r) => sum + r.partySize, 0);
  const lines = [
    title,
    ...rows.map((r) => `${timeLabel(r.startsAt, config)} - ${oneLine(r.name)} - ${people(r.partySize)}`),
    `Total: ${rows.length === 1 ? '1 reserva' : `${rows.length} reservas`}, ${people(total)}`,
  ];
  const chunks: string[] = [];
  for (const line of lines) {
    const last = chunks.at(-1);
    if (last !== undefined && last.length + line.length < TEXT_LIMIT) chunks[chunks.length - 1] = `${last}\n${line}`;
    else chunks.push(line);
  }
  return chunks.map(text);
}

/** Processa uma mensagem: lê a conversa, decide a resposta e grava o próximo passo. */
export async function handleTurn(ctx: Context, input: TurnInput): Promise<TurnResult> {
  const { db, config, now } = ctx;
  const { key, content } = input;
  const replies: OutgoingMessage[] = [];
  const notices: string[] = [];
  const done = (): TurnResult => ({ replies, notices });

  const typed = content.kind === 'text' ? normalize(content.text) : '';
  const senderPhone = input.phone ? nationalPhone(input.phone) : null;

  if ((typed === 'hoje' || typed === 'amanha') && senderPhone && ctx.ownerPhones.includes(senderPhone)) {
    replies.push(...(await ownerSummary(ctx, typed)));
    return done();
  }

  const [row] = await db.select().from(whatsappConversations).where(eq(whatsappConversations.key, key)).limit(1);
  const current = row && row.expiresAt > now ? row : undefined;
  const step = (current?.step ?? 'menu') as Step;
  const data: ConversationData = current?.data ?? {};

  async function save(next: Step, nextData: ConversationData, misses = 0): Promise<void> {
    const expiresAt = new Date(now.getTime() + (next === 'muted' ? MUTED_MS : CONVERSATION_MS));
    const values = { step: next, data: nextData, misses, expiresAt };
    await db
      .insert(whatsappConversations)
      .values({ key, ...values })
      .onConflictDoUpdate({ target: whatsappConversations.key, set: values });
  }
  async function goTo(next: Step, nextData: ConversationData, intro?: string): Promise<TurnResult> {
    if (intro) replies.push(text(intro));
    replies.push((await buildPrompt(ctx, next, nextData)).message);
    await save(next, nextData);
    return done();
  }
  async function finish(message: string): Promise<TurnResult> {
    replies.push(text(message));
    await db.delete(whatsappConversations).where(eq(whatsappConversations.key, key));
    return done();
  }
  async function handOff(reason: string): Promise<TurnResult> {
    replies.push(
      text(
        (ctx.ownerAlerts
          ? `Uma pessoa do restaurante vai te responder. Se preferir, chame direto: https://wa.me/${contact.whatsapp}`
          : `Para falar com uma pessoa, chame o restaurante neste WhatsApp: https://wa.me/${contact.whatsapp}`) +
          '\n\nPara voltar ao atendimento automático, digite "menu".',
      ),
    );
    const phone = senderPhone ? `55${senderPhone}` : (input.phone ?? (data.phone && `55${data.phone}`));
    if (ctx.ownerAlerts) {
      notices.push(
        [
          `💬 Cliente esperando resposta no WhatsApp: ${reason}`,
          phone ? `Responder: https://wa.me/${phone}` : 'O telefone não apareceu. O cliente recebeu o número do restaurante.',
        ].join('\n'),
      );
    }
    await save('muted', {});
    return done();
  }
  async function notUnderstood(hint = 'Não entendi.'): Promise<TurnResult> {
    const misses = (current?.misses ?? 0) + 1;
    if (misses >= MAX_MISSES) return handOff('o bot não entendeu as mensagens');
    replies.push(text(`${hint} Tente de novo ou digite "menu" para recomeçar.`));
    replies.push((await buildPrompt(ctx, step, data)).message);
    await save(step, data, misses);
    return done();
  }

  if (typed === 'menu') return goTo('menu', {});
  if (step === 'muted') return done();

  const prompt = await buildPrompt(ctx, step, data);
  // Quem digita o título da opção em vez de tocar nela também é entendido.
  const choice =
    content.kind === 'choice' ? content.id : prompt.options.find((o) => typed && normalize(o.title) === typed)?.id;

  // As opções do menu valem a qualquer momento, até as de uma lista antiga.
  if (choice?.startsWith('menu:')) {
    if (choice === 'menu:cardapio') return goTo('menu', {}, `Nosso cardápio: ${contact.siteUrl}/cardapio`);
    if (choice === 'menu:pessoa') return handOff('pediu para falar com o restaurante');
    if (input.phone && !senderPhone) return handOff('número de fora do Brasil');
    const next = choice === 'menu:reservar' ? 'date' : 'code';
    return senderPhone ? goTo(next, {}) : goTo('phone', { next });
  }
  if (!current) {
    return content.kind === 'choice'
      ? goTo('menu', {}, 'Essa conversa já terminou. Vamos começar de novo.')
      : goTo('menu', {}, 'Olá! 🌿 Aqui é o atendimento automático do Empório Gigi Prado.');
  }

  if (step === 'time' && prompt.options.length === 0) {
    return goTo('date', { phone: data.phone }, 'Esse dia não tem mais horário livre.');
  }
  if (choice === MORE) return goTo(step, { ...data, page: (data.page ?? 0) + 1 });
  if (choice === FIRST) return goTo(step, { ...data, page: 0 });
  if (choice && !prompt.options.some((option) => option.id === choice)) {
    // Toque numa lista antiga, ou opção que deixou de existir (ex.: o horário lotou).
    return goTo(step, { ...data, page: 0 }, 'Essa opção não está mais disponível. Escolha de novo, por favor.');
  }
  const value = choice?.slice(choice.indexOf(':') + 1);
  const phone = senderPhone ?? data.phone;

  switch (step) {
    case 'phone': {
      const shared = content.kind === 'contact' ? nationalPhone(content.phone) : null;
      if (content.kind === 'contact' && !shared) return handOff('número de fora do Brasil');
      if (!shared) return notUnderstood();
      return goTo(data.next!, { phone: shared });
    }

    case 'date': {
      const days = openDays(ctx);
      const date = value ?? parseDay(typed, localDateOf(now, config), days);
      if (!date) return notUnderstood();
      if (!days.includes(date)) return goTo('date', { phone: data.phone }, whyNotBookable(date, days, config));
      return goTo('party', { phone: data.phone, date });
    }

    case 'party': {
      const typedNumber = /^(\d{1,3})( pessoas?)?$/.exec(typed)?.[1];
      const partySize = Number(choice === BIG_GROUP ? Infinity : (value ?? typedNumber ?? 0));
      if (partySize < 1) return notUnderstood();
      if (partySize > config.maxPartySize) return handOff(`grupo com mais de ${config.maxPartySize} pessoas`);
      const nextData = { ...data, partySize, page: 0 };
      if ((await freeSlots(ctx, nextData)).length === 0) {
        return goTo('date', { phone: data.phone }, `Não há horário livre para ${people(partySize)} nesse dia.`);
      }
      return goTo('time', nextData);
    }

    case 'time': {
      const time = parseTime(typed);
      const startsAt = value ?? prompt.options.find((o) => o.title === time)?.id.slice('time:'.length);
      if (startsAt) return goTo('name', { ...data, startsAt });
      if (!time) return notUnderstood();
      return goTo('time', { ...data, page: 0 }, `Não há horário livre às ${time} nesse dia. Veja os que estão livres:`);
    }

    case 'name': {
      const name = nameSchema.safeParse(content.kind === 'text' ? oneLine(content.text) : '');
      if (!name.success) return notUnderstood('Preciso de um nome com 2 a 100 letras.');
      return goTo('consent', { ...data, name: name.data });
    }

    case 'consent':
      if (!value) return notUnderstood();
      if (value === 'no') return finish('Tudo bem, não guardei seus dados e a reserva não foi feita.');
      return goTo('confirm', data);

    case 'confirm': {
      if (!value) return notUnderstood();
      if (value === 'no') return finish('Tudo bem, a reserva não foi feita. Quando quiser, é só chamar.');
      try {
        const reservation = await createReservation(db, config, now, {
          name: data.name!,
          phone: phone!,
          partySize: data.partySize!,
          startsAt: new Date(data.startsAt!),
          // Só chega neste passo quem tocou em "Aceito" no anterior.
          privacyAccepted: true,
        });
        notices.push(newReservationMessage(reservation, config, 'WhatsApp'));
        return finish(
          `Reserva confirmada! 🌿\nQuando: ${formatWhen(reservation.startsAt, config)}\nPessoas: ${reservation.partySize}\n` +
            `Código: ${reservation.code}\n\nGuarde o código para consultar ou cancelar por aqui.`,
        );
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        // Lotou (ou passou da hora) enquanto a pessoa respondia: oferece o que ainda está livre.
        const retry = { phone: data.phone, date: data.date, partySize: data.partySize };
        return (await freeSlots(ctx, retry)).length > 0
          ? goTo('time', retry, `${error.message}.`)
          : goTo('date', { phone: data.phone }, `${error.message}. Esse dia não tem mais horário livre.`);
      }
    }

    case 'code': {
      const code = codeSchema.safeParse(content.kind === 'text' ? content.text : '');
      if (!code.success) return notUnderstood('Esse código não parece certo.');
      try {
        const reservation = await findReservation(db, code.data, phoneVariants(phone!));
        const details = [
          `Nome: ${reservation.name}`,
          `Pessoas: ${reservation.partySize}`,
          `Quando: ${formatWhen(reservation.startsAt, config)}`,
        ].join('\n');
        if (reservation.status === 'cancelled') return finish(`${details}\n\nEsta reserva está cancelada.`);
        if (!canCancel(reservation, now)) return finish(`${details}\n\nEsta reserva não pode mais ser cancelada por aqui.`);
        return goTo('cancel', { phone: data.phone, code: code.data }, details);
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        return notUnderstood('Não achei uma reserva com esse código feita com este número de telefone.');
      }
    }

    case 'cancel':
      if (!value) return notUnderstood();
      return value === 'ask' ? goTo('cancelConfirm', data) : goTo('menu', {});

    case 'cancelConfirm': {
      if (!value) return notUnderstood();
      if (value === 'no') return finish('Certo, sua reserva continua valendo.');
      try {
        await cancelReservation(db, now, await findReservation(db, data.code!, phoneVariants(phone!)));
        return finish('Reserva cancelada. Quando quiser voltar, é só chamar. 🌿');
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        return finish(`${error.message}.`);
      }
    }

    default:
      return notUnderstood();
  }
}
