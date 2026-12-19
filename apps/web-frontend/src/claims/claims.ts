import type { ClaimStatus, ClaimType, ProviderType } from '../api/types';

export const CLAIM_TYPES: { value: ClaimType; label: string }[] = [
  { value: 'medical', label: 'Medical' },
  { value: 'dental', label: 'Dental' },
  { value: 'vision', label: 'Vision' },
  { value: 'pharmacy', label: 'Pharmacy' },
];

/** Provider directory type an in-network claim of each type must name (mirrors the Member API). */
export const PROVIDER_TYPE_FOR: Record<ClaimType, ProviderType> = {
  medical: 'medical',
  dental: 'dentist',
  vision: 'vision',
  pharmacy: 'pharmacy',
};

export const STATUS: Record<ClaimStatus, { label: string; tone: 'neutral' | 'info' | 'success' | 'danger' }> = {
  submitted: { label: 'Submitted', tone: 'neutral' },
  in_review: { label: 'In review', tone: 'info' },
  approved: { label: 'Approved', tone: 'success' },
  paid: { label: 'Paid', tone: 'success' },
  denied: { label: 'Denied', tone: 'danger' },
};

export const MAX_DESCRIPTION_LENGTH = 500;
export const MAX_PROVIDER_NAME_LENGTH = 200;
export const MAX_BILLED_AMOUNT = 100_000;
const FILING_WINDOW_DAYS = 365;

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export function formatMoney(amount: number | null): string {
  return amount === null ? '—' : money.format(amount);
}

/** yyyy-MM-dd as a calendar date, without shifting it through a time zone. */
export function formatServiceDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function claimTypeLabel(type: ClaimType): string {
  return CLAIM_TYPES.find((t) => t.value === type)?.label ?? type;
}

/** Today as yyyy-MM-dd in UTC, the day the API checks service dates against. */
export function todayUtc(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function earliestServiceDate(now = new Date()): string {
  const earliest = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - FILING_WINDOW_DAYS));
  return earliest.toISOString().slice(0, 10);
}

export interface ClaimFormValues {
  claimType: ClaimType | '';
  serviceDate: string;
  /** A provider id from the member's appointments, or 'other' for an out-of-network provider. */
  provider: string;
  providerName: string;
  description: string;
  billedAmount: string;
}

export type ClaimFormErrors = Partial<Record<keyof ClaimFormValues, string>>;

/** Same rules as the Member API, so most mistakes are caught before the request. */
export function validateClaim(values: ClaimFormValues, now = new Date()): ClaimFormErrors {
  const errors: ClaimFormErrors = {};
  if (!values.claimType) errors.claimType = 'Choose the type of claim.';

  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.serviceDate)) errors.serviceDate = 'Enter the date of service.';
  else if (values.serviceDate > todayUtc(now)) errors.serviceDate = 'The date of service cannot be in the future.';
  else if (values.serviceDate < earliestServiceDate(now))
    errors.serviceDate = 'Claims must be filed within one year of the service.';

  if (!values.provider) errors.provider = 'Choose the provider.';
  else if (values.provider === 'other') {
    const name = values.providerName.trim();
    if (!name) errors.providerName = "Enter the provider's name.";
    else if (name.length > MAX_PROVIDER_NAME_LENGTH) errors.providerName = `Use ${MAX_PROVIDER_NAME_LENGTH} characters or fewer.`;
  }

  const description = values.description.trim();
  if (!description) errors.description = 'Describe the service.';
  else if (description.length > MAX_DESCRIPTION_LENGTH) errors.description = `Use ${MAX_DESCRIPTION_LENGTH} characters or fewer.`;

  const amount = values.billedAmount.trim().replace(/^\$/, '').replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(amount)) errors.billedAmount = 'Enter the amount billed, such as 125.00.';
  else if (Number(amount) <= 0) errors.billedAmount = 'The amount must be more than zero.';
  else if (Number(amount) > MAX_BILLED_AMOUNT) errors.billedAmount = 'The amount must be $100,000.00 or less.';

  return errors;
}

/** The billed amount as a number, once validateClaim has accepted it. */
export function parseAmount(value: string): number {
  return Number(value.trim().replace(/^\$/, '').replace(/,/g, ''));
}
