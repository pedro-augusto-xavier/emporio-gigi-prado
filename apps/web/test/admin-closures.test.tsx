import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Closure, ClosureList, ClosureReservation } from '../src/adminApi';
import { AdminPage } from '../src/pages/AdminPage';

// Quarta, 20/01/2027, 10:00 em Brasília.
const NOW = new Date('2027-01-20T10:00:00-03:00');
const ana: ClosureReservation = {
  id: 'r1',
  name: 'Ana Souza',
  phone: '22988887777',
  partySize: 4,
  startsAt: '2027-01-22T15:00:00.000Z', // sexta, 12:00 em Brasília
};

interface Sent {
  method: string;
  url: string;
  body?: unknown;
}

/** API de mentira que guarda os fechamentos, como a de verdade. */
function fakeApi(start: Partial<ClosureList> = {}, { booked = [] as ClosureReservation[], refuse = '' } = {}) {
  const state: ClosureList = { closures: [], fixed: null, ...start };
  const sent: Sent[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response;
    if (url === '/api/auth/refresh') return reply({ accessToken: 'token', user: { name: 'Gigi', role: 'admin' } });
    if (url === '/api/closures') return reply([]);
    if (url.startsWith('/api/admin/reservations?')) return reply([]);
    if (url.startsWith('/api/admin/closures/reservations?')) return reply(booked);
    if (url === '/api/admin/closures' && method === 'GET') return reply(state);
    const body = init?.body ? (JSON.parse(String(init.body)) as Omit<Closure, 'id' | 'reservations'>) : undefined;
    sent.push({ method, url, body });
    if (refuse) return reply({ error: 'CLOSURE_OVERLAP', message: refuse }, 409);
    const id = url.split('/').at(-1);
    if (method === 'POST') state.closures = [...state.closures, { id: 'c1', reservations: booked, ...body! }];
    if (method === 'PUT') state.closures = state.closures.map((c) => (c.id === id ? { ...c, ...body! } : c));
    if (method === 'DELETE') state.closures = state.closures.filter((c) => c.id !== id);
    return reply({});
  });
  return sent;
}

