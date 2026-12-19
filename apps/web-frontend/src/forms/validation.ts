export interface RegisterFormValues {
  email: string;
  password: string;
  confirmPassword: string;
  firstName: string;
  lastName: string;
  dob: string;
  zip: string;
}

export type FieldErrors<T> = Partial<Record<keyof T, string>>;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ZIP_PATTERN = /^\d{5}$/;
const DOB_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function validateEmail(value: string): string | undefined {
  if (!value.trim()) return 'Email is required';
  if (!EMAIL_PATTERN.test(value.trim())) return 'Enter a valid email address';
  return undefined;
}

export function validatePassword(value: string): string | undefined {
  if (!value) return 'Password is required';
  if (value.length < 8) return 'Password must be at least 8 characters';
  return undefined;
}

export function validateRequiredName(label: string, value: string): string | undefined {
  if (!value.trim()) return `${label} is required`;
  return undefined;
}

/** Optional; when given, 7 to 15 digits with the usual separators. */
export function validatePhone(value: string): string | undefined {
  const phone = value.trim();
  if (!phone) return undefined;
  const digits = phone.replace(/\D/g, '').length;
  if (!/^\+?[0-9 ().-]{7,20}$/.test(phone) || digits < 7 || digits > 15) return 'Enter a phone number like 763-555-0142';
  return undefined;
}

export function validateDob(value: string, today: Date = new Date()): string | undefined {
  if (!value) return 'Date of birth is required';
  if (!DOB_PATTERN.test(value)) return 'Use the format YYYY-MM-DD';
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return 'Enter a valid date';
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  if (parsed.getTime() >= todayUtc) return 'Date of birth must be in the past';
  return undefined;
}

export function validateZip(value: string): string | undefined {
  if (!value.trim()) return 'ZIP code is required';
  if (!ZIP_PATTERN.test(value.trim())) return 'ZIP code must be 5 digits';
  return undefined;
}

export function validateRegister(values: RegisterFormValues, today?: Date): FieldErrors<RegisterFormValues> {
  const errors: FieldErrors<RegisterFormValues> = {};
  const set = (key: keyof RegisterFormValues, message: string | undefined) => {
    if (message) errors[key] = message;
  };
  set('firstName', validateRequiredName('First name', values.firstName));
  set('lastName', validateRequiredName('Last name', values.lastName));
  set('email', validateEmail(values.email));
  set('password', validatePassword(values.password));
  set(
    'confirmPassword',
    values.confirmPassword !== values.password ? 'Passwords must match' : undefined,
  );
  set('dob', validateDob(values.dob, today));
  set('zip', validateZip(values.zip));
  return errors;
}
