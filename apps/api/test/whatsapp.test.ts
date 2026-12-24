import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { reservations, whatsappConversations, whatsappMessages } from '../src/db/schema.js';
import { createWhatsAppSender, whatsappConfig } from '../src/modules/whatsapp/client.js';
import { parseDay } from '../src/modules/whatsapp/dates.js';
import { nationalPhone, parseOwnerPhones, phoneVariants } from '../src/modules/whatsapp/phone.js';
import { createTestApp, testEnv, type TestContext } from './helpers.js';
import { createFakeWhatsApp, optionsOf, OWNER, whatsappEnv, type Sender } from './whatsapp-helpers.js';

// Quarta-feira, 07/10/2026, 09:00 em Brasília. No restaurante de teste cabem 6 pessoas (veja fixtures.ts).
const NOW = new Date('2026-10-07T09:00:00-03:00');
const MINUTE = 60_000;
// O mesmo celular: como a Meta manda (sem o nono dígito) e como fica salvo.
const CUSTOMER = '552288887777';
const CUSTOMER_SAVED = '22988887777';
const DAY = '2026-10-08';
const SLOT = `time:${new Date(`${DAY}T20:00:00-03:00`).toISOString()}`;

// Um banco para o arquivo todo; a API é nova em cada teste.
let database: TestContext;
let bot: Awaited<ReturnType<typeof createFakeWhatsApp>>;
beforeAll(async () => {
  database = await createTestApp();
});
afterAll(() => database.close());
beforeEach(async () => {
  bot = await createFakeWhatsApp({ now: NOW, db: database.db });
});
afterEach(async () => {
  await bot.ctx.close();
  for (const table of [reservations, whatsappConversations, whatsappMessages]) await database.db.delete(table);
  vi.unstubAllGlobals();
});

const wait = (ms: number) => void (bot.ctx.clock.now = new Date(bot.ctx.clock.now.getTime() + ms));
const allReservations = () => bot.ctx.db.select().from(reservations);
const lastText = () => bot.sent.at(-1)!.message.text;

const reserveOnSite = (body: Record<string, unknown> = {}) =>
  bot.ctx.app.inject({
    method: 'POST',
    url: '/api/reservations',
    payload: {
      name: 'Ana do Site',
      phone: '(22) 98888-7777',
      partySize: 2,
      startsAt: `${DAY}T20:00:00-03:00`,
      acceptPrivacy: true,
      ...body,
    },
  });

/** Vai até o resumo, faltando só confirmar. */
async function goToSummary(from: Sender = CUSTOMER, partySize = 4) {
  await bot.write(from, 'oi');
  await bot.tap(from, 'menu:reservar');
  await bot.tap(from, `date:${DAY}`);
  await bot.tap(from, `party:${partySize}`);
  await bot.tap(from, SLOT);
  await bot.write(from, 'João da Silva');
  return bot.tap(from, 'consent:yes');
}

