// Appointment times are stored in UTC. The browser shows and picks them in the member's local time.

/** Bookable start times in local time, every 30 minutes from 8:00 to 16:30. */
export const TIME_SLOTS: string[] = Array.from({ length: 18 }, (_, i) => {
  const minutes = 8 * 60 + i * 30;
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
});

export const MAX_REASON_LENGTH = 500;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Local `YYYY-MM-DD` and `HH:MM` to a UTC ISO timestamp for the API. */
export function toStartsAt(date: string, time: string): string {
  return localDate(date, time).toISOString();
}

export function localDate(date: string, time: string): Date {
  const [year, month, day] = date.split('-').map(Number);
  const [hours, minutes] = time.split(':').map(Number);
  return new Date(year, month - 1, day, hours, minutes, 0, 0);
}

/** A UTC ISO timestamp back to local `YYYY-MM-DD` and `HH:MM`, for an edit form. */
export function toLocalParts(startsAt: string): { date: string; time: string } {
  const value = new Date(startsAt);
  return {
    date: `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`,
    time: `${pad(value.getHours())}:${pad(value.getMinutes())}`,
  };
}

export function todayLocal(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function formatTimeSlot(time: string): string {
  return localDate('2000-01-01', time).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

export function formatAppointment(startsAt: string): string {
  const value = new Date(startsAt);
  const date = value.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const time = value.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  return `${date} at ${time}`;
}

export function isUpcoming(startsAt: string, now: Date = new Date()): boolean {
  return new Date(startsAt).getTime() > now.getTime();
}

export interface AppointmentFormValues {
  date: string;
  time: string;
  reason: string;
}

export type AppointmentFormErrors = Partial<Record<keyof AppointmentFormValues, string>>;

export function validateAppointment(values: AppointmentFormValues, now: Date = new Date()): AppointmentFormErrors {
  const errors: AppointmentFormErrors = {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.date)) errors.date = 'Choose a date';
  if (!TIME_SLOTS.includes(values.time)) errors.time = 'Choose a time';
  if (!errors.date && !errors.time) {
    const when = localDate(values.date, values.time);
    if (when.getTime() <= now.getTime()) errors.date = 'Choose a date and time in the future';
    const limit = new Date(now);
    limit.setFullYear(limit.getFullYear() + 1);
    if (when.getTime() > limit.getTime()) errors.date = 'Appointments can be booked up to one year ahead';
  }
  if (values.reason.trim().length > MAX_REASON_LENGTH) errors.reason = `Keep the reason under ${MAX_REASON_LENGTH} characters`;
  return errors;
}
