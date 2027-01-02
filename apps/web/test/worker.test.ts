import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../cloudflare/worker';

const SITE = 'https://emporiogigiprado.com.br';
const env = { API_URL: 'https://api.exemplo', PROXY_SECRET: 'chave' };
const list = [{ from: '2027-01-20', until: '2027-01-22', reason: 'Férias' }];

let store: Map<string, Response>;
let pending: Promise<unknown>[];

const ask = (path = '/api/closures', init?: RequestInit) =>
  worker.fetch(new Request(SITE + path, init), env, { waitUntil: (p) => void pending.push(p) });
const api = (answer: () => Promise<Response>) => vi.spyOn(globalThis, 'fetch').mockImplementation(answer);

beforeEach(() => {
  vi.useFakeTimers();
  store = new Map();
  pending = [];
  vi.stubGlobal('caches', {
    default: {
      put: async (key: string, response: Response) => void store.set(key, response),
      match: async (key: string) => store.get(key)?.clone(),
    },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('aviso de fechado com a API dormindo', () => {
  it('acordada: responde a API e guarda uma cópia', async () => {
    api(async () => Response.json(list));
    const response = await ask();
    expect(await response.json()).toEqual(list);
    expect(response.headers.get('x-gigi-copia')).toBeNull();
    await Promise.all(pending);
    expect(await store.get(`${SITE}/api/closures`)!.clone().json()).toEqual(list);
  });

  it('demorando: responde a última cópia, marcada, e troca quando a API acorda', async () => {
    store.set(`${SITE}/api/closures`, Response.json(list));
    let wake!: (r: Response) => void;
    api(() => new Promise((resolve) => (wake = resolve)));
    const asked = ask();
    await vi.advanceTimersByTimeAsync(2500);
    const response = await asked;
    expect(await response.json()).toEqual(list);
    expect(response.headers.get('x-gigi-copia')).toBe('1');
    expect(response.headers.get('cache-control')).toBe('no-store');

    wake(Response.json([]));
    await Promise.all(pending);
    expect(await store.get(`${SITE}/api/closures`)!.clone().json()).toEqual([]);
  });

  it('com erro: vale a cópia, e o erro nunca é guardado', async () => {
    api(async () => new Response('<html>', { status: 503, headers: { 'content-type': 'text/html' } }));
    expect((await ask()).status).toBe(503);
    await Promise.all(pending);
    expect(store.size).toBe(0);

    store.set(`${SITE}/api/closures`, Response.json(list));
    expect(await (await ask()).json()).toEqual(list);
  });

  it('o resto da API passa direto, sem cópia', async () => {
    store.set(`${SITE}/api/closures`, Response.json(list));
    const spy = api(async () => Response.json({ ok: true }));
    await ask('/api/reservations', { method: 'POST', body: '{}' });
    await ask('/api/admin/closures');
    expect(spy.mock.calls.map(([url]) => String(url))).toEqual([
      'https://api.exemplo/api/reservations',
      'https://api.exemplo/api/admin/closures',
    ]);
    expect(pending).toHaveLength(0);
  });
});
