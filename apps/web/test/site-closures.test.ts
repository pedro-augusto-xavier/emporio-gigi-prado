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
    notice: window.document.querySelector('.texto [data-ferias]').hidden ? null : text('.texto [data-ferias]'),
    sign: text('#placa .quadrinho'),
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
      expect(settled.notice).toBe('Estamos de férias até 13 de janeiro. Voltamos quinta, 14 de janeiro, às 11h.');
      expect(settled.sign).toBe('FÉRIASaté 13 de janeiro');
      expect(settled.now).toBe(settled.notice);
      expect(settled.days[0]).toBe('qui, 14 jan');
      expect(settled.special).not.toMatch(/Férias/);
    }
  });

  it('esticadas pelo painel, viram um aviso só', async () => {
    const { settled } = await open('2027-01-05T12:00:00-03:00', [closure('2027-01-14', '2027-01-17', 'Férias')]);
    expect(settled.notice).toBe('Estamos de férias até 17 de janeiro. Voltamos quarta, 20 de janeiro, às 11h.');
    expect(settled.days[0]).toBe('qua, 20 jan');
  });
});

describe('fechamento marcado no painel', () => {
  it('sem nada marcado, a página é a de sempre', async () => {
    const { first, settled } = await open('2027-02-17T12:00:00-03:00', [{}]);
    expect(settled).toEqual(first);
    expect(settled.notice).toBeNull();
    expect(settled.sign).toBe('ABERTOquarta a domingo');
    expect(settled.now).toBe('Aberto agora, até as 18h');
  });

  it('fechado hoje: aviso, placa, horário, dúvidas, dias da reserva e ficha do Google', async () => {
    const { first, settled } = await open('2027-02-17T12:00:00-03:00', [closure('2027-02-17', '2027-02-19')]);
    expect(first.notice).toBeNull();
    expect(settled.notice).toBe('Estamos fechados até 19 de fevereiro (Manutenção). Voltamos sábado, 20 de fevereiro, às 11h.');
    expect(settled.sign).toBe('FECHADOaté 19 de fevereiro');
    expect(settled.now).toBe(settled.notice);
    expect(settled.faq).toContain('Estamos fechados até 19 de fevereiro');
    expect(first.days[0]).toBe('qua, 17 fev');
    expect(settled.days[0]).toBe('sáb, 20 fev');
    expect(google(settled, '2027-02-17')).toEqual([
      { '@type': 'OpeningHoursSpecification', validFrom: '2027-02-17', validThrough: '2027-02-19', opens: '00:00', closes: '00:00' },
    ]);
  });

  it('um dia só', async () => {
    const today = await open('2027-02-17T12:00:00-03:00', [closure('2027-02-17', '2027-02-17', 'Evento fechado')]);
    expect(today.settled.notice).toBe('Hoje não abrimos (Evento fechado). Voltamos quinta, 18 de fevereiro, às 11h.');
    expect(today.settled.sign).toBe('FECHADOhoje');
    const soon = await open('2027-02-17T12:00:00-03:00', [closure('2027-02-20', '2027-02-20', 'Evento fechado')]);
    expect(soon.settled.notice).toBe('Não abrimos sábado, 20 de fevereiro (Evento fechado). Voltamos domingo, 21 de fevereiro, às 11h.');
    expect(soon.settled.sign).toBe('ABERTOquarta a domingo');
    expect(soon.settled.now).toBe('Aberto agora, até as 18h');
  });

  it('no dia seguinte ao último, à meia-noite de Brasília, sai sozinho', async () => {
    const answer = closure('2027-02-17', '2027-02-19');
    expect((await open('2027-02-19T23:59:00-03:00', [answer])).settled.notice).toMatch(/^Estamos fechados/);
    const { settled } = await open('2027-02-20T00:00:30-03:00', [answer]);
    expect(settled.notice).toBeNull();
    expect(settled.sign).toBe('ABERTOquarta a domingo');
  });

  it('longe ainda: sem aviso no topo, mas o dia já sai da reserva e aparece no horário', async () => {
    const { settled } = await open('2027-02-17T12:00:00-03:00', [closure('2027-03-05', '2027-03-07')]); // faltam 16 dias
    expect(settled.notice).toBeNull();
    expect(settled.special).toMatch(/de 5 de março a 7 de março \(Manutenção\)/);
    expect(settled.days).not.toContain('sex, 5 mar');
    const near = await open('2027-02-18T12:00:00-03:00', [closure('2027-03-05', '2027-03-07')]);
    expect(near.settled.notice).toBe('Fechamos de 5 de março a 7 de março (Manutenção). Voltamos quarta, 10 de março, às 11h.');
  });

  it('fechado por mais de um mês: explica por que não há dia para escolher', async () => {
    const { settled } = await open('2027-02-17T12:00:00-03:00', [closure('2027-02-17', '2027-04-30', 'Obra')]);
    expect(settled.days).toEqual([]);
    expect(settled.hint).toBe('Não abrimos nos próximos 30 dias.');
    expect(settled.notice).toMatch(/Voltamos domingo, 2 de maio/); // 1º de maio é feriado
  });

  it('o motivo é texto: código escrito nele não roda nem vira página', async () => {
    const { settled, html } = await open('2027-02-17T12:00:00-03:00', [closure('2027-02-17', '2027-02-18', '<img src=x onerror=alert(1)>')]);
    expect(settled.notice).toContain('(<img src=x onerror=alert(1)>)');
    expect(html).not.toContain('<img src="x"');
  });

  it('API dormindo: tenta de novo até ela acordar; com a cópia, confere mais uma vez', async () => {
    const awake = closure('2027-02-17', '2027-02-19');
    const slept = await open('2027-02-17T12:00:00-03:00', [{ status: 503 }, 'offline', awake]);
    expect(slept.asked).toHaveLength(3);
    expect(slept.settled.notice).toMatch(/^Estamos fechados/);

    const copied = await open('2027-02-17T12:00:00-03:00', [{ list: [], copy: true }, awake]);
    expect(copied.asked).toHaveLength(2);
    expect(copied.settled.notice).toMatch(/^Estamos fechados/);
  });
});
