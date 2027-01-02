/**
 * Painel de reservas (/admin): login da equipe e chamadas às rotas /api/admin.
 *
 * Sessão: o token de acesso (15 min) fica só na memória da página, nunca no localStorage.
 * Para continuar logada depois de recarregar, a página pede um token novo em /api/auth/refresh,
 * que usa o cookie httpOnly criado no login (o JavaScript não consegue ler esse cookie).
 */
import { ApiError, formatTime, request } from './api';
import { restaurant } from './config';

export type ReservationStatus = 'confirmed' | 'seated' | 'completed' | 'cancelled' | 'no_show';

export interface AdminReservation {
  id: string;
  code: string;
  name: string;
  /** Só os dígitos, com DDD (ex.: 22999998888). */
  phone: string;
  partySize: number;
  startsAt: string;
  status: ReservationStatus;
  notes: string | null;
}

export interface StaffUser {
  name: string;
  role: string;
}

interface Session {
  accessToken: string;
  user: StaffUser;
}

const STAFF_ROLES = ['admin', 'staff'];
const FUSO = 'America/Sao_Paulo';

let accessToken: string | null = null;
let refreshing: Promise<Session> | null = null;

/** Só admin e atendente entram. Outra conta: desfaz o login na hora. */
function accept(session: Session): StaffUser {
  if (!STAFF_ROLES.includes(session.user.role)) {
    void logout();
    throw new ApiError(403, 'FORBIDDEN', 'Esta conta não tem acesso ao painel.');
  }
  accessToken = session.accessToken;
  return session.user;
}

export async function login(email: string, password: string): Promise<StaffUser> {
  const session = await request<Session>('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  return accept(session);
}

/**
 * Pede um token novo usando o cookie. Uma chamada por vez: cada cookie só vale uma vez, e a API
 * entende cookie repetido como roubo e derruba todas as sessões.
 */
export function restoreSession(): Promise<StaffUser> {
  refreshing ??= request<Session>('/api/auth/refresh', { method: 'POST' }).finally(() => {
    refreshing = null;
  });
  return refreshing.then(accept);
}

export async function logout(): Promise<void> {
  accessToken = null;
  await request('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
}

/** Chamada com o token. Se ele venceu (401), renova uma vez e tenta de novo. */
async function authed<T>(url: string, init: RequestInit & { headers?: Record<string, string> } = {}): Promise<T> {
  const send = () => request<T>(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${accessToken}` } });
  try {
    return await send();
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 401)) throw err;
    await restoreSession();
    return send();
  }
}

export function fetchDay(date: string): Promise<AdminReservation[]> {
  return authed<AdminReservation[]>(`/api/admin/reservations?date=${encodeURIComponent(date)}`);
}

export function updateStatus(id: string, status: ReservationStatus): Promise<{ status: ReservationStatus }> {
  return authed(`/api/admin/reservations/${id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
}

// ---- Fechar o restaurante --------------------------------------------------

/** Do primeiro ao último dia fechado (AAAA-MM-DD). */
export interface ClosurePeriod {
  from: string;
  until: string;
  /** Aparece para o cliente. */
  reason: string;
}

/** Reserva de pé num dia em que a casa fecha. */
export type ClosureReservation = Pick<AdminReservation, 'id' | 'name' | 'phone' | 'partySize' | 'startsAt'>;

export interface Closure extends ClosurePeriod {
  id: string;
  reservations: ClosureReservation[];
}

export interface ClosureList {
  closures: Closure[];
  /** Férias publicadas junto com o site: aparecem aqui, mas não mudam pelo painel. */
  fixed: ClosurePeriod | null;
}

export function fetchClosures(): Promise<ClosureList> {
  return authed<ClosureList>('/api/admin/closures');
}

export function fetchClosureReservations(from: string, until: string): Promise<ClosureReservation[]> {
  return authed(`/api/admin/closures/reservations?${new URLSearchParams({ from, until })}`);
}

export async function saveClosure(period: ClosurePeriod, id?: string): Promise<void> {
  await authed(`/api/admin/closures${id ? `/${id}` : ''}`, {
    method: id ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(period),
  });
  refreshSiteCopy();
}

export async function removeClosure(id: string): Promise<void> {
  await authed(`/api/admin/closures/${id}`, { method: 'DELETE' });
  refreshSiteCopy();
}

/** O Cloudflare guarda a última resposta para quando a API está dormindo (cloudflare/worker.ts). Este pedido troca a cópia. */
function refreshSiteCopy(): void {
  void request('/api/closures').catch(() => undefined);
}

/** Sessão acabou ou a conta perdeu o acesso: volta para o login. */
export function isSessionError(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 401 || err.status === 403);
}

// ---- Datas e números -------------------------------------------------------

/** Dia de hoje (AAAA-MM-DD) no fuso do restaurante, não no do celular. */
export function todayInRestaurant(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: FUSO }).format(now);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Pessoas esperadas no dia: cancelada e "não veio" ficam de fora. */
export function expectedPeople(list: AdminReservation[]): number {
  return list
    .filter((r) => r.status === 'confirmed' || r.status === 'seated' || r.status === 'completed')
    .reduce((sum, r) => sum + r.partySize, 0);
}

/** Das pessoas esperadas, quantas já chegaram (na mesa ou já atendidas). */
export function arrivedPeople(list: AdminReservation[]): number {
  return list
    .filter((r) => r.status === 'seated' || r.status === 'completed')
    .reduce((sum, r) => sum + r.partySize, 0);
}

export function formatPhone(digits: string): string {
  const match = /^(\d{2})(\d{4,5})(\d{4})$/.exec(digits);
  return match ? `(${match[1]}) ${match[2]}-${match[3]}` : digits;
}

/** Abre a conversa com o cliente. Com `message`, o texto já vai escrito; quem envia é a casa. */
export function whatsappTo(phone: string, message?: string): string {
  return `https://wa.me/55${phone}${message ? `?text=${encodeURIComponent(message)}` : ''}`;
}

/** Já cancelada e ainda não passou: dá tempo de avisar o cliente. */
export function canWarnAboutCancel(r: AdminReservation, now = new Date()): boolean {
  return r.status === 'cancelled' && new Date(r.startsAt) > now;
}

const longDay = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', timeZone: FUSO });

/**
 * Aviso de cancelamento para o cliente. Serve também quando foi ele que pediu para cancelar.
 * As observações ficam de fora: são da casa e podem ter dado pessoal.
 */
export function cancelMessage(r: AdminReservation): string {
  const people = r.partySize === 1 ? '1 pessoa' : `${r.partySize} pessoas`;
  return [
    `Olá, ${r.name}! Aqui é do ${restaurant.name}.`,
    `A sua reserva de ${longDay.format(new Date(r.startsAt))}, às ${formatTime(r.startsAt)}, para ${people}, foi cancelada. Desculpe qualquer transtorno.`,
    `Se quiser marcar outro dia, é só responder aqui ou reservar pelo site: ${restaurant.siteUrl}`,
  ].join('\n\n');
}
