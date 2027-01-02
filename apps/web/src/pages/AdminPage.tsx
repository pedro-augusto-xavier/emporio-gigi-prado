import { useEffect, useState, type FormEvent } from 'react';
import {
  addDays,
  arrivedPeople,
  cancelMessage,
  canWarnAboutCancel,
  expectedPeople,
  fetchClosures,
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
  type ClosurePeriod,
  type ReservationStatus,
} from '../adminApi';
import { ApiError, formatTime } from '../api';
import { Logo } from '../components/Logo';
import { PhotoWall } from '../components/PhotoWall';
import { ChevronIcon, WhatsAppIcon } from '../components/icons';
import { button, dayTitle, figure, panel, primary, secondary } from './adminStyles';
import { ClosuresView, type ClosureDraft } from './ClosuresView';

/**
 * Reservas do dia para a dona e a equipe. Feita para o celular, com a mão ocupada:
 * letra grande, botões grandes, e a ação mais comum ("Chegou") a um toque.
 *
 * Visual: o creme do site como fundo, painéis brancos com borda fina (sem sombra), o verde-folha
 * forte só em marcas pequenas (o botão principal e a barra de chegada) e seus tons claros nas áreas.
 * A Cormorant, a serifada do site, faz um trabalho só: datas, horários e o total de pessoas.
 */

type Auth = { status: 'checking' } | { status: 'out'; notice?: string } | { status: 'in'; name: string };

/** Palavras do salão. "Na mesa" é o cliente que já chegou. */
const STATUS: Record<ReservationStatus, { label: string; className: string }> = {
  confirmed: { label: 'Confirmada', className: 'bg-madeira/7 text-madeira' },
  seated: { label: 'Na mesa', className: 'bg-folha/15 text-folha-escura' },
  completed: { label: 'Finalizada', className: 'bg-madeira/7 text-madeira/80' },
  cancelled: { label: 'Cancelada', className: 'bg-pessego/25 text-[#7a2e1c]' },
  no_show: { label: 'Não veio', className: 'bg-pessego/25 text-[#7a2e1c]' },
};

const clock = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

const hourInRestaurant = new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Sao_Paulo' });

function greeting(): string {
  const hour = Number(hourInRestaurant.format(new Date()));
  if (hour >= 5 && hour < 12) return 'Bom dia';
  return hour >= 12 && hour < 18 ? 'Boa tarde' : 'Boa noite';
}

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

  if (auth.status === 'out') {
    return <LoginForm notice={auth.notice} onLogin={(name) => setAuth({ status: 'in', name })} />;
  }

  return (
    <div className="min-h-screen bg-creme text-lg text-madeira">
      <header className="border-b border-madeira/10">
        <div className="mx-auto flex h-16 max-w-xl items-center justify-between px-4">
          <Logo className="origin-left scale-[0.7]" />
          {auth.status === 'in' && (
            <button
              type="button"
              onClick={handleLogout}
              className="h-11 rounded-full px-4 text-base text-madeira/80 underline-offset-4 hover:underline"
            >
              Sair
            </button>
          )}
        </div>
      </header>

      {auth.status === 'checking' && <p className="mt-12 text-center text-madeira/70">Abrindo o painel...</p>}
      {auth.status === 'in' && (
        <Panel onExpired={() => setAuth({ status: 'out', notice: 'Sua sessão acabou. Entre de novo, por favor.' })} />
      )}
    </div>
  );
}

