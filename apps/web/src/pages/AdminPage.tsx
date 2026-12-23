import { useEffect, useState, type FormEvent } from 'react';
import {
  addDays,
  expectedPeople,
  fetchDay,
  formatPhone,
  isSessionError,
  login,
  logout,
  restoreSession,
  todayInRestaurant,
  updateStatus,
  whatsappTo,
  type AdminReservation,
  type ReservationStatus,
} from '../adminApi';
import { ApiError, formatDay, formatTime } from '../api';
import { Logo } from '../components/Logo';
import { WhatsAppIcon } from '../components/icons';

/**
 * Reservas do dia para a dona e a equipe. Feita para o celular, com a mão ocupada:
 * letra grande, botões grandes e no máximo dois toques para mudar um status.
 */

type Auth = { status: 'checking' } | { status: 'out'; notice?: string } | { status: 'in'; name: string };

const STATUS: Record<ReservationStatus, { label: string; className: string }> = {
  confirmed: { label: 'Confirmada', className: 'bg-palha text-madeira' },
  seated: { label: 'Chegou', className: 'bg-folha text-creme' },
  completed: { label: 'Finalizada', className: 'bg-madeira/10 text-madeira' },
  cancelled: { label: 'Cancelada', className: 'bg-pessego/30 text-madeira' },
  no_show: { label: 'Não veio', className: 'bg-pessego/30 text-madeira' },
};

const bigButton = 'flex h-14 items-center justify-center rounded-full px-4 text-lg font-medium disabled:opacity-60';
const primary = `${bigButton} bg-folha text-creme active:bg-folha-escura`;
const outline = `${bigButton} border-2 border-madeira/25 bg-white text-madeira active:bg-palha`;

/** Página fora do Google: além do cabeçalho X-Robots-Tag (vercel.json), a meta tag. */
function useNoIndex() {
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);
}

export function AdminPage() {
  const [auth, setAuth] = useState<Auth>({ status: 'checking' });
  useNoIndex();

  // Já entrou antes neste celular? Tenta seguir logada sem pedir a senha.
  useEffect(() => {
    restoreSession()
      .then((user) => setAuth({ status: 'in', name: user.name }))
      .catch(() => setAuth({ status: 'out' }));
  }, []);

  async function handleLogout() {
    await logout();
    setAuth({ status: 'out' });
  }

  return (
    <div className="min-h-screen bg-creme text-lg">
      <header className="bg-madeira text-creme">
        <div className="mx-auto flex max-w-xl items-center justify-between px-4 py-3">
          <Logo className="scale-75 origin-left" />
          {auth.status === 'in' && (
            <button type="button" onClick={handleLogout} className="rounded-full px-4 py-2 text-base underline">
              Sair
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-xl px-4 pb-16">
        {auth.status === 'checking' && <p className="mt-10 text-center">Carregando...</p>}
        {auth.status === 'out' && (
          <LoginForm notice={auth.notice} onLogin={(name) => setAuth({ status: 'in', name })} />
        )}
        {auth.status === 'in' && (
          <DayView onExpired={() => setAuth({ status: 'out', notice: 'Sua sessão acabou. Entre de novo, por favor.' })} />
        )}
      </main>
    </div>
  );
}

function LoginForm({ notice, onLogin }: { notice?: string; onLogin: (name: string) => void }) {
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setError('');
    setSending(true);
    try {
      const user = await login(String(data.get('email') ?? '').trim(), String(data.get('password') ?? ''));
      onLogin(user.name);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível entrar. Tente de novo.');
      setSending(false);
    }
  }

  const field =
    'mt-1 block h-14 w-full rounded-xl border border-madeira/25 bg-white px-4 text-lg outline-none focus:border-folha focus:ring-2 focus:ring-folha/30';

  return (
    <form onSubmit={handleSubmit} aria-label="Entrar no painel" className="mt-8 rounded-2xl bg-white p-6 shadow">
      <h1 className="font-serif text-3xl font-semibold">Reservas do dia</h1>
      <p className="mt-1 text-madeira/70">Entre com o e-mail e a senha da equipe.</p>
      {notice && <p className="mt-4 rounded-lg bg-palha px-4 py-3">{notice}</p>}

      <label className="mt-6 block">
        <span className="font-medium">E-mail</span>
        <input name="email" type="email" required autoComplete="username" inputMode="email" className={field} />
      </label>
      <label className="mt-4 block">
        <span className="font-medium">Senha</span>
        <input name="password" type="password" required autoComplete="current-password" className={field} />
      </label>

      {error && (
        <p role="alert" className="mt-4 rounded-lg bg-pessego/25 px-4 py-3 font-medium">
          {error}
        </p>
      )}
      <button type="submit" disabled={sending} className={`${primary} mt-6 w-full`}>
        {sending ? 'Entrando...' : 'Entrar'}
      </button>
    </form>
  );
}

type ListState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; list: AdminReservation[] };

