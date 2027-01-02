/** Faixa de funcionamento no formato "HH:MM" (horário local do restaurante). */
export type OpeningWindow = readonly [start: string, end: string];

export interface Holiday {
  /** Nome que aparece para o cliente, ex: "Natal". */
  name: string;
  /** Horário especial do dia. Lista vazia = fechado. */
  hours: readonly OpeningWindow[];
}

export interface RestaurantConfig {
  /** Brasil não tem horário de verão desde 2019, então um offset fixo basta. */
  utcOffset: string;
  slotMinutes: number;
  reservationDurationMinutes: number;
  /** Antecedência mínima para reservar. */
  minAdvanceMinutes: number;
  maxAdvanceDays: number;
  /** Quantas pessoas cabem no restaurante ao mesmo tempo (as mesas se juntam conforme o grupo). */
  seatCapacity: number;
  /** Grupos maiores que isso combinam pelo WhatsApp. */
  maxPartySize: number;
  /** Índice = dia da semana (0 = domingo). Lista vazia = fechado. */
  openingHours: readonly (readonly OpeningWindow[])[];
  /**
   * Feriados: valem no lugar do horário normal da semana.
   * Chave "MM-DD" repete todo ano; "AAAA-MM-DD" vale só naquele dia (e ganha da outra).
   */
  holidays: Readonly<Record<string, Holiday>>;
  /** Férias publicadas junto com o código. O painel mostra, mas só muda aqui. Os outros fechamentos ele grava no banco. */
  vacation?: { readonly from: string; readonly until: string };
}

/**
 * Férias da casa, do primeiro ao último dia fechado. O site avisa sozinho e tira o aviso no dia seguinte ao último.
 * Próximos fechamentos: pelo painel (/admin, "Fechar o restaurante"), sem mexer aqui nem publicar.
 */
export const vacation = { from: '2026-12-31', until: '2027-01-13' };

/** Um dia fechado pra cada data do período, com o ano na chave (ganha do feriado que repete todo ano). */
export function closedDays(name: string, from: string, until: string): Record<string, Holiday> {
  const days: Record<string, Holiday> = {};
  for (let t = Date.parse(from); t <= Date.parse(until); t += 86_400_000) {
    days[new Date(t).toISOString().slice(0, 10)] = { name, hours: [] };
  }
  return days;
}

export const defaultRestaurantConfig: RestaurantConfig = {
  utcOffset: '-03:00',
  slotMinutes: 30,
  reservationDurationMinutes: 90,
  minAdvanceMinutes: 60,
  maxAdvanceDays: 30,
  seatCapacity: 30,
  maxPartySize: 8,
  // Empório Gigi Prado: aberto de quarta a domingo.
  // Sexta e sábado confirmados pela Gigi em 28/12/2026 e domingo confirmado em 29/12/2026.
  // Quarta e quinta vieram do Tripadvisor (out/2026).
  openingHours: [
    [['11:00', '18:00']], // domingo
    [], // segunda: fechado
    [], // terça: fechado
    [['11:00', '18:00']], // quarta
    [['11:00', '18:00']], // quinta
    [['11:00', '19:00']], // sexta
    [['11:00', '19:00']], // sábado
  ],
  vacation,
  // Feriados nacionais em que a casa fecha. No Natal abre no horário normal. 31/12 e 1º/1: a Gigi confirmou em
  // 28/12/2026 que não abre. TODO: confirmar os demais com ela.
  // Abre no feriado? Apague a linha (horário normal) ou preencha hours, ex: [['11:00', '16:00']].
  holidays: {
    ...closedDays('Férias', vacation.from, vacation.until),
    '01-01': { name: 'Ano Novo', hours: [] },
    '04-21': { name: 'Tiradentes', hours: [] },
    '05-01': { name: 'Dia do Trabalho', hours: [] },
    '09-07': { name: 'Independência', hours: [] },
    '10-12': { name: 'Nossa Senhora Aparecida', hours: [] },
    '11-02': { name: 'Finados', hours: [] },
    '11-15': { name: 'Proclamação da República', hours: [] },
    '11-20': { name: 'Consciência Negra', hours: [] },
    '12-31': { name: 'Véspera de Ano Novo', hours: [] },
    // Muda de data todo ano: acrescentar os próximos.
    '2027-03-26': { name: 'Sexta-feira Santa', hours: [] },
    '2028-04-14': { name: 'Sexta-feira Santa', hours: [] },
  },
};

/** Endereço do site e contato da casa. O bot do WhatsApp e o site (apps/web/site/gerar.mjs) leem daqui. */
export const contact = {
  siteUrl: 'https://emporiogigiprado.com.br',
  /** Número em que uma pessoa responde. Não pode ser o mesmo número do bot. */
  whatsapp: '5522992339210',
};