function LoginForm({ notice, onLogin }: { notice?: string; onLogin: (name: string) => void }) {
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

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
    'block h-14 w-full rounded-xl bg-creme px-4 text-lg text-madeira outline-none focus:bg-white focus:ring-4 focus:ring-palha/50';

  // Os pratos da casa passam pela tela toda; o cartão muda de cor com as cores da comida.
  // Tudo para quando alguém começa a digitar (veja .tela-viva no index.css).
  return (
    <main className="tela-viva relative flex min-h-svh flex-col justify-end overflow-hidden bg-madeira-escura p-3 text-lg text-creme lg:flex-row lg:items-center lg:p-10 xl:pr-24">
      <PhotoWall />
      <div className="cores relative w-full rounded-3xl p-6 lg:w-[30rem] lg:p-12">
        <form onSubmit={handleSubmit} aria-label="Entrar no painel" className="em-cascata">
          <Logo className="w-fit text-palha" />
          <h1 className="mt-5 font-serif text-6xl leading-none font-semibold tracking-tight lg:mt-10 lg:text-8xl">{greeting()}</h1>
          <p className="mt-3 lg:mt-5">
            Entre para ver as reservas de hoje, <span className="whitespace-nowrap">{dayTitle(todayInRestaurant()).toLowerCase()}.</span>
          </p>
          {notice && <p className="mt-5 rounded-xl bg-palha px-4 py-3 text-base text-madeira">{notice}</p>}

          <label className="mt-5 block lg:mt-8">
            <span className="mb-2 block text-base font-medium">E-mail</span>
            <input name="email" type="email" required autoComplete="username" inputMode="email" className={field} />
          </label>
          <label htmlFor="senha" className="mt-4 mb-2 block text-base font-medium">
            Senha
          </label>
          <div className="relative">
            <input
              id="senha"
              name="password"
              type={showPassword ? 'text' : 'password'}
              required
              autoComplete="current-password"
              className={`${field} pr-28`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((shown) => !shown)}
              aria-label={showPassword ? 'Esconder senha' : 'Mostrar senha'}
              className="absolute inset-y-1 right-1 rounded-lg px-4 text-base font-medium text-madeira hover:bg-madeira/10 focus-visible:outline-2 focus-visible:outline-madeira"
            >
              {showPassword ? 'Esconder' : 'Mostrar'}
            </button>
          </div>

          {error && (
            <p role="alert" className="mt-5 rounded-xl bg-[#fbe3da] px-4 py-3 text-base font-medium text-[#7a2e1c]">
              {error}
            </p>
          )}
          <button type="submit" disabled={sending} className={`${button} mt-6 w-full bg-palha text-madeira-escura hover:bg-white focus-visible:outline-palha!`}>
            {sending ? 'Entrando...' : 'Entrar'}
          </button>
        </form>
      </div>
    </main>
  );
}

type ListState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; list: AdminReservation[]; loadedAt: Date };

/** As duas telas do painel: as reservas do dia e os fechamentos da casa. */
function Panel({ onExpired }: { onExpired: () => void }) {
  const [date, setDate] = useState(todayInRestaurant());
  const [screen, setScreen] = useState<'day' | 'closures'>('day');
  const [draft, setDraft] = useState<ClosureDraft>();

  function openClosures() {
    setScreen('closures');
    window.scrollTo(0, 0);
  }

  /** Saiu sem ser para olhar uma reserva: o que estava preenchido não volta. */
  function leaveClosures(day: string, kept?: ClosureDraft) {
    setDraft(kept);
    setDate(day);
    setScreen('day');
    window.scrollTo(0, 0);
  }

  return screen === 'day' ? (
    <DayView date={date} setDate={setDate} onClosures={openClosures} onExpired={onExpired} />
  ) : (
    <ClosuresView date={date} draft={draft} onDay={leaveClosures} onExpired={onExpired} />
  );
}

/** Leva para os fechamentos. No dia em que a casa não abre, diz por quê. */
function ClosureBar({ closed, onOpen }: { closed?: ClosurePeriod; onOpen: () => void }) {
  if (!closed) {
    return (
      <button type="button" onClick={onOpen} className={`${secondary} mt-4 w-full`}>
        Fechar o restaurante
      </button>
    );
  }
  return (
    <section aria-label="Casa fechada" className="mt-4 rounded-2xl bg-palha px-5 py-4">
      <p className="text-xl font-semibold">Fechado neste dia</p>
      <p className="wrap-break-word">{closed.reason}</p>
      <button type="button" onClick={onOpen} className={`${secondary} mt-3 w-full`}>
        Ver ou mudar
      </button>
    </section>
  );
}

