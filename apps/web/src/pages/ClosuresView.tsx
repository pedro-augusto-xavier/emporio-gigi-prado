import { useEffect, useState, type FormEvent } from 'react';
import {
  fetchClosureReservations,
  fetchClosures,
  formatPhone,
  isSessionError,
  removeClosure,
  saveClosure,
  todayInRestaurant,
  whatsappTo,
  type Closure,
  type ClosureList,
  type ClosurePeriod,
  type ClosureReservation,
} from '../adminApi';
import { ApiError, formatTime } from '../api';
import { ChevronIcon, WhatsAppIcon } from '../components/icons';
import { button, dayTitle, figure, panel, primary, secondary } from './adminStyles';

/**
 * Fechar o restaurante por um dia ou por um período, sem mexer no código. O site avisa, as reservas
 * desses dias travam e tudo volta sozinho no dia seguinte ao último.
 *
 * Nada aqui cancela reserva nem fala com cliente: a tela mostra quem já reservou e a casa decide.
 */

const REASONS = ['Férias', 'Evento fechado', 'Manutenção'];
const field =
  'block h-14 w-full min-w-0 appearance-none rounded-xl border border-madeira/20 bg-white px-4 text-left text-lg leading-[54px] text-madeira outline-none focus:border-folha focus:ring-4 focus:ring-folha/20';
const warning = 'rounded-xl bg-pessego/20 px-4 py-3 text-base font-medium text-[#7a2e1c]';

const messageOf = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);

const shortDay = (date: string) => date.slice(5).split('-').reverse().join('/');

/** "Quarta, 20/01" ou "de quarta, 20/01 a sexta, 22/01". */
function periodText({ from, until }: Pick<ClosurePeriod, 'from' | 'until'>): string {
  return from === until ? dayTitle(from) : `De ${dayTitle(from).toLowerCase()} a ${dayTitle(until).toLowerCase()}`;
}

/** A pergunta nasce embaixo da dobra no celular: sem isto, parece que já fechou e falta o "Sim". O foco vai junto. */
function bringIntoView(box: HTMLElement | null) {
  box?.focus({ preventScroll: true });
  box?.scrollIntoView?.({ block: 'center' });
}

/** Dia da reserva no fuso do restaurante. */
const dayOf = (r: ClosureReservation) => todayInRestaurant(new Date(r.startsAt));

/** O que já estava preenchido quando a pessoa foi olhar o dia de uma reserva. */
export interface ClosureDraft {
  /** Vazio quando é um fechamento novo. */
  id?: string;
  several: boolean;
  from: string;
  lastDay: string;
  choice: string;
  other: string;
}

