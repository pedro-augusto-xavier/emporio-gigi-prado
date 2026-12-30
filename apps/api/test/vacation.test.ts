import { describe, expect, it } from 'vitest';
import { closedDays, defaultRestaurantConfig as casa, vacation } from '../src/config/restaurant.js';
import { closedHolidayName, openingWindowsOn } from '../src/modules/reservations/availability.js';

describe('férias da casa', () => {
  it('fecha todos os dias do período, do primeiro ao último', () => {
    const days = closedDays('Férias', '2026-12-30', '2027-01-13');
    expect(Object.keys(days)).toHaveLength(15);
    expect(Object.keys(days).at(0)).toBe('2026-12-30');
    expect(Object.keys(days).at(-1)).toBe('2027-01-13');
  });

  it('nas férias não abre, e depois volta ao horário da semana', () => {
    expect(vacation.from <= vacation.until).toBe(true);
    expect(closedHolidayName(vacation.until, casa)).toBe('Férias');
    expect(openingWindowsOn('2027-01-13', casa)).toEqual([]);
    expect(openingWindowsOn('2027-01-14', casa)).toEqual([['11:00', '18:00']]);
  });
});
