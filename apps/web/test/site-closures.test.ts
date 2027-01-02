// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error o jsdom vem sem tipos, e só este teste usa direto
import { JSDOM } from 'jsdom';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Monta o site de verdade (site/gerar.mjs), abre no jsdom num dia escolhido e responde /api/closures no lugar da API.

interface Period {
  from: string;
  until: string;
  reason: string;
}
type Answer = { status?: number; list?: Period[]; copy?: boolean } | 'offline';

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'emporio-site-'));
  execFileSync(process.execPath, ['--experimental-strip-types', '--no-warnings', 'site/gerar.mjs', dir], { stdio: 'pipe' });
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const read = (name: string) => readFileSync(join(dir, name), 'utf8');

/** Abre a página às `now` com as respostas da API em ordem; a última se repete. */
async function open(now: string, answers: Answer[]) {
  const asked: string[] = [];
  const dom = new JSDOM(read('index.html').replace(/<script src="[^"]*"><\/script>/g, ''), {
    url: 'https://emporiogigiprado.com.br/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  const { window } = dom;
  const shift = Date.parse(now) - Date.now();
  const later = window.setTimeout.bind(window);
  class Observer {
    observe() {}
    unobserve() {}
  }
  Object.assign(window, {
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    IntersectionObserver: Observer,
    ResizeObserver: Observer,
    setTimeout: (run: () => void, ms = 0) => later(run, ms / 1000), // as esperas entre tentativas passam mil vezes mais rápido
    AbortSignal: { timeout: () => undefined },
    fetch: async (url: string) => {
      if (url !== '/api/closures') throw new Error('sem rede');
      const answer = answers[Math.min(asked.push(url), answers.length) - 1]!;
      if (answer === 'offline') throw new Error('sem rede');
      const { status = 200, list = [], copy = false } = answer;
      return { ok: status < 400, status, headers: new Headers(copy ? { 'x-gigi-copia': '1' } : {}), json: async () => list };
    },
  });
  window.HTMLCanvasElement.prototype.getContext = () => null; // sem placa de vídeo: o site usa a foto parada
  window.eval(`Date = class extends Date { constructor(...a){ super(...(a.length ? a : [Date.now()])); } static now(){ return super.now()+${shift}; } }`);
  window.eval(['cardapio.js', 'horario.js', 'motor.js', 'site.js'].map(read).join('\n'));

  const text = (selector: string) => window.document.querySelector(selector)!.textContent!;
  const shot = () => ({
    /** O título da abertura. Com a casa fechada, ele é a notícia, e não sobra outro aviso na tela. */
    title: [...window.document.querySelectorAll('#frase .w')].map((w) => (w as Element).textContent).join(' '),
    /** O mesmo título, linha por linha: só o <br> quebra. */
    lines: (window.document.querySelector('#frase').innerHTML as string).split(/<br>/).map((l) => l.replace(/<[^>]*>/g, '').trim()),
    under: text('#sub').replaceAll('\u00a0', ' '),
    closed: window.document.querySelector('#inicio').classList.contains('fechada') as boolean,
    button: [text('.texto .acoes .cheio'), window.document.querySelector('.texto .acoes .cheio').getAttribute('href')],
    soon: window.document.querySelector('.texto [data-ferias]').hidden ? null : text('.texto [data-ferias]'),
    form: window.document.querySelector('.pedido [data-ferias]').hidden ? null : text('.pedido [data-ferias]'),
    now: text('#agora'),
    special: text('#especial'),
    faq: text('#faq p'),
    days: [...window.document.querySelectorAll('[data-dia]')].map((b) => (b as { dataset: { dia: string } }).dataset.dia),
    hint: text('#dicah'),
    google: JSON.parse(text('script[type="application/ld+json"]')).specialOpeningHoursSpecification as Record<string, string>[],
  });
  const first = shot();
  await new Promise((resolve) => setTimeout(resolve, 250));
  const settled = shot();
  const html = window.document.body.innerHTML as string;
  window.close();
  return { first, settled, html, asked };
}

const closure = (from: string, until = from, reason = 'Manutenção'): Answer => ({ list: [{ from, until, reason }] });
const google = (shot: { google: Record<string, string>[] }, date: string) => shot.google.filter((e) => e.validFrom === date);

describe('férias fixas do código, até 13/01/2027', () => {
  it('seguem iguais com a API vazia, fora do ar ou ainda sem essa parte', async () => {
    for (const answer of [{}, 'offline', { status: 404 }] as Answer[]) {
      const { settled } = await open('2027-01-05T12:00:00-03:00', [answer]);
      expect(settled.form).toBe('Estamos de férias até 13 de janeiro. Voltamos quinta, 14 de janeiro, às 11h.');
      expect([settled.title, settled.under]).toEqual(['De férias até 13 de janeiro', 'Voltamos quinta, dia 14, às 11h.']);
      expect(settled.soon).toBeNull();
      expect(settled.button).toEqual(['Reservar pra volta', '#reservar']);
      expect(settled.now).toBe(settled.form);
      expect(settled.days[0]).toBe('qui, 14 jan');
      expect(settled.special).not.toMatch(/Férias/);
    }
  });

  it('esticadas pelo painel, viram um aviso só', async () => {
    const { settled } = await open('2027-01-05T12:00:00-03:00', [closure('2027-01-14', '2027-01-17', 'Férias')]);
    expect(settled.form).toBe('Estamos de férias até 17 de janeiro. Voltamos quarta, 20 de janeiro, às 11h.');
    expect(settled.days[0]).toBe('qua, 20 jan');
  });
});

describe('fechamento marcado no painel', () => {
  it('sem nada marcado, a página é a de sempre', async () => {
    const { first, settled } = await open('2027-02-17T12:00:00-03:00', [{}]);
    expect(settled).toEqual(first);
    expect(settled.form).toBeNull();
    expect(settled).toMatchObject({ closed: false, title: 'Um cantinho no meio do verde', soon: null, button: ['Reservar mesa', '#reservar'] });
    expect(settled.now).toBe('Aberto agora, até as 18h');
  });

  it('fechado hoje: bilhete, aviso, horário, dúvidas, dias da reserva e ficha do Google', async () => {
    const { first, settled } = await open('2027-02-17T12:00:00-03:00', [closure('2027-02-17', '2027-02-19')]);
    expect(first.form).toBeNull();
    expect(settled.form).toBe('Estamos fechados até 19 de fevereiro (Manutenção). Voltamos sábado, 20 de fevereiro, às 11h.');
    expect(settled).toMatchObject({ closed: true, title: 'Fechados até 19 de fevereiro', under: 'Voltamos sábado, dia 20, às 11h.\nA casa está em manutenção.', soon: null });
    expect(settled.now).toBe(settled.form);
    expect(settled.faq).toContain('Estamos fechados até 19 de fevereiro');
    expect(first.days[0]).toBe('qua, 17 fev');
    expect(settled.days[0]).toBe('sáb, 20 fev');
    expect(google(settled, '2027-02-17')).toEqual([
      { '@type': 'OpeningHoursSpecification', validFrom: '2027-02-17', validThrough: '2027-02-19', opens: '00:00', closes: '00:00' },
    ]);
  });

  it('o título fica em duas linhas, e o motivo escrito à mão sai como foi escrito', async () => {
    const { settled } = await open('2027-02-17T12:00:00-03:00', [closure('2027-02-17', '2027-02-19', 'Troca do telhado')]);
    expect(settled.lines).toEqual(['Fechados até', '19 de fevereiro']);
    expect(settled.under).toBe('Voltamos sábado, dia 20, às 11h.\nTroca do telhado.');
    const today = await open('2027-02-17T12:00:00-03:00', [closure('2027-02-17')]);
    expect(today.settled.lines).toEqual(['Hoje a casa', 'não abre']);
  });

  it('um dia só', async () => {
    const today = await open('2027-02-17T12:00:00-03:00', [closure('2027-02-17', '2027-02-17', 'Evento fechado')]);
    expect(today.settled.form).toBe('Hoje não abrimos (Evento fechado). Voltamos quinta, 18 de fevereiro, às 11h.');
    expect([today.settled.title, today.settled.under]).toEqual(['Hoje a casa não abre', 'Voltamos quinta, dia 18, às 11h.\nA casa está reservada pra um evento.']);
    const soon = await open('2027-02-17T12:00:00-03:00', [closure('2027-02-20', '2027-02-20', 'Evento fechado')]);
    expect(soon.settled.form).toBe('Não abrimos sábado, 20 de fevereiro (Evento fechado). Voltamos domingo, 21 de fevereiro, às 11h.');
    expect(soon.settled).toMatchObject({ closed: false, soon: soon.settled.form });
    expect(soon.settled.now).toBe('Aberto agora, até as 18h');
  });

  it('no dia seguinte ao último, à meia-noite de Brasília, sai sozinho', async () => {
    const answer = closure('2027-02-17', '2027-02-19');
    expect((await open('2027-02-19T23:59:00-03:00', [answer])).settled.form).toMatch(/^Estamos fechados/);
    const { settled } = await open('2027-02-20T00:00:30-03:00', [answer]);
    expect(settled.form).toBeNull();
    expect(settled).toMatchObject({ closed: false, title: 'Um cantinho no meio do verde' });
  });

  it('longe ainda: sem aviso no topo, mas o dia já sai da reserva e aparece no horário', async () => {
    const { settled } = await open('2027-02-17T12:00:00-03:00', [closure('2027-03-05', '2027-03-07')]); // faltam 16 dias
    expect(settled.form).toBeNull();
    expect(settled.special).toMatch(/de 5 a 7 de março \(Manutenção\)/);
    expect(settled.days).not.toContain('sex, 5 mar');
    const near = await open('2027-02-18T12:00:00-03:00', [closure('2027-03-05', '2027-03-07')]);
    expect(near.settled.form).toBe('Fechamos de 5 a 7 de março (Manutenção). Voltamos quarta, 10 de março, às 11h.');
  });

  it('fechado por mais de um mês: explica por que não há dia para escolher', async () => {
    const { settled } = await open('2027-02-17T12:00:00-03:00', [closure('2027-02-17', '2027-04-30', 'Obra')]);
    expect(settled.days).toEqual([]);
    expect(settled.hint).toBe('Não abrimos nos próximos 30 dias.');
    expect(settled.button[0]).toBe('Falar com a casa');
    expect(settled.button[1]).toMatch(/^https:\/\/wa\.me\/5522992339210\?text=/);
    expect(settled.under).toContain('Voltamos domingo, 2 de maio, às 11h.');
    expect(settled.form).toMatch(/Voltamos domingo, 2 de maio/); // 1º de maio é feriado
  });

  it('o motivo é texto: código escrito nele não roda nem vira página', async () => {
    const { settled, html } = await open('2027-02-17T12:00:00-03:00', [closure('2027-02-17', '2027-02-18', '<img src=x onerror=alert(1)>')]);
    expect(settled.form).toContain('(<img src=x onerror=alert(1)>)');
    expect(html).not.toContain('<img src="x"');
  });

  it('API dormindo: tenta de novo até ela acordar; com a cópia, confere mais uma vez', async () => {
    const awake = closure('2027-02-17', '2027-02-19');
    const slept = await open('2027-02-17T12:00:00-03:00', [{ status: 503 }, 'offline', awake]);
    expect(slept.asked).toHaveLength(3);
    expect(slept.settled.form).toMatch(/^Estamos fechados/);

    const copied = await open('2027-02-17T12:00:00-03:00', [{ list: [], copy: true }, awake]);
    expect(copied.asked).toHaveLength(2);
    expect(copied.settled.form).toMatch(/^Estamos fechados/);
  });
});

describe('foto da abertura', () => {
  it('a grande só vai pra tela grande deitada, e com a mesma conta no HTML e no código', () => {
    const wide = '(min-width:1400px) and (min-aspect-ratio:7/5)';
    expect(read('index.html')).toContain(`srcset="img/caminho.webp 960w, img/caminho-gg.webp 2240w" sizes="${wide} 2240px, 240px"`);
    expect(read('site.js')).toContain(`matchMedia('${wide}')`);
    for (const name of ['caminho', 'casa']) {
      for (const size of ['', '-g', '-gg', '-mapa']) expect(read(`img/${name}${size}.webp`).length).toBeGreaterThan(0);
    }
  });
});
