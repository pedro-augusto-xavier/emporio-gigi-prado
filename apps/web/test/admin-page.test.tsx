import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addDays,
  arrivedPeople,
  canWarnAboutCancel,
  cancelMessage,
  expectedPeople,
  formatPhone,
  todayInRestaurant,
  type AdminReservation,
} from '../src/adminApi';
import { AdminPage } from '../src/pages/AdminPage';

// Quarta, 23/12/2026, 10:00 em Brasília.
const NOW = new Date('2026-12-23T10:00:00-03:00');
const TODAY = '2026-12-23';

function reservation(overrides: Partial<AdminReservation>): AdminReservation {
  return {
    id: crypto.randomUUID(),
    code: 'ABCD2345',
    name: 'Ana Souza',
    phone: '22988887777',
    partySize: 2,
    startsAt: '2026-12-23T15:00:00.000Z', // 12:00 em Brasília
    status: 'confirmed',
    notes: null,
    ...overrides,
  };
}

const DAY = [
  reservation({ name: 'Ana Souza', partySize: 4, notes: 'Aniversário' }),
  reservation({ name: 'Bruno Lima', partySize: 2, startsAt: '2026-12-23T16:30:00.000Z', status: 'seated' }),
  reservation({ name: 'Carla Dias', partySize: 6, startsAt: '2026-12-23T17:00:00.000Z', status: 'cancelled' }),
];

const STAFF_SESSION = { accessToken: 'token-da-equipe', user: { name: 'Gigi', role: 'admin' } };

type Handler = (url: string, init?: RequestInit) => { status: number; body: unknown };

function mockApi(handler: Handler) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const { status, body } = handler(String(input), init);
    return { ok: status < 400, status, json: async () => body } as Response;
  });
}

/** API de mentira: sem sessão salva, login da equipe funciona, lista e status respondem. */
function staffApi(overrides: Partial<Record<'refresh' | 'login' | 'list' | 'patch', { status: number; body: unknown }>> = {}) {
  return mockApi((url, init) => {
    if (url === '/api/auth/refresh') return overrides.refresh ?? { status: 401, body: { error: 'UNAUTHORIZED' } };
    if (url === '/api/auth/login') return overrides.login ?? { status: 200, body: STAFF_SESSION };
    if (url === '/api/auth/logout') return { status: 204, body: {} };
    if (init?.method === 'PATCH') {
      const { status } = JSON.parse(String(init.body)) as { status: string };
      return overrides.patch ?? { status: 200, body: { status } };
    }
    if (url.startsWith('/api/admin/reservations')) return overrides.list ?? { status: 200, body: DAY };
    throw new Error(`rota não esperada: ${url}`);
  });
}

async function logIn() {
  fireEvent.change(await screen.findByLabelText('E-mail'), { target: { value: 'gigi@example.com' } });
  fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'senha-secreta' } });
  fireEvent.submit(screen.getByRole('form', { name: /entrar no painel/i }));
}

const card = (name: string) => screen.getByText(name).closest('li')!;
const listCalls = (spy: ReturnType<typeof mockApi>) =>
  spy.mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith('/api/admin/reservations?'));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('contas do painel', () => {
  it('equipe entra com e-mail e senha e vê as reservas do dia', async () => {
    const spy = staffApi();
    render(<AdminPage />);
    await logIn();

    expect(await screen.findByText('Ana Souza')).toBeTruthy();
    const loginCall = spy.mock.calls.find(([url]) => url === '/api/auth/login')!;
    expect(JSON.parse(String(loginCall[1]!.body))).toEqual({ email: 'gigi@example.com', password: 'senha-secreta' });

    // A lista é pedida com o token de acesso.
    const list = spy.mock.calls.find(([url]) => String(url).startsWith('/api/admin/reservations'))!;
    expect(list[0]).toBe(`/api/admin/reservations?date=${TODAY}`);
    expect((list[1]!.headers as Record<string, string>).Authorization).toBe('Bearer token-da-equipe');
  });

  it('conta de cliente não entra e o login é desfeito', async () => {
    const spy = staffApi({ login: { status: 200, body: { ...STAFF_SESSION, user: { name: 'Cliente', role: 'customer' } } } });
    render(<AdminPage />);
    await logIn();

    expect((await screen.findByRole('alert')).textContent).toMatch(/não tem acesso/);
    expect(spy.mock.calls.some(([url]) => url === '/api/auth/logout')).toBe(true);
    expect(listCalls(spy)).toHaveLength(0);
  });

  it('senha errada mostra a mensagem da API', async () => {
    staffApi({ login: { status: 401, body: { error: 'UNAUTHORIZED', message: 'E-mail ou senha incorretos' } } });
    render(<AdminPage />);
    await logIn();
    expect((await screen.findByRole('alert')).textContent).toBe('E-mail ou senha incorretos');
  });

  it('login cumprimenta pela hora do restaurante e deixa conferir a senha digitada', async () => {
    staffApi();
    render(<AdminPage />);
    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('Bom dia');
    expect(screen.getByText('quarta, 23/12.')).toBeTruthy();

    const password = screen.getByLabelText<HTMLInputElement>('Senha');
    expect(password.type).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar senha' }));
    expect(password.type).toBe('text');
    fireEvent.click(screen.getByRole('button', { name: 'Esconder senha' }));
    expect(password.type).toBe('password');
  });

  it('quem já entrou neste celular vai direto para a lista', async () => {
    staffApi({ refresh: { status: 200, body: STAFF_SESSION } });
    render(<AdminPage />);
    expect(await screen.findByText('Ana Souza')).toBeTruthy();
    expect(screen.queryByLabelText('Senha')).toBeNull();
  });

  it('fica fora do Google', async () => {
    staffApi();
    render(<AdminPage />);
    await screen.findByLabelText('Senha');
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toMatch(/noindex/);
  });
});