const click = (name: string | RegExp, root: HTMLElement = document.body) =>
  fireEvent.click(within(root).getByRole('button', { name }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function openClosures() {
  render(<AdminPage />);
  // A faixa do dia fechado pode trocar o botão enquanto a lista chega: tenta até a tela abrir.
  const opened = () => screen.queryByRole('heading', { level: 1, name: 'Fechar o restaurante' });
  await waitFor(() => {
    const button = screen.queryByRole('button', { name: /^(Fechar o restaurante|Ver ou mudar)$/ });
    if (!opened() && button) fireEvent.click(button);
    expect(opened()).toBeTruthy();
  });
  await waitFor(() => expect(screen.queryByText('Abrindo...')).toBeNull());
}

const working: Closure = { id: 'c1', from: '2027-01-19', until: '2027-01-22', reason: 'Manutenção', reservations: [] };
const planned: Closure = { ...working, from: '2027-01-27', until: '2027-01-29' };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.stubGlobal('scrollTo', vi.fn());
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('fechar o restaurante', () => {
  it('um dia só: escolhe o motivo, confirma e pronto', async () => {
    const sent = fakeApi();
    await openClosures();
    expect((await screen.findByLabelText<HTMLInputElement>('Dia fechado')).value).toBe('2027-01-20');
    type('Dia fechado', '2027-01-23');
    click('Evento fechado');
    click('Fechar o restaurante');
    expect(sent).toHaveLength(0); // ainda falta confirmar
    expect(screen.getByText(/Fechar o restaurante\? Sábado, 23\/01 \(Evento fechado\)\./)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Confirmar' })); // a pergunta vem para a tela
    click('Sim, fechar');

    expect((await screen.findByRole('status')).textContent).toMatch(/está marcado/);
    expect(sent).toEqual([
      { method: 'POST', url: '/api/admin/closures', body: { from: '2027-01-23', until: '2027-01-23', reason: 'Evento fechado' } },
    ]);
    expect(await screen.findByRole('region', { name: 'Evento fechado' })).toBeTruthy();
  });

  it('vários dias com outro motivo', async () => {
    const sent = fakeApi();
    await openClosures();
    click('Vários dias');
    type('Primeiro dia fechado', '2027-01-27');
    type('Último dia fechado', '2027-01-29');
    click('Outro');
    type('Escreva o motivo', '  Falta de luz ');
    click('Fechar o restaurante');
    click('Sim, fechar');
    await screen.findByRole('status');
    expect(sent[0]!.body).toEqual({ from: '2027-01-27', until: '2027-01-29', reason: 'Falta de luz' });
  });

  it('avisa o que falta antes de mandar', async () => {
    const sent = fakeApi();
    await openClosures();
    await screen.findByLabelText('Dia fechado');
    const problem = () => {
      click('Fechar o restaurante');
      return screen.getByRole('alert').textContent;
    };
    expect(problem()).toBe('Escolha o motivo.');
    click('Outro');
    expect(problem()).toBe('Escreva o motivo.');
    click('Férias');
    click('Vários dias');
    type('Primeiro dia fechado', '2027-01-29');
    type('Último dia fechado', '2027-01-27');
    expect(problem()).toBe('O último dia não pode ser antes do primeiro.');
    type('Último dia fechado', '');
    expect(problem()).toBe('Escolha o dia.');
    expect(sent).toHaveLength(0);
  });

  it('mudou a data depois de pedir para fechar: confirma de novo', async () => {
    fakeApi();
    await openClosures();
    click('Férias');
    click('Fechar o restaurante');
    expect(screen.getByText(/Fechar a partir de hoje\?/)).toBeTruthy();
    type('Dia fechado', '2027-01-23');
    expect(screen.queryByRole('button', { name: 'Sim, fechar' })).toBeNull();
  });

  it('mostra quem já reservou, com WhatsApp e o caminho para o dia, sem cancelar nada', async () => {
    const sent = fakeApi({}, { booked: [ana] });
    await openClosures();
    expect(await screen.findByText('1 reserva já feita nesses dias')).toBeTruthy();
    expect(screen.getByText(/Fechar não cancela nem avisa ninguém/)).toBeTruthy();
    expect(screen.getByText('Sexta, 22/01, às 12:00, 4 pessoas')).toBeTruthy();
    expect(screen.getByRole('link', { name: /WhatsApp de Ana/ }).getAttribute('href')).toBe('https://wa.me/5522988887777');
    click('Abrir o dia da reserva de Ana Souza');
    expect(await screen.findByRole('heading', { level: 1, name: 'Sexta, 22/01' })).toBeTruthy();
    expect(sent).toHaveLength(0);
  });

  it('foi olhar o dia de uma reserva: o formulário volta preenchido, uma vez só', async () => {
    fakeApi({}, { booked: [ana] });
    await openClosures();
    click('Vários dias');
    type('Primeiro dia fechado', '2027-01-21');
    type('Último dia fechado', '2027-01-22');
    click('Outro');
    type('Escreva o motivo', 'Falta de luz');
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir o dia da reserva de Ana Souza' }));

    await screen.findByRole('heading', { level: 1, name: 'Sexta, 22/01' });
    click('Fechar o restaurante');
    expect((await screen.findByLabelText<HTMLInputElement>('Primeiro dia fechado')).value).toBe('2027-01-21');
    expect(screen.getByLabelText<HTMLInputElement>('Último dia fechado').value).toBe('2027-01-22');
    expect(screen.getByLabelText<HTMLInputElement>('Escreva o motivo').value).toBe('Falta de luz');

    click('Fechar o restaurante');
    click('Sim, fechar');
    await screen.findByRole('status');
    click('Marcar outro fechamento');
    expect(screen.queryByLabelText('Escreva o motivo')).toBeNull(); // salvou: o próximo começa limpo

    click('Voltar para as reservas');
    await screen.findByRole('heading', { level: 1, name: 'Sexta, 22/01' });
  });

  it('se a API recusar, mostra o motivo e guarda o que foi preenchido', async () => {
    fakeApi({}, { refuse: 'Já tem um fechamento nesses dias' });
    await openClosures();
    click('Férias');
    click('Fechar o restaurante');
    click('Sim, fechar');
    expect((await screen.findByRole('alert')).textContent).toMatch(/Já tem um fechamento/);
    expect(screen.getByRole('button', { name: 'Férias' }).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('mudar e reabrir', () => {
  it('fechado agora: reabrir pede confirmação', async () => {
    const sent = fakeApi({ closures: [working] });
    await openClosures();
    const card = await screen.findByRole('region', { name: 'Manutenção' });
    expect(within(card).getByText('Fechado agora')).toBeTruthy();
    expect(within(card).getByText('De terça, 19/01 a sexta, 22/01')).toBeTruthy();
    click('Reabrir', card);
    click('Não', card);
    expect(sent).toHaveLength(0);
    click('Reabrir', card);
    click('Sim, reabrir', card);
    expect((await screen.findByRole('status')).textContent).toMatch(/aberta de novo/);
    expect(sent).toEqual([{ method: 'DELETE', url: '/api/admin/closures/c1', body: undefined }]);
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Manutenção' })).toBeNull());
  });

  it('fechado agora: só o último dia muda', async () => {
    const sent = fakeApi({ closures: [working] });
    await openClosures();
    click('Mudar datas', await screen.findByRole('region', { name: 'Manutenção' }));
    expect(screen.getByLabelText<HTMLInputElement>('Primeiro dia fechado').disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Um dia só' })).toBeNull();
    type('Último dia fechado', '2027-01-24');
    click('Salvar');
    click('Sim, fechar');
    await screen.findByRole('status');
    expect(sent).toEqual([
      { method: 'PUT', url: '/api/admin/closures/c1', body: { from: '2027-01-19', until: '2027-01-24', reason: 'Manutenção' } },
    ]);
  });

  it('ainda não começou: dá para não fechar mais', async () => {
    const sent = fakeApi({ closures: [planned] });
    await openClosures();
    const card = await screen.findByRole('region', { name: 'Manutenção' });
    expect(within(card).getByText('Marcado')).toBeTruthy();
    click('Não fechar mais', card);
    click('Sim, desistir', card);
    await screen.findByRole('status');
    expect(sent[0]!.method).toBe('DELETE');
  });

  it('tirar um fechamento por cima das férias não diz que a casa abriu', async () => {
    fakeApi({ closures: [working], fixed: { from: '2027-01-15', until: '2027-01-24', reason: 'Férias' } });
    await openClosures();
    const card = await screen.findByRole('region', { name: 'Manutenção' });
    click('Reabrir', card);
    click('Sim, reabrir', card);
    expect((await screen.findByRole('status')).textContent).toBe('Pronto, este fechamento saiu. As férias seguem até 24/01.');
  });

  it('férias publicadas no código aparecem sem botão de mudar', async () => {
    fakeApi({ fixed: { from: '2027-01-15', until: '2027-01-24', reason: 'Férias' } });
    await openClosures();
    const card = await screen.findByRole('region', { name: 'Férias' });
    expect(within(card).getByText(/já foi publicado junto com o site/)).toBeTruthy();
    expect(within(card).queryAllByRole('button')).toHaveLength(0);
  });
});

describe('na tela do dia', () => {
  it('diz que a casa está fechada, e por quê', async () => {
    fakeApi({ closures: [working] });
    render(<AdminPage />);
    const bar = await screen.findByRole('region', { name: 'Casa fechada' });
    expect(bar.textContent).toMatch(/Fechado neste dia.*Manutenção/);
    for (let i = 0; i < 3; i++) click('Próximo dia'); // sábado, 23/01
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Casa fechada' })).toBeNull());
    expect(screen.getByRole('button', { name: 'Fechar o restaurante' })).toBeTruthy();
  });
});