describe('reserva pelo bot', () => {
  it('do "oi" até o código, com aviso para a dona', async () => {
    const [hello, menu] = await bot.write(CUSTOMER, 'oi');
    expect(hello!.text).toContain('Empório Gigi Prado');
    expect(optionsOf(menu).map((o) => o.title)).toEqual([
      'Reservar',
      'Minha reserva',
      'Falar com o restaurante',
      'Ver o cardápio',
    ]);

    const days = optionsOf((await bot.tap(CUSTOMER, 'menu:reservar'))[0]);
    expect(days[0]).toEqual({ id: 'date:2026-10-07', title: 'quarta-feira, 07/10' });
    const people = optionsOf((await bot.tap(CUSTOMER, `date:${DAY}`))[0]);
    expect(people.at(-1)!.title).toBe('Mais de 6');
    const times = optionsOf((await bot.write(CUSTOMER, '4'))[0]);
    expect(times[0]!.title).toBe('11:00');
    await bot.tap(CUSTOMER, SLOT);
    const [consent] = await bot.write(CUSTOMER, '  João\nda Silva ');
    expect(consent!.text).toContain('/privacidade');
    const [summary] = await bot.tap(CUSTOMER, 'consent:yes');
    expect(summary!.text).toMatch(/João da Silva[\s\S]*4[\s\S]*08\/10,? 20:00/);
    expect(await allReservations()).toHaveLength(0);

    const [confirmed] = await bot.tap(CUSTOMER, 'confirm:yes');
    const [saved] = await allReservations();
    expect(saved).toMatchObject({ name: 'João da Silva', phone: CUSTOMER_SAVED, partySize: 4, status: 'confirmed' });
    expect(confirmed!.text).toContain(saved!.code);
    expect(bot.notices).toEqual([expect.stringContaining('Nova reserva pelo WhatsApp')]);
    // Terminou: nome e escolhas não ficam guardados na conversa.
    expect(await bot.ctx.db.select().from(whatsappConversations)).toHaveLength(0);
  });

  it('nenhuma lista passa dos limites da Meta, e dá para chegar a todos os dias e horários', async () => {
    await bot.write(CUSTOMER, 'oi');
    const seen = new Set<string>();
    let [message] = await bot.tap(CUSTOMER, 'menu:reservar');
    while (optionsOf(message).some((o) => o.id === 'page:more')) {
      optionsOf(message).forEach((o) => seen.add(o.id));
      [message] = await bot.tap(CUSTOMER, 'page:more');
    }
    optionsOf(message).forEach((o) => seen.add(o.id));
    expect([...seen].filter((id) => id.startsWith('date:'))).toHaveLength(25); // 30 dias, sem segundas e sem o feriado
    // Um dia da primeira página continua valendo, mesmo com a última aberta.
    await bot.tap(CUSTOMER, `date:${DAY}`);
    await bot.tap(CUSTOMER, 'party:2');
    expect(optionsOf(bot.sent.at(-1)!.message)).toHaveLength(10);

    for (const { message: m } of bot.sent) {
      expect(optionsOf(m).length).toBeLessThanOrEqual(m.kind === 'buttons' ? 3 : 10);
      for (const o of optionsOf(m)) expect(o.title.length).toBeLessThanOrEqual(m.kind === 'buttons' ? 20 : 24);
    }
  });

  it('se o horário lota no meio da conversa, avisa e oferece outros', async () => {
    await goToSummary();
    expect((await reserveOnSite({ partySize: 3 })).statusCode).toBe(201);

    const [notice, times] = await bot.tap(CUSTOMER, 'confirm:yes');
    expect(notice!.text).toMatch(/lotado/);
    expect(optionsOf(times).length).toBeGreaterThan(0);
    expect(optionsOf(times).map((o) => o.id)).not.toContain(SLOT);
    expect(await allReservations()).toHaveLength(1); // só a do site
  });

  it('dois clientes confirmando juntos não passam da lotação', async () => {
    const other = '5522977776666';
    await goToSummary(CUSTOMER);
    await goToSummary(other);
    await Promise.all([bot.tap(CUSTOMER, 'confirm:yes'), bot.tap(other, 'confirm:yes')]);
    expect(await allReservations()).toHaveLength(1);
  });

  it('sem o aceite, nada é guardado', async () => {
    await bot.write(CUSTOMER, 'oi');
    await bot.tap(CUSTOMER, 'menu:reservar');
    await bot.tap(CUSTOMER, `date:${DAY}`);
    await bot.tap(CUSTOMER, 'party:2');
    await bot.tap(CUSTOMER, SLOT);
    await bot.write(CUSTOMER, 'João');
    // Pular o aceite com um toque inventado também não funciona.
    await bot.tap(CUSTOMER, 'confirm:yes');
    expect(await allReservations()).toHaveLength(0);
    await bot.tap(CUSTOMER, 'consent:no');
    expect(await allReservations()).toHaveLength(0);
    expect(await bot.ctx.db.select().from(whatsappConversations)).toHaveLength(0);
  });

  it('quem usa nome de usuário (sem telefone) compartilha o contato antes', async () => {
    const from = { userId: 'BR.123' };
    await bot.write(from, 'oi');
    const [ask] = await bot.tap(from, 'menu:reservar');
    expect(ask!.kind).toBe('askContact');

    // Contato de outra pessoa, mandado pela agenda, não vale.
    const contact = (origin: string) => ({ type: 'contacts', contacts: [{ origin, phones: [{ wa_id: CUSTOMER }] }] });
    expect((await bot.receive(from, contact('other')))[0]!.text).toMatch(/Não entendi/);

    const [days] = await bot.receive(from, contact('contact_request'));
    expect(days!.text).toBe('Para qual dia?');
    await bot.tap(from, `date:${DAY}`);
    await bot.tap(from, 'party:2');
    await bot.tap(from, SLOT);
    await bot.write(from, 'João');
    await bot.tap(from, 'consent:yes');
    await bot.tap(from, 'confirm:yes');
    expect((await allReservations())[0]).toMatchObject({ phone: CUSTOMER_SAVED });
    expect(bot.sent.at(-1)!.to).toEqual({ phone: undefined, userId: 'BR.123' });
  });
});