function DayView({
  date,
  setDate,
  onClosures,
  onExpired,
}: {
  date: string;
  setDate: (date: string) => void;
  onClosures: () => void;
  onExpired: () => void;
}) {
  const today = todayInRestaurant();
  const [closures, setClosures] = useState<ClosurePeriod[]>([]);
  const [reload, setReload] = useState(0);
  const [state, setState] = useState<ListState>({ status: 'loading' });
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setError('');
    // Ao trocar de dia mostra o esqueleto; ao atualizar o mesmo dia, mantém a lista até chegar a nova.
    setState((s) => (s.status === 'ready' && reload > 0 ? s : { status: 'loading' }));
    fetchDay(date)
      .then((list) => active && setState({ status: 'ready', list, loadedAt: new Date() }))
      .catch((err: unknown) => {
        if (!active) return;
        if (isSessionError(err)) onExpired();
        else setState({ status: 'error', message: err instanceof ApiError ? err.message : 'Erro ao buscar as reservas.' });
      });
    return () => {
      active = false;
    };
    // onExpired muda a cada render do pai e não deve recarregar a lista.
  }, [date, reload]);

  // Se esta busca falhar, as reservas aparecem do mesmo jeito: só falta a faixa de dia fechado.
  useEffect(() => {
    let active = true;
    fetchClosures()
      .then(({ closures: list, fixed }) => active && setClosures(fixed ? [...list, fixed] : list))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [reload]);

  function goTo(next: string) {
    setReload(0);
    setDate(next);
  }

  async function changeStatus(reservation: AdminReservation, status: ReservationStatus) {
    setError('');
    try {
      const updated = await updateStatus(reservation.id, status);
      setState((s) =>
        s.status === 'ready'
          ? { ...s, list: s.list.map((r) => (r.id === reservation.id ? { ...r, status: updated.status } : r)) }
          : s,
      );
    } catch (err) {
      if (isSessionError(err)) onExpired();
      else setError(err instanceof ApiError ? err.message : 'Não foi possível mudar o status. Tente de novo.');
    }
  }

  const relative = date === today ? 'Hoje' : date === addDays(today, 1) ? 'Amanhã' : date === addDays(today, -1) ? 'Ontem' : '';

  return (
    <>
      <nav
        aria-label="Escolher o dia"
        className="sticky top-0 z-10 border-b border-madeira/10 bg-creme"
      >
        <div className="mx-auto grid max-w-xl grid-cols-[3.5rem_1fr_3.5rem] items-center gap-2 px-4 py-3">
          <button type="button" onClick={() => goTo(addDays(date, -1))} aria-label="Dia anterior" className={`${secondary} px-0`}>
            <ChevronIcon className="h-6 w-6 rotate-180" />
          </button>
          <div className="min-w-0 text-center">
            <h1 className={`${figure} text-[1.75rem] leading-tight`}>{dayTitle(date)}</h1>
            {date === today ? (
              <p className="text-base font-medium text-folha-escura">Hoje</p>
            ) : (
              <button
                type="button"
                onClick={() => goTo(today)}
                className="mx-auto flex h-9 items-center gap-1 rounded-full bg-folha/10 px-3 text-base font-medium whitespace-nowrap text-folha-escura hover:bg-folha/15 max-[399px]:px-2 max-[399px]:text-sm"
              >
                {/* Em tela muito estreita os dois não cabem: a data já está logo acima, e o leitor de tela ainda lê. */}
                {relative && <span className="text-madeira/75 max-[374px]:sr-only">{relative} ·</span>} Voltar para hoje
              </button>
            )}
          </div>
          <button type="button" onClick={() => goTo(addDays(date, 1))} aria-label="Próximo dia" className={`${secondary} px-0`}>
            <ChevronIcon className="h-6 w-6" />
          </button>
        </div>
      </nav>

      <main className="mx-auto max-w-xl px-4 pt-4 pb-16">
        {state.status === 'ready' ? (
          <DaySummary list={state.list} loadedAt={state.loadedAt} onRefresh={() => setReload((n) => n + 1)} />
        ) : (
          <div aria-hidden="true" className={`${panel} h-38`} />
        )}

        <ClosureBar closed={closures.find((c) => c.from <= date && date <= c.until)} onOpen={onClosures} />

        {error && (
          <p role="alert" className="mt-4 rounded-xl bg-pessego/20 px-4 py-3 text-base font-medium text-[#7a2e1c]">
            {error}
          </p>
        )}

        {state.status === 'loading' && <ListSkeleton />}
        {state.status === 'error' && (
          <div className={`${panel} mt-4 p-5`}>
            <p>{state.message}</p>
            <button type="button" onClick={() => setReload((n) => n + 1)} className={`${secondary} mt-4`}>
              Tentar de novo
            </button>
          </div>
        )}
        {state.status === 'ready' &&
          (state.list.length === 0 ? (
            <p className="mt-4 rounded-2xl border border-dashed border-madeira/25 px-5 py-6 text-center text-madeira/75">
              Nenhuma reserva para {dayTitle(date).toLowerCase()}.
            </p>
          ) : (
            <ul className={`${panel} mt-4 divide-y divide-madeira/10`}>
              {state.list.map((r) => (
                <ReservationRow key={r.id} reservation={r} onChange={(status) => changeStatus(r, status)} />
              ))}
            </ul>
          ))}
      </main>
    </>
  );
}

