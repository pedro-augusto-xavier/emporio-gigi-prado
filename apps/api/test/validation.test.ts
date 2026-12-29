import { describe, expect, it } from 'vitest';
import { phoneSchema } from '../src/lib/validation.js';

const read = (value: string) => phoneSchema.safeParse(value).data;

describe('telefone', () => {
  it('tira o zero de antes do DDD, no fixo e no celular', () => {
    expect(read('022 2522-3344')).toBe('2225223344');
    expect(read('(022) 98888-7777')).toBe('22988887777');
    expect(read('+55 (022) 2522-3344')).toBe('2225223344');
    expect(read('+55 022 98888-7777')).toBe('22988887777');
  });

  it('não mexe em número que já vem certo', () => {
    expect(read('(22) 2522-3344')).toBe('2225223344');
    expect(read('(22) 98888-7777')).toBe('22988887777');
    expect(read('+55 22 98888-7777')).toBe('22988887777');
    // Zero no meio do número fica: só sai o de antes do DDD.
    expect(read('(22) 90000-0000')).toBe('22900000000');
  });

  it('55 também é DDD (Santa Maria, RS)', () => {
    expect(read('(55) 3222-1234')).toBe('5532221234');
    expect(read('(055) 99999-1234')).toBe('55999991234');
    expect(read('+55 (55) 99999-1234')).toBe('55999991234');
  });

  it('recusa número sem DDD, curto ou só com zeros', () => {
    for (const value of ['98888-7777', '022 522-3344', '00000000000', '']) expect(read(value)).toBeUndefined();
  });
});