export function ClosuresView({
  date,
  draft,
  onDay,
  onExpired,
}: {
  /** O dia que estava na tela: já vem escolhido. */
  date: string;
  draft?: ClosureDraft;
  /** Com `draft`, o formulário volta preenchido quando a pessoa voltar. */
  onDay: (date: string, draft?: ClosureDraft) => void;
  onExpired: () => void;
}) {
  const [list, setList] = useState<ClosureList | null>(null);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState<Closure | 'new' | null>(null);
  const [done, setDone] = useState('');
  // Só vale para o primeiro formulário que abre: depois de salvar ou desistir, o próximo começa limpo.
  const [kept, setKept] = useState(draft);

  useEffect(() => {
    let active = true;
    setLoadError('');
    fetchClosures()
      .then((next) => {
        if (!active) return;
        setList(next);
        if (reload > 0) return;
        const drafted = draft?.id && next.closures.find((c) => c.id === draft.id);
        if (drafted) setEditing(drafted);
        // Nada marcado: quem chegou aqui quer fechar, então o formulário já vem aberto.
        else if (next.closures.length === 0 || (draft && !draft.id)) setEditing('new');
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (isSessionError(err)) onExpired();
        else setLoadError(messageOf(err, 'Erro ao buscar os fechamentos.'));
      });
    return () => {
      active = false;
    };
    // onExpired muda a cada render do pai e não deve recarregar a lista.
  }, [reload]);

  function edit(next: Closure | 'new' | null) {
    setKept(undefined);
    setDone('');
    setEditing(next);
  }

  function finish(message: string) {
    edit(null);
    setDone(message);
    setReload((n) => n + 1);
    window.scrollTo(0, 0);
  }

  const today = todayInRestaurant();
  /** Por cima das férias do código: tirar este não reabre a casa. */
  const insideFixed = (c: ClosurePeriod) => !!list?.fixed && c.from <= list.fixed.until && list.fixed.from <= c.until;

  return (
    <main className="mx-auto max-w-xl px-4 pt-3 pb-16">
      <button
        type="button"
        onClick={() => onDay(date)}
        className="-ml-2 flex h-11 items-center gap-1 rounded-full px-2 text-base font-medium text-folha-escura underline-offset-4 hover:underline"
      >
        <ChevronIcon className="h-5 w-5 rotate-180" />
        Voltar para as reservas
      </button>
      <h1 className={`${figure} mt-2 text-[2.25rem] leading-tight`}>Fechar o restaurante</h1>

      {done && (
        <p role="status" className="mt-4 rounded-xl bg-folha/15 px-4 py-3 text-base font-medium text-folha-escura">
          {done}
        </p>
      )}
      {loadError && (
        <div className={`${panel} mt-4 p-5`}>
          <p role="alert">{loadError}</p>
          <button type="button" onClick={() => setReload((n) => n + 1)} className={`${secondary} mt-4`}>
            Tentar de novo
          </button>
        </div>
      )}
      {!list && !loadError && <p className="mt-6 text-center text-madeira/70">Abrindo...</p>}

      {list?.fixed && (
        <section aria-label={list.fixed.reason} className={`${panel} mt-4 p-5`}>
          <ClosureTitle closure={list.fixed} today={today} />
          <p className="mt-2 text-base text-madeira/80">Este já foi publicado junto com o site. Ele acaba sozinho, não precisa fazer nada.</p>
        </section>
      )}
      {list?.closures.map((closure) =>
        editing !== null && editing !== 'new' && editing.id === closure.id ? (
          <ClosureForm
            key={closure.id}
            closure={closure}
            draft={kept?.id === closure.id ? kept : undefined}
            start={closure.from}
            today={today}
            onCancel={() => edit(null)}
            onSaved={() => finish('Pronto, as datas mudaram. O site já está com as novas.')}
            onDay={onDay}
            onExpired={onExpired}
          />
        ) : (
          <ClosureCard
            key={closure.id}
            closure={closure}
            today={today}
            onEdit={() => edit(closure)}
            onRemoved={(message) => finish(insideFixed(closure) ? `Pronto, este fechamento saiu. As férias seguem até ${shortDay(list.fixed!.until)}.` : message)}
            onDay={onDay}
            onExpired={onExpired}
          />
        ),
      )}

      {list && editing === 'new' && (
        <ClosureForm
          draft={kept && !kept.id ? kept : undefined}
          start={date >= today ? date : today}
          today={today}
          onCancel={list.closures.length > 0 ? () => edit(null) : undefined}
          onSaved={() => finish('Pronto, está marcado. O site avisa e ninguém consegue reservar nesses dias.')}
          onDay={onDay}
          onExpired={onExpired}
        />
      )}
      {list && editing === null && (
        <button
          type="button"
          onClick={() => edit('new')}
          className={`${secondary} mt-4 w-full`}
        >
          {list.closures.length > 0 ? 'Marcar outro fechamento' : 'Marcar um fechamento'}
        </button>
      )}
    </main>
  );
}

function ClosureTitle({ closure, today }: { closure: ClosurePeriod; today: string }) {
  const now = closure.from <= today;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 className="min-w-0 text-xl font-semibold wrap-break-word">{closure.reason}</h2>
        <span
          className={`flex-none rounded-full px-2.5 py-0.5 text-sm font-medium whitespace-nowrap ${now ? 'bg-pessego/25 text-[#7a2e1c]' : 'bg-madeira/7'}`}
        >
          {now ? 'Fechado agora' : 'Marcado'}
        </span>
      </div>
      <p className="mt-1">{periodText(closure)}</p>
    </>
  );
}