/** O maior bloco da tela responde à pergunta dela: quantas pessoas vêm e quantas já chegaram. */
function DaySummary({ list, loadedAt, onRefresh }: { list: AdminReservation[]; loadedAt: Date; onRefresh: () => void }) {
  const expected = expectedPeople(list);
  const arrived = arrivedPeople(list);
  const share = expected === 0 ? 0 : Math.round((arrived / expected) * 100);

  return (
    <section aria-label="Resumo do dia" className={`${panel} px-5 pt-5 pb-3`}>
      <p className="flex items-baseline gap-2" aria-live="polite">
        <span className={`${figure} text-[2.5rem] leading-none`}>{expected}</span>{' '}
        <span className="text-xl">{expected === 1 ? 'pessoa esperada' : 'pessoas esperadas'}</span>
      </p>

      {expected > 0 && (
        <>
          <div
            role="meter"
            aria-label="Pessoas que já chegaram"
            aria-valuemin={0}
            aria-valuemax={expected}
            aria-valuenow={arrived}
            className="mt-4 h-2.5 overflow-hidden rounded-full bg-folha/15"
          >
            <div className="h-full rounded-full bg-folha transition-[width] duration-300" style={{ width: `${share}%` }} />
          </div>
          <p className="mt-2 text-base">
            <span className="font-medium">{arrived}</span> já {arrived === 1 ? 'chegou' : 'chegaram'} · faltam{' '}
            <span className="font-medium">{expected - arrived}</span>
          </p>
        </>
      )}

      <div className="mt-3 flex items-center justify-between gap-3 border-t border-madeira/10 pt-1 text-sm text-madeira/75">
        <span className="whitespace-nowrap">Atualizado às {clock.format(loadedAt)}</span>
        <button
          type="button"
          onClick={onRefresh}
          className="-mr-2 h-11 rounded-full px-2 font-medium text-folha-escura underline underline-offset-4"
        >
          Atualizar
        </button>
      </div>
    </section>
  );
}

/** Enquanto carrega: o desenho final, com barras cinza no lugar dos valores. */
function ListSkeleton() {
  return (
    <div aria-hidden="true" className={`${panel} mt-4 divide-y divide-madeira/10`}>
      {[0, 1, 2].map((i) => (
        <div key={i} className="grid grid-cols-[4.25rem_1fr] gap-x-3 p-4">
          <div className="h-7 w-14 rounded bg-madeira/10" />
          <div>
            <div className="h-6 w-40 rounded bg-madeira/10" />
            <div className="mt-2 h-5 w-24 rounded bg-madeira/6" />
          </div>
        </div>
      ))}
    </div>
  );
}