describe('dia e horário digitados', () => {
  const askDay = async (from: Sender = CUSTOMER) => {
    await bot.write(from, 'menu');
    await bot.tap(from, 'menu:reservar');
  };
  const chosen = async () => (await bot.ctx.db.select().from(whatsappConversations))[0]!;

  // Hoje é quarta, 07/10/2026.
  it.each([
    ['hoje', '2026-10-07'],
    ['Amanhã', '2026-10-08'],
    ['sexta', '2026-10-09'],
    ['Sexta-feira', '2026-10-09'],
    ['no sábado', '2026-10-10'],
    ['quarta', '2026-10-07'],
    ['25/10', '2026-10-25'],
    ['dia 25', '2026-10-25'],
    ['dia 3', '2026-11-03'],
  ])('dia "%s"', async (typed, date) => {
    await askDay();
    expect((await bot.write(CUSTOMER, typed))[0]!.text).toBe('Para quantas pessoas?');
    expect(await chosen()).toMatchObject({ step: 'party', data: { date } });
  });

  it.each([
    ['segunda', /Não abrimos segunda-feira, 12\/10\./],
    ['15/10', /Não abrimos quinta-feira, 15\/10 \(Feriado fechado\)/],
    ['25/12', /25\/12, não dá para reservar por aqui\. As reservas vão de 07\/10 a 05\/11/],
    ['06/10', /As reservas vão de 07\/10/],
  ])('dia "%s": explica e mostra a lista de novo', async (typed, reason) => {
    await askDay();
    // Entendeu o pedido, então não conta como mensagem não entendida.
    for (let i = 0; i < 3; i++) {
      const [why, days] = await bot.write(CUSTOMER, typed);
      expect(why!.text).toMatch(reason);
      expect(optionsOf(days)[0]!.id).toBe('date:2026-10-07');
    }
  });

  it('hoje, depois que passou da hora: explica; e "quarta" vira a da semana que vem', async () => {
    wait(13 * 60 * MINUTE); // 22:00
    await askDay();
    expect((await bot.write(CUSTOMER, 'hoje'))[0]!.text).toMatch(/As reservas vão de 08\/10/);
    await bot.write(CUSTOMER, 'quarta');
    expect((await chosen()).data.date).toBe('2026-10-14');
  });

  it.each(['31/02', '10/13', 'dia 40', 'qualquer dia'])('"%s" não é um dia', async (typed) => {
    await askDay();
    expect((await bot.write(CUSTOMER, typed))[0]!.text).toMatch(/Não entendi/);
  });

  it('na virada do ano, entende o mês e o ano certos', () => {
    expect(parseDay('05/01', '2026-12-23', [])).toBe('2027-01-05');
    expect(parseDay('dia 5', '2026-12-23', [])).toBe('2027-01-05');
    expect(parseDay('dia 31', '2027-02-10', [])).toBe('2027-03-31');
  });

  it.each([
    ['13h', '13:00'],
    ['13:00', '13:00'],
    ['13h30', '13:30'],
    ['às 13', '13:00'],
    ['Às 13:30h', '13:30'],
  ])('horário "%s"', async (typed, time) => {
    await askDay();
    await bot.write(CUSTOMER, 'amanhã');
    await bot.write(CUSTOMER, '2');
    expect((await bot.write(CUSTOMER, typed))[0]!.text).toMatch(/Em nome de quem/);
    expect((await chosen()).data.startsAt).toBe(new Date(`${DAY}T${time}:00-03:00`).toISOString());
  });

  it('horário lotado ou fora da grade: explica e mostra os livres', async () => {
    await reserveOnSite({ startsAt: `${DAY}T13:00:00-03:00`, partySize: 6 });
    await askDay();
    await bot.write(CUSTOMER, 'amanhã');
    await bot.write(CUSTOMER, '2');
    for (const [typed, time] of [['13h', '13:00'], ['12h10', '12:10'], ['às 3', '03:00']] as const) {
      const [why, times] = await bot.write(CUSTOMER, typed);
      expect(why!.text).toContain(`Não há horário livre às ${time}`);
      expect(optionsOf(times).length).toBeGreaterThan(0);
    }
    expect((await bot.write(CUSTOMER, '99h'))[0]!.text).toMatch(/Não entendi/);
  });

  it('para a dona, "hoje" e "amanhã" são o resumo, mesmo no meio de uma reserva', async () => {
    await reserveOnSite();
    await askDay(OWNER);
    expect((await bot.write(OWNER, 'amanhã'))[0]!.text).toContain('Total: 1 reserva');
    expect((await bot.write(OWNER, 'hoje'))[0]!.text).toContain('Nenhuma reserva');
    // A reserva dela continua de onde parou.
    expect((await bot.write(OWNER, 'sexta'))[0]!.text).toBe('Para quantas pessoas?');
  });
});