function DayView({ onExpired }: { onExpired: () => void }) {
  const today = todayInRestaurant();
  const [date, setDate] = useState(today);
  const [reload, setReload] = useState(0);
  const [state, setState] = useState<ListState>({ status: 'loading' });
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setState({ status: 'loading' });
    setError('');
    fetchDay(date)
      .then((list) => active && setState({ status: 'ready', list }))
      .catch((err: unknown) => {
        if (!active) return;
        if (isSessionError(err)) onExpired();
        else setState({ status: 'error', message: err instanceof ApiError ? err.message : 'Erro ao buscar reservas' });
      });
    return () => {
      active = false;
    };
    // onExpired muda a cada render do pai e não deve recarregar a lista.
  }, [date, reload]);

  async function changeStatus(reservation: AdminReservation, status: ReservationStatus) {
    setError('');
    try {
      const updated = await updateStatus(reservation.id, status);
      setState((s) =>
        s.status === 'ready'
          ? { status: 'ready', list: s.list.map((r) => (r.id === reservation.id ? { ...r, status: updated.status } : r)) }
          : s,
      );
    } catch (err) {
      if (isSessionError(err)) onExpired();
      else setError(err instanceof ApiError ? err.message : 'Não foi possível mudar o status. Tente de novo.');
    }
  }

  // "Hoje" também serve para atualizar a lista quando já está no dia de hoje.
  function goToday() {
    setDate(today);
    setReload((n) => n + 1);
  }

  const relative = date === today ? 'Hoje' : date === addDays(today, 1) ? 'Amanhã' : date === addDays(today, -1) ? 'Ontem' : '';

  return (
    <>
      <nav aria-label="Escolher o dia" className="sticky top-0 z-10 -mx-4 grid grid-cols-3 gap-2 bg-creme px-4 py-3 shadow-sm">
        <button type="button" onClick={() => setDate(addDays(date, -1))} aria-label="Dia anterior" className={outline}>
          ◀ Antes
        </button>
        <button type="button" onClick={goToday} className={primary}>
          Hoje
        </button>
        <button type="button" onClick={() => setDate(addDays(date, 1))} aria-label="Próximo dia" className={outline}>
          Depois ▶
        </button>
      </nav>

      <div className="mt-4 flex items-end justify-between gap-3">
        <h1 className="font-serif text-3xl leading-tight font-semibold first-letter:uppercase">
          {formatDay(`${date}T12:00:00-03:00`)}
        </h1>
        {relative && <span className="shrink-0 rounded-full bg-madeira px-3 py-1 text-base text-creme">{relative}</span>}
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-lg bg-pessego/25 px-4 py-3 font-medium">
          {error}
        </p>
      )}

      {state.status === 'loading' && <p className="mt-8 text-center">Carregando reservas...</p>}
      {state.status === 'error' && (
        <div className="mt-8 text-center">
          <p>{state.message}</p>
          <button type="button" onClick={() => setReload((n) => n + 1)} className={`${outline} mx-auto mt-4`}>
            Tentar de novo
          </button>
        </div>
      )}
      {state.status === 'ready' && (
        <>
          <p className="mt-4 rounded-2xl bg-madeira px-5 py-4 text-creme" aria-live="polite">
            <span className="font-serif text-5xl font-semibold">{expectedPeople(state.list)}</span>{' '}
            <span className="text-xl">{expectedPeople(state.list) === 1 ? 'pessoa' : 'pessoas'} esperadas</span>
          </p>

          {state.list.length === 0 ? (
            <p className="mt-8 text-center text-madeira/70">Nenhuma reserva para este dia.</p>
          ) : (
            <ul className="mt-4 space-y-4">
              {state.list.map((r) => (
                <ReservationCard key={r.id} reservation={r} onChange={(status) => changeStatus(r, status)} />
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}

function ReservationCard({
  reservation: r,
  onChange,
}: {
  reservation: AdminReservation;
  onChange: (status: ReservationStatus) => Promise<void>;
}) {
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [busy, setBusy] = useState(false);
  const inactive = r.status === 'cancelled' || r.status === 'no_show';
  const status = STATUS[r.status];

  async function change(next: ReservationStatus) {
    setBusy(true);
    await onChange(next);
    setBusy(false);
    setConfirmingCancel(false);
  }

  return (
    <li className={`rounded-2xl bg-white p-5 shadow ${inactive ? 'opacity-60' : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <p className="font-serif text-4xl leading-none font-semibold">{formatTime(r.startsAt)}</p>
        <span className={`rounded-full px-3 py-1 text-base font-medium ${status.className}`}>{status.label}</span>
      </div>
      <p className="mt-2 text-2xl font-semibold break-words">{r.name}</p>
      <p className="text-xl">
        {r.partySize} {r.partySize === 1 ? 'pessoa' : 'pessoas'}
      </p>
      {r.notes && (
        <p className="mt-3 rounded-lg bg-palha px-4 py-3 break-words">
          <span className="font-medium">Obs.:</span> {r.notes}
        </p>
      )}

      <a
        href={whatsappTo(r.phone)}
        target="_blank"
        rel="noreferrer"
        className={`${outline} mt-4 gap-2`}
        aria-label={`WhatsApp de ${r.name}: ${formatPhone(r.phone)}`}
      >
        <WhatsAppIcon className="h-6 w-6 text-[#128C7E]" />
        {formatPhone(r.phone)}
      </a>

      {r.status === 'confirmed' && !confirmingCancel && (
        <div className="mt-3 grid grid-cols-2 gap-3">
          <button type="button" disabled={busy} onClick={() => change('seated')} className={primary}>
            Chegou
          </button>
          <button type="button" disabled={busy} onClick={() => change('no_show')} className={outline}>
            Não veio
          </button>
          <button type="button" disabled={busy} onClick={() => setConfirmingCancel(true)} className={`${outline} col-span-2`}>
            Cancelar reserva
          </button>
        </div>
      )}

      {r.status === 'confirmed' && confirmingCancel && (
        <div role="group" aria-label="Confirmar cancelamento" className="mt-3 rounded-xl bg-pessego/20 p-4">
          <p className="font-medium">Cancelar a reserva de {r.name}?</p>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => change('cancelled')}
              className={`${bigButton} bg-madeira text-creme`}
            >
              Sim, cancelar
            </button>
            <button type="button" disabled={busy} onClick={() => setConfirmingCancel(false)} className={outline}>
              Não
            </button>
          </div>
        </div>
      )}

      {r.status === 'seated' && (
        <button type="button" disabled={busy} onClick={() => change('completed')} className={`${primary} mt-3 w-full`}>
          Finalizar
        </button>
      )}
    </li>
  );
}
