import { describe, expect, it } from 'vitest';
import { TIME_SLOTS, isUpcoming, toLocalParts, toStartsAt, validateAppointment } from './time';

describe('appointment time helpers', () => {
  it('offers half-hour slots from 8:00 to 16:30', () => {
    expect(TIME_SLOTS[0]).toBe('08:00');
    expect(TIME_SLOTS.at(-1)).toBe('16:30');
    expect(TIME_SLOTS).toHaveLength(18);
  });

  it('round-trips a local date and time through the UTC timestamp sent to the API', () => {
    const startsAt = toStartsAt('2027-03-02', '09:30');
    expect(startsAt).toMatch(/Z$/);
    expect(toLocalParts(startsAt)).toEqual({ date: '2027-03-02', time: '09:30' });
  });

  it('requires a future date within a year, a listed slot, and a short reason', () => {
    const now = new Date(2027, 0, 10, 12, 0);
    expect(validateAppointment({ date: '2027-01-11', time: '09:00', reason: '' }, now)).toEqual({});
    expect(validateAppointment({ date: '', time: '', reason: '' }, now)).toEqual({ date: 'Choose a date', time: 'Choose a time' });
    expect(validateAppointment({ date: '2027-01-10', time: '09:00', reason: '' }, now).date).toMatch(/future/);
    expect(validateAppointment({ date: '2028-02-01', time: '09:00', reason: '' }, now).date).toMatch(/one year/);
    expect(validateAppointment({ date: '2027-01-11', time: '09:15', reason: '' }, now).time).toBe('Choose a time');
    expect(validateAppointment({ date: '2027-01-11', time: '09:00', reason: 'x'.repeat(501) }, now).reason).toBeDefined();
  });

  it('treats only later start times as upcoming', () => {
    const now = new Date('2027-01-10T12:00:00Z');
    expect(isUpcoming('2027-01-10T12:30:00Z', now)).toBe(true);
    expect(isUpcoming('2027-01-10T11:30:00Z', now)).toBe(false);
  });
});