describe('minha reserva', () => {
  async function openReservation(from: Sender, code: string) {
    await bot.write(from, 'menu');
    await bot.tap(from, 'menu:minha');
    return bot.write(from, code);
  }

  it('consulta e cancela uma reserva feita no site, só depois de confirmar', async () => {
    const { code } = (await reserveOnSite()).json();
    const [details] = await openReservation(CUSTOMER, code.toLowerCase());
    expect(details!.text).toContain('Ana do Site');

    await bot.tap(CUSTOMER, 'cancel:ask');
    expect((await allReservations())[0]!.status).toBe('confirmed');
    await bot.tap(CUSTOMER, 'cancelConfirm:yes');
    expect((await allReservations())[0]!.status).toBe('cancelled');
    expect(lastText()).toMatch(/cancelada/);
  });

  it('acha a reserva que foi digitada sem o nono dígito', async () => {
    const { code } = (await reserveOnSite({ phone: '22 8888-7777' })).json();
    expect((await openReservation('5522988887777', code))[0]!.text).toContain('Ana do Site');
  });

  it('com o código de outra pessoa, não mostra nada', async () => {
    const { code } = (await reserveOnSite()).json();
    const replies = await openReservation('5522977776666', code);
    expect(JSON.stringify(replies)).not.toContain('Ana');
    expect(replies[0]!.text).toMatch(/Não achei/);
  });
});

