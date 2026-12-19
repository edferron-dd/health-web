import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useAppointment, useAppointmentMutations, useProvider } from '../queries/hooks';
import {
  MAX_REASON_LENGTH,
  TIME_SLOTS,
  formatAppointment,
  formatTimeSlot,
  toLocalParts,
  toStartsAt,
  todayLocal,
  validateAppointment,
  type AppointmentFormErrors,
  type AppointmentFormValues,
} from '../appointments/time';
import { NotFoundPage } from './NotFoundPage';
import type { AppointmentProvider, Provider } from '../api/types';

/** `/appointments/new?providerId=42`: book a visit with a provider from Find care. */
export function NewAppointmentPage() {
  const [searchParams] = useSearchParams();
  const providerId = Number(searchParams.get('providerId'));
  const valid = Number.isInteger(providerId) && providerId > 0;
  const provider = useProvider(valid ? providerId : null);

  if (!valid) return <NotFoundPage />;
  if (provider.isPending) return <p role="status">Loading provider…</p>;
  if (provider.isError) return <p role="alert" className="alert alert--error">{provider.error.message}</p>;
  if (provider.data.type === 'pharmacy') {
    return (
      <p role="alert" className="alert alert--warning">
        Pharmacies do not take appointments. <Link to="/find-care/medical">Find a doctor</Link> instead.
      </p>
    );
  }
  return <AppointmentForm mode="create" provider={provider.data} initial={{ date: '', time: '', reason: '' }} />;
}

/** `/appointments/:appointmentId/edit`: reschedule or change the reason. */
export function EditAppointmentPage() {
  const { token } = useAuth();
  const { appointmentId } = useParams<{ appointmentId: string }>();
  const id = Number(appointmentId);
  const valid = Number.isInteger(id) && id > 0;
  const appointment = useAppointment(token, valid ? id : null);

  if (!valid) return <NotFoundPage />;
  if (appointment.isPending) return <p role="status">Loading appointment…</p>;
  if (appointment.isError) return <p role="alert" className="alert alert--error">{appointment.error.message}</p>;
  const { date, time } = toLocalParts(appointment.data.startsAt);
  return (
    <AppointmentForm
      mode="edit"
      appointmentId={id}
      provider={appointment.data.provider}
      initial={{ date, time: TIME_SLOTS.includes(time) ? time : '', reason: appointment.data.reason ?? '' }}
      currentStartsAt={appointment.data.startsAt}
    />
  );
}

type FormProps =
  | { mode: 'create'; provider: Provider; initial: AppointmentFormValues; appointmentId?: undefined; currentStartsAt?: undefined }
  | { mode: 'edit'; provider: AppointmentProvider; initial: AppointmentFormValues; appointmentId: number; currentStartsAt: string };

function AppointmentForm({ mode, provider, initial, appointmentId, currentStartsAt }: FormProps) {
  const { token } = useAuth();
  const navigate = useNavigate();
  const { create, update } = useAppointmentMutations(token);
  const [values, setValues] = useState<AppointmentFormValues>(initial);
  const [errors, setErrors] = useState<AppointmentFormErrors>({});
  const mutation = mode === 'create' ? create : update;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextErrors = validateAppointment(values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const startsAt = toStartsAt(values.date, values.time);
    const reason = values.reason.trim() || null;
    const done = (verb: string) => () =>
      navigate('/appointments', { state: { notice: `${verb} with ${provider.name} on ${formatAppointment(startsAt)}.` } });

    if (mode === 'create') {
      create.mutate({ providerId: provider.providerId, startsAt, reason }, { onSuccess: done('Appointment scheduled') });
    } else {
      update.mutate({ appointmentId, startsAt, reason }, { onSuccess: done('Appointment updated') });
    }
  };

  return (
    <div className="stack-lg appointment-form-page">
      <div>
        <p className="eyebrow">{mode === 'create' ? 'Schedule a visit' : 'Reschedule or edit'}</p>
        <h1>{mode === 'create' ? 'Book an appointment' : 'Edit appointment'}</h1>
      </div>

      <section className="card" aria-labelledby="provider-heading">
        <h2 id="provider-heading">{provider.name}</h2>
        <p>{provider.practiceName} · {provider.specialty}</p>
        <p>{provider.address}, {provider.city}, {provider.state} {provider.zip}</p>
        <p>{provider.phone}</p>
        {currentStartsAt && <p><strong>Currently:</strong> {formatAppointment(currentStartsAt)}</p>}
      </section>

      {mutation.isError && <p role="alert" className="alert alert--error">{mutation.error.message}</p>}

      <form className="form-card" onSubmit={handleSubmit} noValidate aria-label={mode === 'create' ? 'Book appointment' : 'Edit appointment'}>
        <div className={`field${errors.date ? ' field--error' : ''}`}>
          <label htmlFor="appointment-date">Date</label>
          <input
            id="appointment-date"
            type="date"
            min={todayLocal()}
            value={values.date}
            onChange={(event) => setValues((v) => ({ ...v, date: event.target.value }))}
            aria-invalid={Boolean(errors.date)}
            aria-describedby={errors.date ? 'appointment-date-error' : undefined}
          />
          {errors.date && <p id="appointment-date-error" className="field__error">{errors.date}</p>}
        </div>
        <div className={`field${errors.time ? ' field--error' : ''}`}>
          <label htmlFor="appointment-time">Time</label>
          <select
            id="appointment-time"
            value={values.time}
            onChange={(event) => setValues((v) => ({ ...v, time: event.target.value }))}
            aria-invalid={Boolean(errors.time)}
            aria-describedby={errors.time ? 'appointment-time-error' : undefined}
          >
            <option value="">Choose a time</option>
            {TIME_SLOTS.map((slot) => (
              <option key={slot} value={slot}>{formatTimeSlot(slot)}</option>
            ))}
          </select>
          {errors.time && <p id="appointment-time-error" className="field__error">{errors.time}</p>}
        </div>
        <div className={`field${errors.reason ? ' field--error' : ''}`}>
          <label htmlFor="appointment-reason">Reason for visit (optional)</label>
          <textarea
            id="appointment-reason"
            rows={3}
            maxLength={MAX_REASON_LENGTH}
            value={values.reason}
            onChange={(event) => setValues((v) => ({ ...v, reason: event.target.value }))}
            aria-invalid={Boolean(errors.reason)}
          />
          {errors.reason && <p className="field__error">{errors.reason}</p>}
        </div>
        <div className="form-actions">
          <button type="submit" className="btn btn--primary" disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving…' : mode === 'create' ? 'Book appointment' : 'Save changes'}
          </button>
          <Link to="/appointments" className="btn btn--secondary">Back to appointments</Link>
        </div>
      </form>
    </div>
  );
}
