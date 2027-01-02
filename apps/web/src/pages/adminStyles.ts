/** Peças visuais repetidas nas telas do painel. */

export const button =
  'flex h-14 items-center justify-center gap-2 rounded-full px-5 text-lg font-medium whitespace-nowrap transition-[transform,background-color] active:scale-[0.98] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-folha';
export const primary = `${button} bg-folha text-creme hover:bg-folha-escura`;
export const secondary = `${button} border border-madeira/20 bg-white text-madeira hover:border-madeira/40`;
export const panel = 'rounded-2xl border border-madeira/10 bg-white';
export const figure = 'font-serif font-semibold lining-nums tabular-nums';

const weekday = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', timeZone: 'UTC' });

/** "Quarta, 23/12": curto o bastante para caber em uma linha no celular. */
export function dayTitle(date: string): string {
  const name = weekday.format(new Date(`${date}T12:00:00Z`)).replace('-feira', '');
  const [, month, day] = date.split('-');
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}, ${day}/${month}`;
}