describe('passar para uma pessoa', () => {
  it('grupo grande: avisa, chama a dona e fica quieto por 12 horas', async () => {
    await bot.write(CUSTOMER, 'oi');
    await bot.tap(CUSTOMER, 'menu:reservar');
    await bot.tap(CUSTOMER, `date:${DAY}`);
    const [handOff] = await bot.write(CUSTOMER, '12');
    expect(handOff!.text).toContain('Uma pessoa do restaurante vai te responder');
    expect(bot.notices).toEqual([expect.stringContaining(`https://wa.me/55${CUSTOMER_SAVED}`)]);

    wait(11 * 60 * MINUTE);
    expect(await bot.write(CUSTOMER, 'alguém aí?')).toEqual([]);
    wait(61 * MINUTE);
    expect(await bot.write(CUSTOMER, 'oi')).toHaveLength(2);
  });

  it('só a terceira mensagem seguida sem entender passa para uma pessoa, e "menu" recomeça', async () => {
    await bot.write(CUSTOMER, 'oi');
    expect((await bot.write(CUSTOMER, 'blá'))[0]!.text).toMatch(/Não entendi/);
    expect((await bot.write(CUSTOMER, 'blá'))[0]!.text).toMatch(/Não entendi/);
    expect(bot.notices).toEqual([]);
    expect((await bot.receive(CUSTOMER, { type: 'audio' }))[0]!.text).toMatch(/Uma pessoa/);
    expect(await bot.write(CUSTOMER, 'oi')).toEqual([]);
    expect(optionsOf((await bot.write(CUSTOMER, ' MENU! '))[0])).toHaveLength(4);
  });

  it('acertar no meio zera a contagem', async () => {
    await bot.write(CUSTOMER, 'oi');
    await bot.write(CUSTOMER, 'blá');
    await bot.write(CUSTOMER, 'blá');
    await bot.write(CUSTOMER, 'reservar');
    expect((await bot.write(CUSTOMER, 'blá'))[0]!.text).toMatch(/Não entendi/);
    expect((await bot.write(CUSTOMER, 'blá'))[0]!.text).toMatch(/Não entendi/);
  });

  it('sem o CallMeBot, não promete resposta: manda o link do restaurante', async () => {
    await bot.ctx.close();
    bot = await createFakeWhatsApp({ now: NOW, db: database.db, env: { CALLMEBOT_APIKEY: '' } });
    await bot.write(CUSTOMER, 'oi');
    const [handOff] = await bot.tap(CUSTOMER, 'menu:pessoa');
    expect(handOff!.text).not.toMatch(/vai te responder/);
    expect(handOff!.text).toContain('https://wa.me/5522992339210');
    expect(bot.notices).toEqual([]);
  });
});

it('a conversa expira em 30 minutos', async () => {
  await goToSummary();
  wait(30 * MINUTE);
  const [expired] = await bot.tap(CUSTOMER, 'confirm:yes');
  expect(expired!.text).toMatch(/já terminou/);
  expect(await allReservations()).toHaveLength(0);
});

describe('comandos da dona', () => {
  beforeEach(async () => {
    await reserveOnSite({ name: 'Bia', startsAt: `${DAY}T20:00:00-03:00` });
    await reserveOnSite({ name: 'Ana', startsAt: `${DAY}T12:00:00-03:00`, partySize: 3 });
    const { code } = (await reserveOnSite({ name: 'Cancelada', startsAt: `${DAY}T13:30:00-03:00` })).json();
    await bot.ctx.db.update(reservations).set({ status: 'cancelled' }).where(eq(reservations.code, code));
  });

  it('"amanhã" lista horário, nome, pessoas e total; "hoje" sem reservas também responde', async () => {
    const [list] = await bot.write(OWNER, 'Amanhã');
    expect(list!.text).toBe(
      '📅 Amanhã, quinta-feira, 08/10\n12:00 - Ana - 3 pessoas\n20:00 - Bia - 2 pessoas\nTotal: 2 reservas, 5 pessoas',
    );
    expect((await bot.write(OWNER, 'hoje'))[0]!.text).toContain('Nenhuma reserva');
    // A Meta pode mandar o número da dona sem o nono dígito.
    expect((await bot.write('552299990000', 'amanha'))[0]!.text).toContain('Bia');
  });

  it('número não autorizado não recebe nada', async () => {
    const stolen = { type: 'contacts', contacts: [{ origin: 'contact_request', phones: [{ wa_id: OWNER }] }] };
    const hidden = { userId: 'BR.999' };
    await bot.write(CUSTOMER, 'amanhã');
    await bot.write(CUSTOMER, 'hoje');
    // Sem telefone informado pela Meta, nem compartilhando o contato da dona.
    await bot.write(hidden, 'oi');
    await bot.tap(hidden, 'menu:reservar');
    await bot.receive(hidden, stolen);
    await bot.write(hidden, 'amanhã');
    expect(JSON.stringify(bot.sent)).not.toMatch(/Ana|Bia|Total/);
  });
});