function ClosureCard({
  closure,
  today,
  onEdit,
  onRemoved,
  onDay,
  onExpired,
}: {
  closure: Closure;
  today: string;
  onEdit: () => void;
  onRemoved: (message: string) => void;
  onDay: (date: string) => void;
  onExpired: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const now = closure.from <= today;

  async function remove() {
    setBusy(true);
    setError('');
    try {
      await removeClosure(closure.id);
      onRemoved(now ? 'Pronto, a casa está aberta de novo no site.' : 'Pronto, a casa não vai mais fechar nesses dias.');
    } catch (err) {
      if (isSessionError(err)) return onExpired();
      setError(messageOf(err, 'Não foi possível reabrir. Tente de novo.'));
      setBusy(false);
    }
  }

  return (
    <section aria-label={closure.reason} className={`${panel} mt-4 p-5`}>
      <ClosureTitle closure={closure} today={today} />
      <Booked list={closure.reservations} onDay={onDay} />
      {error && (
        <p role="alert" className={`${warning} mt-4`}>
          {error}
        </p>
      )}
      {asking ? (
        <div ref={bringIntoView} tabIndex={-1} role="group" aria-label="Confirmar" className="mt-4 rounded-xl bg-palha/70 p-4 outline-none">
          <p className="font-medium">{now ? 'Reabrir o restaurante agora?' : 'Desistir de fechar nesses dias?'}</p>
          <p className="mt-1 text-base">O aviso sai do site e as reservas voltam a funcionar.</p>
          <div className="mt-3 grid gap-2">
            <button type="button" disabled={busy} onClick={remove} className={primary}>
              {now ? 'Sim, reabrir' : 'Sim, desistir'}
            </button>
            <button type="button" disabled={busy} onClick={() => setAsking(false)} className={secondary}>
              Não
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-4 grid gap-2 min-[400px]:grid-cols-2">
          <button type="button" onClick={onEdit} className={secondary}>
            Mudar datas
          </button>
          <button type="button" onClick={() => setAsking(true)} className={`${secondary} px-2`}>
            {now ? 'Reabrir' : 'Não fechar mais'}
          </button>
        </div>
      )}
    </section>
  );
}

/** Quem já tinha reservado. Cada linha leva ao dia, onde a reserva pode ser cancelada e o cliente avisado. */
function Booked({ list, onDay }: { list: ClosureReservation[]; onDay: (date: string) => void }) {
  if (list.length === 0) return null;
  return (
    <div className="mt-4 rounded-xl bg-pessego/15 p-4">
      <p className="font-medium">
        {list.length === 1 ? '1 reserva já feita nesses dias' : `${list.length} reservas já feitas nesses dias`}
      </p>
      <p className="mt-1 text-base">Fechar não cancela nem avisa ninguém. Fale com cada cliente e cancele no dia da reserva.</p>
      <ul className="mt-2 divide-y divide-madeira/15">
        {list.map((r) => (
          <li key={r.id} className="py-3 last:pb-0">
            <p className="font-semibold wrap-break-word">{r.name}</p>
            <p className="text-base">
              {dayTitle(dayOf(r))}, às {formatTime(r.startsAt)}, {r.partySize} {r.partySize === 1 ? 'pessoa' : 'pessoas'}
            </p>
            <div className="flex flex-wrap gap-x-5">
              <a
                href={whatsappTo(r.phone)}
                target="_blank"
                rel="noreferrer"
                aria-label={`WhatsApp de ${r.name}: ${formatPhone(r.phone)}`}
                className="inline-flex h-11 items-center gap-2 text-base font-medium whitespace-nowrap underline-offset-4 hover:underline"
              >
                <WhatsAppIcon className="h-5 w-5 flex-none text-[#128C7E]" />
                {formatPhone(r.phone)}
              </a>
              <button
                type="button"
                onClick={() => onDay(dayOf(r))}
                aria-label={`Abrir o dia da reserva de ${r.name}`}
                className="h-11 text-base font-medium text-folha-escura underline underline-offset-4"
              >
                Abrir o dia
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ClosureForm({
  closure,
  draft,
  start,
  today,
  onCancel,
  onSaved,
  onDay,
  onExpired,
}: {
  /** Preenchido quando é para mudar um fechamento que já existe. */
  closure?: Closure;
  draft?: ClosureDraft;
  start: string;
  today: string;
  onCancel?: () => void;
  onSaved: () => void;
  onDay: (date: string, draft: ClosureDraft) => void;
  onExpired: () => void;
}) {
  const [several, setSeveral] = useState(draft?.several ?? (closure ? closure.from !== closure.until : false));
  const [from, setFrom] = useState(draft?.from ?? start);
  const [lastDay, setLastDay] = useState(draft?.lastDay ?? closure?.until ?? start);
  const [choice, setChoice] = useState(draft?.choice ?? (closure ? (REASONS.includes(closure.reason) ? closure.reason : 'Outro') : ''));
  const [other, setOther] = useState(draft?.other ?? (closure && !REASONS.includes(closure.reason) ? closure.reason : ''));
  const [booked, setBooked] = useState<ClosureReservation[] | 'error'>([]);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const until = several ? lastDay : from;
  const reason = (choice === 'Outro' ? other : choice).trim();
  const validPeriod = from !== '' && until !== '' && from <= until;
  // Já começou: o primeiro dia ficou para trás e só o último pode mudar.
  const started = closure !== undefined && closure.from < today;

  useEffect(() => {
    if (!validPeriod) return setBooked([]);
    let active = true;
    fetchClosureReservations(from, until)
      .then((next) => active && setBooked(next))
      .catch((err: unknown) => {
        if (!active) return;
        if (isSessionError(err)) onExpired();
        else setBooked('error');
      });
    return () => {
      active = false;
    };
  }, [from, until, validPeriod]);

  /** Mexeu em alguma coisa: a confirmação era do que estava escrito antes. */
  function change(update: () => void) {
    update();
    setAsking(false);
    setError('');
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!from || !until) return setError('Escolha o dia.');
    if (until < from) return setError('O último dia não pode ser antes do primeiro.');
    if (reason.length < 3) return setError(choice === 'Outro' ? 'Escreva o motivo.' : 'Escolha o motivo.');
    setError('');
    setAsking(true);
  }

  async function save() {
    setBusy(true);
    try {
      await saveClosure({ from, until, reason }, closure?.id);
      onSaved();
    } catch (err) {
      if (isSessionError(err)) return onExpired();
      setError(messageOf(err, 'Não foi possível salvar. Tente de novo.'));
      setAsking(false);
      setBusy(false);
    }
  }

  const option = (selected: boolean) =>
    `${button} border px-3 ${selected ? 'border-folha bg-folha text-creme' : 'border-madeira/20 bg-white text-madeira hover:border-madeira/40'}`;

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      aria-label={closure ? 'Mudar o fechamento' : 'Novo fechamento'}
      className={`${panel} mt-4 p-5`}
    >
      <fieldset>
        <legend className="text-xl font-semibold">Quando?</legend>
        {!started && (
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" aria-pressed={!several} onClick={() => change(() => setSeveral(false))} className={option(!several)}>
              Um dia só
            </button>
            <button
              type="button"
              aria-pressed={several}
              onClick={() =>
                change(() => {
                  setSeveral(true);
                  if (lastDay < from) setLastDay(from);
                })
              }
              className={option(several)}
            >
              Vários dias
            </button>
          </div>
        )}
        <div className={`mt-4 grid gap-4 ${several ? 'min-[420px]:grid-cols-2' : ''}`}>
          <label className="block min-w-0">
            <span className="mb-2 block text-base font-medium">{several ? 'Primeiro dia fechado' : 'Dia fechado'}</span>
            <input
              type="date"
              value={from}
              min={started ? undefined : today}
              disabled={started}
              onChange={(e) => change(() => setFrom(e.target.value))}
              className={`${field} disabled:bg-madeira/7`}
            />
          </label>
          {several && (
            <label className="block min-w-0">
              <span className="mb-2 block text-base font-medium">Último dia fechado</span>
              <input
                type="date"
                value={lastDay}
                min={from > today ? from : today}
                onChange={(e) => change(() => setLastDay(e.target.value))}
                className={field}
              />
            </label>
          )}
        </div>
        {validPeriod && <p className="mt-3 text-base text-madeira/80">{periodText({ from, until })}.</p>}
      </fieldset>

      <fieldset className="mt-6">
        <legend className="text-xl font-semibold">Por quê?</legend>
        <p className="mt-1 text-base text-madeira/80">O cliente vê este motivo no site.</p>
        <div className="mt-3 grid grid-cols-2 gap-2 max-[359px]:grid-cols-1">
          {[...REASONS, 'Outro'].map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={choice === name}
              onClick={() => change(() => setChoice(name))}
              className={`${option(choice === name)} max-[399px]:text-base`}
            >
              {name}
            </button>
          ))}
        </div>
        {choice === 'Outro' && (
          <label className="mt-4 block">
            <span className="mb-2 block text-base font-medium">Escreva o motivo</span>
            <input
              value={other}
              maxLength={40}
              placeholder="Ex.: falta de luz"
              onChange={(e) => change(() => setOther(e.target.value))}
              className={field}
            />
          </label>
        )}
      </fieldset>

      {booked === 'error' ? (
        <p className={`${warning} mt-5`}>Não deu para ver se já tem reserva nesses dias. Confira dia por dia antes de fechar.</p>
      ) : (
        <Booked list={booked} onDay={(day) => onDay(day, { id: closure?.id, several, from, lastDay, choice, other })} />
      )}
      {error && (
        <p role="alert" className={`${warning} mt-5`}>
          {error}
        </p>
      )}

      {asking ? (
        <div ref={bringIntoView} tabIndex={-1} role="group" aria-label="Confirmar" className="mt-5 rounded-xl bg-palha/70 p-4 outline-none">
          <p className="font-medium wrap-break-word">
            {closure ? 'Fica fechado assim?' : from <= today ? 'Fechar a partir de hoje?' : 'Fechar o restaurante?'} {periodText({ from, until })} ({reason}).
          </p>
          <p className="mt-1 text-base">
            Ninguém consegue reservar nesses dias. O aviso entra no site 15 dias antes e sai sozinho.
          </p>
          <div className="mt-3 grid gap-2">
            <button type="button" disabled={busy} onClick={save} className={primary}>
              {busy ? 'Salvando...' : 'Sim, fechar'}
            </button>
            <button type="button" disabled={busy} onClick={() => setAsking(false)} className={secondary}>
              Não
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-6 grid gap-2">
          <button type="submit" className={primary}>
            {closure ? 'Salvar' : 'Fechar o restaurante'}
          </button>
          {onCancel && (
            <button type="button" onClick={onCancel} className={secondary}>
              Não mudar nada
            </button>
          )}
        </div>
      )}
    </form>
  );
}