describe('reservas do dia', () => {
  async function openDay() {
    const spy = staffApi({ refresh: { status: 200, body: STAFF_SESSION } });
    render(<AdminPage />);
    await screen.findByText('Ana Souza');
    return spy;
  }

  it('mostra horário, pessoas, observação, WhatsApp e status em ordem de horário', async () => {
    await openDay();
    const names = screen.getAllByRole('listitem').map((li) => within(li).getByText(/Souza|Lima|Dias/).textContent);
    expect(names).toEqual(['Ana Souza', 'Bruno Lima', 'Carla Dias']);

    const ana = within(card('Ana Souza'));
    expect(ana.getByText('12:00')).toBeTruthy();
    expect(ana.getByText('4 pessoas')).toBeTruthy();
    expect(ana.getByText('Aniversário')).toBeTruthy();
    expect(ana.getByText('Confirmada')).toBeTruthy();
    expect(ana.getByRole('link', { name: /whatsapp/i }).getAttribute('href')).toBe('https://wa.me/5522988887777');
  });

  it('total de pessoas não conta reserva cancelada', async () => {
    await openDay();
    // 4 (confirmada) + 2 (na mesa); os 6 cancelados ficam de fora.
    expect(screen.getByText('6').parentElement!.textContent).toMatch(/6 pessoas esperadas/);
  });

  it('mostra quantos já chegaram e quantos faltam, e atualiza ao marcar a chegada', async () => {
    await openDay();
    const summary = () => screen.getByRole('region', { name: 'Resumo do dia' });
    expect(summary().textContent).toMatch(/2 já chegaram · faltam 4/);
    expect(screen.getByRole('meter').getAttribute('aria-valuenow')).toBe('2');

    fireEvent.click(within(card('Ana Souza')).getByRole('button', { name: 'Chegou' }));
    await waitFor(() => expect(summary().textContent).toMatch(/6 já chegaram · faltam 0/));
  });

  it('troca de dia com anterior, próximo e voltar para hoje', async () => {
    const spy = await openDay();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Quarta, 23/12');
    fireEvent.click(screen.getByRole('button', { name: 'Próximo dia' }));
    await waitFor(() => expect(listCalls(spy).at(-1)).toBe('/api/admin/reservations?date=2026-12-24'));
    expect(await screen.findByText(/Amanhã/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Dia anterior' }));
    fireEvent.click(screen.getByRole('button', { name: 'Dia anterior' }));
    await waitFor(() => expect(listCalls(spy).at(-1)).toBe('/api/admin/reservations?date=2026-12-22'));

    fireEvent.click(screen.getByRole('button', { name: /voltar para hoje/i }));
    await waitFor(() => expect(listCalls(spy).at(-1)).toBe(`/api/admin/reservations?date=${TODAY}`));
  });

  it('"Atualizar" busca a lista de novo sem trocar de dia', async () => {
    const spy = await openDay();
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar' }));
    await waitFor(() => expect(listCalls(spy)).toHaveLength(2));
    expect(listCalls(spy).at(-1)).toBe(`/api/admin/reservations?date=${TODAY}`);
  });

  it('marca que o cliente chegou e depois finaliza', async () => {
    const spy = await openDay();
    fireEvent.click(within(card('Ana Souza')).getByRole('button', { name: 'Chegou' }));
    // Depois de chegar, os botões mudam: só sobra "Finalizar", e a etiqueta vira "Na mesa".
    await within(card('Ana Souza')).findByRole('button', { name: 'Finalizar' });
    expect(within(card('Ana Souza')).queryByRole('button', { name: 'Chegou' })).toBeNull();
    expect(within(card('Ana Souza')).getByText('Na mesa')).toBeTruthy();

    const patch = spy.mock.calls.find(([, init]) => init?.method === 'PATCH')!;
    expect(patch[0]).toBe(`/api/admin/reservations/${DAY[0]!.id}/status`);
    expect(JSON.parse(String(patch[1]!.body))).toEqual({ status: 'seated' });

    fireEvent.click(within(card('Ana Souza')).getByRole('button', { name: 'Finalizar' }));
    await waitFor(() => expect(within(card('Ana Souza')).getByText('Finalizada')).toBeTruthy());
  });

  it('só mostra os botões que fazem sentido para cada status', async () => {
    await openDay();
    expect(within(card('Bruno Lima')).getByRole('button', { name: 'Finalizar' })).toBeTruthy();
    expect(within(card('Bruno Lima')).queryByRole('button', { name: /cancelar/i })).toBeNull();
    expect(within(card('Carla Dias')).queryAllByRole('button')).toHaveLength(0);
  });

  it('"Não veio" e "Cancelar" ficam guardados em outras opções', async () => {
    const spy = await openDay();
    const ana = () => within(card('Ana Souza'));
    expect(ana().queryByRole('button', { name: 'Não veio' })).toBeNull();

    fireEvent.click(ana().getByRole('button', { name: 'Outras opções' }));
    fireEvent.click(ana().getByRole('button', { name: 'Não veio' }));
    await waitFor(() => expect(ana().queryByRole('button', { name: 'Não veio' })).toBeNull());
    expect(ana().getByText('Não veio')).toBeTruthy();
    const patch = spy.mock.calls.find(([, init]) => init?.method === 'PATCH')!;
    expect(JSON.parse(String(patch[1]!.body))).toEqual({ status: 'no_show' });
  });

  it('cancelar pede confirmação antes', async () => {
    const spy = await openDay();
    const ana = () => within(card('Ana Souza'));
    const patches = () => spy.mock.calls.filter(([, init]) => init?.method === 'PATCH');
    const openCancel = () => {
      fireEvent.click(ana().getByRole('button', { name: 'Outras opções' }));
      fireEvent.click(ana().getByRole('button', { name: 'Cancelar' }));
    };

    openCancel();
    expect(ana().getByText('Cancelar a reserva de Ana Souza?')).toBeTruthy();
    fireEvent.click(ana().getByRole('button', { name: 'Não' }));
    expect(patches()).toHaveLength(0);
    expect(ana().getByRole('button', { name: 'Chegou' })).toBeTruthy();

    openCancel();
    fireEvent.click(ana().getByRole('button', { name: 'Sim, cancelar' }));
    await waitFor(() => expect(ana().getByText('Cancelada')).toBeTruthy());
    expect(JSON.parse(String(patches()[0]![1]!.body))).toEqual({ status: 'cancelled' });
  });

  it('se a API recusar a mudança, mostra o motivo', async () => {
    staffApi({
      refresh: { status: 200, body: STAFF_SESSION },
      patch: { status: 409, body: { error: 'NO_AVAILABILITY', message: 'Esse horário já está lotado' } },
    });
    render(<AdminPage />);
    await screen.findByText('Ana Souza');
    fireEvent.click(within(card('Ana Souza')).getByRole('button', { name: 'Chegou' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/lotado/);
    expect(within(card('Ana Souza')).getByText('Confirmada')).toBeTruthy();
  });

  describe('avisar o cliente do cancelamento', () => {
    const warn = (name: string) => within(card(name)).queryByRole('link', { name: 'Avisar no WhatsApp' });
    const cancelAna = () => {
      const ana = within(card('Ana Souza'));
      fireEvent.click(ana.getByRole('button', { name: 'Outras opções' }));
      fireEvent.click(ana.getByRole('button', { name: 'Cancelar' }));
      fireEvent.click(ana.getByRole('button', { name: 'Sim, cancelar' }));
    };

    it('o botão só aparece depois de cancelar, com a conversa certa e a mensagem pronta', async () => {
      await openDay();
      expect(warn('Ana Souza')).toBeNull();
      cancelAna();
      await waitFor(() => expect(warn('Ana Souza')).toBeTruthy());

      const link = new URL(warn('Ana Souza')!.getAttribute('href')!);
      expect(link.origin + link.pathname).toBe('https://wa.me/5522988887777');
      expect(link.searchParams.get('text')).toBe(
        [
          'Olá, Ana Souza! Aqui é do Empório Gigi Prado.',
          'A sua reserva de quarta-feira, 23/12, às 12:00, para 4 pessoas, foi cancelada. Desculpe qualquer transtorno.',
          'Se quiser marcar outro dia, é só responder aqui ou reservar pelo site: https://emporiogigiprado.com.br',
        ].join('\n\n'),
      );
    });

    it('continua lá quando a página abre de novo', async () => {
      await openDay();
      expect(warn('Carla Dias')).toBeTruthy();
      expect(warn('Bruno Lima')).toBeNull();
    });

    it('se o cancelamento falhar, o botão não aparece', async () => {
      staffApi({
        refresh: { status: 200, body: STAFF_SESSION },
        patch: { status: 500, body: { error: 'INTERNAL', message: 'Erro interno' } },
      });
      render(<AdminPage />);
      await screen.findByText('Ana Souza');
      cancelAna();
      expect((await screen.findByRole('alert')).textContent).toBe('Erro interno');
      expect(within(card('Ana Souza')).getByText('Confirmada')).toBeTruthy();
      expect(warn('Ana Souza')).toBeNull();
    });

    it('reserva que já passou não pede aviso', async () => {
      vi.setSystemTime(new Date('2026-12-23T14:30:00-03:00'));
      await openDay();
      expect(within(card('Carla Dias')).getByText('Cancelada')).toBeTruthy();
      expect(warn('Carla Dias')).toBeNull();
    });
  });

  it('sessão vencida volta para o login', async () => {
    staffApi({ refresh: { status: 200, body: STAFF_SESSION }, list: { status: 401, body: { error: 'UNAUTHORIZED' } } });
    render(<AdminPage />);
    expect(await screen.findByText(/Sua sessão acabou/)).toBeTruthy();
    expect(screen.getByLabelText('Senha')).toBeTruthy();
  });
});

describe('contas do dia', () => {
  it('"hoje" segue o fuso do restaurante, não o do celular', () => {
    // 01:00 UTC do dia 24 ainda é 22:00 do dia 23 em Brasília.
    expect(todayInRestaurant(new Date('2026-12-24T01:00:00Z'))).toBe('2026-12-23');
  });

  it('avança e volta dias virando o mês e o ano', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('soma só as pessoas esperadas, e delas as que já chegaram', () => {
    expect(expectedPeople(DAY)).toBe(6);
    expect(arrivedPeople(DAY)).toBe(2);
    expect(expectedPeople([reservation({ status: 'no_show', partySize: 3 })])).toBe(0);
    expect(arrivedPeople([reservation({ status: 'completed', partySize: 3 })])).toBe(3);
  });

  it('só avisa de reserva cancelada que ainda vai acontecer', () => {
    const at = (time: string) => new Date(`2026-12-23T${time}:00-03:00`);
    expect(canWarnAboutCancel(reservation({ status: 'cancelled' }), at('11:59'))).toBe(true);
    expect(canWarnAboutCancel(reservation({ status: 'cancelled' }), at('12:00'))).toBe(false);
    for (const status of ['confirmed', 'seated', 'completed', 'no_show'] as const) {
      expect(canWarnAboutCancel(reservation({ status }), at('10:00'))).toBe(false);
    }
  });

  it('mensagem de cancelamento usa o dia do restaurante e deixa as observações de fora', () => {
    // 01:30 UTC do dia 3 ainda é sábado, dia 2, em Brasília.
    const text = cancelMessage(
      reservation({ name: 'João & Cia #1', partySize: 1, startsAt: '2027-01-03T01:30:00.000Z', notes: 'Alergia a camarão' }),
    );
    expect(text).toContain('Olá, João & Cia #1!');
    expect(text).toContain('de sábado, 02/01, às 22:30, para 1 pessoa, foi cancelada');
    expect(text).not.toMatch(/camarão/i);
  });

  it('formata telefone fixo e celular', () => {
    expect(formatPhone('22988887777')).toBe('(22) 98888-7777');
    expect(formatPhone('2225223344')).toBe('(22) 2522-3344');
  });
});