describe('webhook', () => {
  it('confere o token no cadastro', async () => {
    const verify = (token: string) =>
      bot.ctx.app.inject({
        url: '/api/webhooks/whatsapp',
        query: { 'hub.mode': 'subscribe', 'hub.verify_token': token, 'hub.challenge': '1158201444' },
      });
    const ok = await verify(whatsappEnv.WHATSAPP_VERIFY_TOKEN);
    expect([ok.statusCode, ok.body]).toEqual([200, '1158201444']);
    expect((await verify('errado')).statusCode).toBe(403);
  });

  it('assinatura inválida é recusada e nada acontece', async () => {
    const body = bot.payload(CUSTOMER, { type: 'text', text: { body: 'oi' } });
    for (const signature of ['sha256=abc', 'sha256=' + '0'.repeat(64), '']) {
      expect((await bot.post(body, signature)).statusCode).toBe(401);
    }
    const empty = await bot.ctx.app.inject({ method: 'POST', url: '/api/webhooks/whatsapp' });
    expect(empty.statusCode).toBe(401);
    expect(bot.sent).toHaveLength(0);
    expect(await bot.ctx.db.select().from(whatsappMessages)).toHaveLength(0);
  });

  it('mensagem repetida é respondida uma vez só, mesmo chegando junto', async () => {
    const body = bot.payload(CUSTOMER, { type: 'text', text: { body: 'oi' } }, 'wamid.repetida');
    const results = await Promise.all([bot.post(body), bot.post(body), bot.post(body)]);
    expect(results.map((r) => r.statusCode)).toEqual([200, 200, 200]);
    expect(bot.sent).toHaveLength(2); // saudação + menu
  });

  it('o limite por IP do site não vale para a Meta, que manda todos os clientes', async () => {
    await bot.ctx.close();
    bot = await createFakeWhatsApp({ now: NOW, db: database.db, rateLimit: true });
    const body = bot.payload(CUSTOMER, { type: 'text', text: { body: 'oi' } }, 'wamid.x');
    for (let i = 0; i < 301; i++) expect((await bot.post(body)).statusCode).toBe(200);
  });

  it('ignora avisos de entrega e mensagens de outro número', async () => {
    const statuses = { entry: [{ changes: [{ field: 'messages', value: { statuses: [{ id: 'x' }] } }] }] };
    expect((await bot.post(statuses)).statusCode).toBe(200);
    expect((await bot.post(bot.payload(CUSTOMER, { type: 'text', text: { body: 'oi' } }, 'a', '999'))).statusCode).toBe(200);
    expect(bot.sent).toHaveLength(0);
  });

  it('um remetente insistente é ignorado sem atrapalhar os outros', async () => {
    for (let i = 0; i < 25; i++) await bot.write(CUSTOMER, 'menu');
    expect(bot.sent).toHaveLength(20);
    expect(await bot.write('5522977776666', 'menu')).toHaveLength(1);

    // No minuto seguinte volta, até o limite do dia (100, contando só o que passou do limite por minuto).
    for (let minute = 0; minute < 5; minute++) {
      wait(MINUTE);
      for (let i = 0; i < 20; i++) await bot.write(CUSTOMER, 'menu');
    }
    expect(bot.sent).toHaveLength(100 + 1);
  });

  it('nem o banco do bot nem os logs guardam telefone, nome ou mensagem', async () => {
    const lines: string[] = [];
    await bot.ctx.close();
    bot = await createFakeWhatsApp({
      now: NOW,
      db: database.db,
      logStream: { write: (line) => void lines.push(line) },
      sendWhatsApp: async () => Promise.reject(new Error('Meta respondeu 500')),
    });
    await goToSummary();
    await bot.ctx.app.inject({ url: '/api/webhooks/whatsapp?hub.verify_token=segredo-digitado' });

    const [conversation] = await bot.ctx.db.select().from(whatsappConversations);
    expect(conversation!.key).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify([conversation, await bot.ctx.db.select().from(whatsappMessages)])).not.toMatch(/8888|wamid/);
    const log = lines.join('\n');
    expect(log).toContain('Falha ao responder no WhatsApp');
    expect(log).not.toMatch(/8888|João|segredo-digitado|wamid/);
  });
});

