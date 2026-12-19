import { describe, expect, it } from 'vitest';
import { earliestServiceDate, formatServiceDate, parseAmount, todayUtc, validateClaim, type ClaimFormValues } from './claims';

const NOW = new Date('2026-06-15T12:00:00Z');
const VALID: ClaimFormValues = {
  claimType: 'medical',
  serviceDate: '2026-06-01',
  provider: '7',
  providerName: '',
  description: 'Office visit',
  billedAmount: '125.00',
};

describe('validateClaim', () => {
  it('accepts a complete in-network claim', () => {
    expect(validateClaim(VALID, NOW)).toEqual({});
  });

  it('needs a provider name for another provider', () => {
    expect(validateClaim({ ...VALID, provider: 'other' }, NOW)).toEqual({ providerName: "Enter the provider's name." });
    expect(validateClaim({ ...VALID, provider: 'other', providerName: 'Lakeside Clinic' }, NOW)).toEqual({});
  });

  it('reports every missing field', () => {
    const errors = validateClaim(
      { claimType: '', serviceDate: '', provider: '', providerName: '', description: ' ', billedAmount: '' },
      NOW,
    );
    expect(Object.keys(errors).sort()).toEqual(['billedAmount', 'claimType', 'description', 'provider', 'serviceDate']);
  });

  it.each([
    ['2026-06-16', 'The date of service cannot be in the future.'],
    ['2025-06-14', 'Claims must be filed within one year of the service.'],
  ])('rejects service date %s', (serviceDate, message) => {
    expect(validateClaim({ ...VALID, serviceDate }, NOW).serviceDate).toBe(message);
  });

  it.each(['0', '12.345', 'abc', '100000.01'])('rejects amount %s', (billedAmount) => {
    expect(validateClaim({ ...VALID, billedAmount }, NOW).billedAmount).toBeDefined();
  });

  it.each([
    ['$1,250.50', 1250.5],
    ['100000', 100000],
  ])('accepts amount %s', (billedAmount, parsed) => {
    expect(validateClaim({ ...VALID, billedAmount }, NOW).billedAmount).toBeUndefined();
    expect(parseAmount(billedAmount)).toBe(parsed);
  });
});

describe('dates', () => {
  it('uses UTC for today and the filing window', () => {
    expect(todayUtc(NOW)).toBe('2026-06-15');
    expect(earliestServiceDate(NOW)).toBe('2025-06-15');
  });

  it('formats a service date without shifting the day', () => {
    expect(formatServiceDate('2026-01-01')).toBe('Jan 1, 2026');
  });
});
