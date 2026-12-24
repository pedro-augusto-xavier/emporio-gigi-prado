import type { RestaurantConfig } from '../../config/restaurant.js';
import { closedHolidayName, openingWindowsOn, weekdayOf } from '../reservations/availability.js';

// Entende dia e horário digitados. Recebe o texto já sem acento e em minúsculas (veja normalize em conversation.ts).

const DAY = 24 * 60 * 60_000;
const WEEKDAY = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
export const WEEKDAY_LABELS = [
  'domingo',
  'segunda-feira',
  'terça-feira',
  'quarta-feira',
  'quinta-feira',
  'sexta-feira',
  'sábado',
];

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T12:00:00Z`) + days * DAY).toISOString().slice(0, 10);

/** "AAAA-MM-DD", ou null se a data não existe (ex.: 31/02). O mês pode passar de 12: vira o ano seguinte. */
function makeDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCDate() === day ? date.toISOString().slice(0, 10) : null;
}

export const dayLabel = (date: string) => `${WEEKDAY_LABELS[weekdayOf(date)]}, ${shortDate(date)}`;
const shortDate = (date: string) => `${date.slice(8)}/${date.slice(5, 7)}`;

/** "hoje", "amanha", "sexta", "sexta feira", "25/12" ou "dia 25" -> "AAAA-MM-DD". Null se não for um dia. */
export function parseDay(typed: string, today: string, bookable: readonly string[]): string | null {
  const text = typed.replace(/^(?:(?:para|pra|na|no) )+/, '');
  if (text === 'hoje') return today;
  if (text === 'amanha') return addDays(today, 1);

  const weekday = WEEKDAY.indexOf(text.replace(/ feira$/, ''));
  if (weekday >= 0) {
    const daysAhead = (weekday - weekdayOf(today) + 7) % 7;
    // "Sexta" dita numa sexta é hoje, a não ser que hoje já não dê mais: aí é a próxima.
    return addDays(today, daysAhead === 0 && !bookable.includes(today) ? 7 : daysAhead);
  }

  const [year, month] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
  const full = /^(?:dia )?(\d{1,2})\/(\d{1,2})$/.exec(text);
  if (full) {
    const [day, typedMonth] = [Number(full[1]), Number(full[2])];
    if (typedMonth < 1 || typedMonth > 12) return null;
    const date = makeDate(year, typedMonth, day);
    // Em dezembro, "05/01" é do ano que vem.
    return date && date < today ? makeDate(year + 1, typedMonth, day) : date;
  }

  const onlyDay = /^dia (\d{1,2})$/.exec(text);
  if (onlyDay) {
    // O próximo mês que tem esse dia: nunca faltam dois meses seguidos.
    for (let ahead = 0; ahead <= 2; ahead++) {
      const date = makeDate(year, month + ahead, Number(onlyDay[1]));
      if (date && date >= today) return date;
    }
  }
  return null;
}

/** Por que um dia não pode ser reservado. `bookable` são os dias que podem, em ordem. */
export function whyNotBookable(date: string, bookable: readonly string[], config: RestaurantConfig): string {
  const [first, last] = [bookable[0], bookable.at(-1)];
  if (first && last && (date < first || date > last) && openingWindowsOn(date, config).length > 0) {
    return `Para ${dayLabel(date)}, não dá para reservar por aqui. As reservas vão de ${shortDate(first)} a ${shortDate(last)}.`;
  }
  const holiday = closedHolidayName(date, config);
  return `Não abrimos ${dayLabel(date)}${holiday ? ` (${holiday})` : ''}.`;
}

/** "13h", "13:00", "13h30" ou "as 13" -> "13:00". Null se não for um horário. */
export function parseTime(typed: string): string | null {
  const match = /^(?:as )?(\d{1,2}) ?(?:[:h] ?([0-5]\d)? ?h?|hs|horas?)?$/.exec(typed);
  if (!match || Number(match[1]) > 23) return null;
  return `${match[1]!.padStart(2, '0')}:${match[2] ?? '00'}`;
}