it('sem as chaves, o bot não existe e a API funciona igual', async () => {
  const ctx = await createTestApp({ env: { ...whatsappEnv, WHATSAPP_APP_SECRET: '' } });
  expect((await ctx.app.inject({ method: 'POST', url: '/api/webhooks/whatsapp', payload: {} })).statusCode).toBe(404);
  expect((await ctx.app.inject({ url: '/api/health' })).statusCode).toBe(200);
  await ctx.close();
});

describe('nono dígito', () => {
  it('iguala os formatos, sem mexer em fixo nem em número de fora', () => {
    expect(nationalPhone('552288887777')).toBe('22988887777');
    expect(nationalPhone('5522988887777')).toBe('22988887777');
    expect(nationalPhone('552225251234')).toBe('2225251234');
    expect(nationalPhone('351912345678')).toBeNull();
    expect(phoneVariants('22988887777')).toEqual(['22988887777', '2288887777']);
    expect(phoneVariants('2225251234')).toEqual(['2225251234']);
    expect(parseOwnerPhones('+55 (22) 99999-0000, 55 99999-1111,')).toEqual(['22999990000', '55999991111']);
  });
});

describe('envio pela API da Meta', () => {
  const send = createWhatsAppSender(whatsappConfig({ ...testEnv, ...whatsappEnv })!);
  const bodyOf = (call: unknown[]) => JSON.parse((call[1] as RequestInit).body as string);

  it('monta a chamada e tenta com o nono dígito se o número de teste recusar', async () => {
    const refused = new Response(JSON.stringify({ error: { code: 131030, message: 'x' } }), { status: 400 });
    const fetchMock = vi.fn().mockResolvedValueOnce(refused).mockResolvedValueOnce(new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);
    await send({ phone: CUSTOMER }, { kind: 'text', text: 'oi' });

    expect(fetchMock.mock.calls[0]![0]).toMatch(/^https:\/\/graph\.facebook\.com\/v\d+\.0\/100200300\/messages$/);
    expect(bodyOf(fetchMock.mock.calls[0]!)).toMatchObject({ to: CUSTOMER, type: 'text', text: { body: 'oi' } });
    expect(bodyOf(fetchMock.mock.calls[1]!).to).toBe('5522988887777');
  });

  it('sem telefone usa o ID da pessoa, e o erro não leva o texto da Meta', async () => {
    const error = new Response(JSON.stringify({ error: { code: 100, message: `falhou para ${CUSTOMER}` } }), { status: 400 });
    const fetchMock = vi.fn().mockResolvedValue(error);
    vi.stubGlobal('fetch', fetchMock);
    await expect(send({ userId: 'BR.123' }, { kind: 'text', text: 'oi' })).rejects.toThrow('Meta respondeu 400 (código 100)');
    expect(bodyOf(fetchMock.mock.calls[0]!)).toMatchObject({ recipient: 'BR.123' });
  });
});