function ReservationRow({
  reservation: r,
  onChange,
}: {
  reservation: AdminReservation;
  onChange: (status: ReservationStatus) => Promise<void>;
}) {
  // "Não veio" e "Cancelar" ficam atrás de "Outras opções": são raros e não podem ser tocados sem querer.
  const [panelOpen, setPanelOpen] = useState<'closed' | 'options' | 'cancel'>('closed');
  const [busy, setBusy] = useState(false);
  const inactive = r.status === 'cancelled' || r.status === 'no_show';
  const status = STATUS[r.status];

  async function change(next: ReservationStatus) {
    setBusy(true);
    await onChange(next);
    setBusy(false);
    setPanelOpen('closed');
  }

  return (
    <li className={`grid grid-cols-[4.25rem_1fr] gap-x-3 px-4 py-4 ${inactive ? 'text-madeira/70' : ''}`}>
      <p className={`${figure} pt-0.5 text-[1.75rem] leading-none`}>{formatTime(r.startsAt)}</p>

      <div className="min-w-0">
        <p className="text-xl leading-snug font-semibold wrap-break-word">{r.name}</p>
        <div className="mt-0.5 flex flex-wrap items-center justify-between gap-x-1.5 gap-y-1">
          <p className="whitespace-nowrap">
            {r.partySize} {r.partySize === 1 ? 'pessoa' : 'pessoas'}
          </p>
          <span className={`flex-none rounded-full px-2.5 py-0.5 text-sm font-medium whitespace-nowrap ${status.className}`}>
            {status.label}
          </span>
        </div>
        {r.notes && <p className="mt-2 rounded-[10px] bg-palha/70 px-3 py-2 text-base wrap-break-word">{r.notes}</p>}
        <a
          href={whatsappTo(r.phone)}
          target="_blank"
          rel="noreferrer"
          aria-label={`WhatsApp de ${r.name}: ${formatPhone(r.phone)}`}
          className="mt-1 inline-flex h-11 items-center gap-2 rounded-full font-medium whitespace-nowrap tabular-nums underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-folha max-[359px]:text-base"
        >
          <WhatsAppIcon className="h-5 w-5 flex-none text-[#128C7E]" />
          {formatPhone(r.phone)}
        </a>
      </div>

      {r.status === 'confirmed' && (
        <div className="col-span-2 mt-2">
          {panelOpen === 'cancel' ? (
            <div role="group" aria-label="Confirmar cancelamento" className="rounded-xl bg-pessego/15 p-4">
              <p className="font-medium wrap-break-word">Cancelar a reserva de {r.name}?</p>
              <div className="mt-3 grid gap-2">
                <button type="button" disabled={busy} onClick={() => change('cancelled')} className={`${button} bg-madeira text-creme`}>
                  Sim, cancelar
                </button>
                <button type="button" disabled={busy} onClick={() => setPanelOpen('closed')} className={secondary}>
                  Não
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex gap-2">
                <button type="button" disabled={busy} onClick={() => change('seated')} className={`${primary} flex-1`}>
                  Chegou
                </button>
                <button
                  type="button"
                  aria-label="Outras opções"
                  aria-expanded={panelOpen === 'options'}
                  onClick={() => setPanelOpen(panelOpen === 'options' ? 'closed' : 'options')}
                  className={`${secondary} w-28 px-0`}
                >
                  {panelOpen === 'options' ? 'Fechar' : 'Mais'}
                </button>
              </div>
              {panelOpen === 'options' && (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button type="button" disabled={busy} onClick={() => change('no_show')} className={`${secondary} px-2`}>
                    Não veio
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setPanelOpen('cancel')}
                    className={`${secondary} px-2 text-[#7a2e1c]`}
                  >
                    Cancelar
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {canWarnAboutCancel(r) && (
        <div role="group" aria-label="Avisar o cliente" className="col-span-2 mt-2 rounded-xl bg-folha/10 p-4 text-madeira">
          <p className="font-medium">Avise o cliente que a reserva foi cancelada</p>
          <p className="mt-1 text-base">A mensagem já vai escrita, é só tocar em enviar.</p>
          <a href={whatsappTo(r.phone, cancelMessage(r))} target="_blank" rel="noreferrer" className={`${primary} mt-3 w-full max-[359px]:text-base`}>
            <WhatsAppIcon className="h-6 w-6 flex-none" />
            Avisar no WhatsApp
          </a>
          <p className="mt-3 text-base text-madeira/80">Já avisou, ou foi o cliente que pediu? Então não precisa.</p>
        </div>
      )}

      {r.status === 'seated' && (
        <div className="col-span-2 mt-2">
          <button type="button" disabled={busy} onClick={() => change('completed')} className={`${primary} w-full`}>
            Finalizar
          </button>
        </div>
      )}
    </li>
  );
}
