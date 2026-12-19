import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useAppointmentMutations, useAppointments } from '../queries/hooks';
import { formatAppointment, isUpcoming } from '../appointments/time';
import type { Appointment } from '../api/types';

interface AppointmentsLocationState {
  notice?: string;
}

export function AppointmentsPage() {
  const { token } = useAuth();
  const location = useLocation();
  const notice = (location.state as AppointmentsLocationState | null)?.notice;
  const appointments = useAppointments(token);
  const { remove } = useAppointmentMutations(token);
  const [confirmingId, setConfirmingId] = useState<number | null>(null);
  const [cancelled, setCancelled] = useState<string | null>(null);

  const all = appointments.data ?? [];
  const upcoming = all.filter((item) => isUpcoming(item.startsAt));
  const past = all.filter((item) => !isUpcoming(item.startsAt)).reverse();

  const cancel = (appointment: Appointment) => {
    remove.mutate(appointment.appointmentId, {
      onSuccess: () => {
        setConfirmingId(null);
        setCancelled(`Your appointment with ${appointment.provider.name} on ${formatAppointment(appointment.startsAt)} was cancelled.`);
      },
    });
  };

  return (
    <div className="stack-lg">
      <section className="page-banner page-banner--appointments" aria-labelledby="appointments-title">
        <div>
          <p className="eyebrow">Your care calendar</p>
          <h1 id="appointments-title">Appointments</h1>
          <p className="lede">
            {appointments.data
              ? `You have ${upcoming.length} upcoming appointment${upcoming.length === 1 ? '' : 's'}.`
              : 'Schedule and manage visits with in-network providers.'}
          </p>
        </div>
        <Link to="/find-care/medical" className="btn btn--primary">Schedule an appointment</Link>
      </section>

      {notice && !cancelled && <p role="status" className="alert alert--success">{notice}</p>}
      {cancelled && <p role="status" className="alert alert--success">{cancelled}</p>}
      {remove.isError && <p role="alert" className="alert alert--error">{remove.error.message}</p>}
      {appointments.isPending && <p role="status">Loading your appointments…</p>}
      {appointments.isError && <p role="alert" className="alert alert--error">{appointments.error.message}</p>}

      {appointments.data && (
        <>
          <section aria-labelledby="upcoming-heading" className="stack">
            <h2 id="upcoming-heading" className="section-title">Upcoming</h2>
            {upcoming.length === 0 ? (
              <p className="hint-box">
                No upcoming appointments. <Link to="/find-care/medical">Find a provider</Link> and choose Book appointment.
              </p>
            ) : (
              <ul className="appointment-list">
                {upcoming.map((appointment) => (
                  <AppointmentCard key={appointment.appointmentId} appointment={appointment}>
                    {confirmingId === appointment.appointmentId ? (
                      <div className="appointment-card__confirm" role="group" aria-label="Confirm cancellation">
                        <span>Cancel this appointment?</span>
                        <button
                          type="button"
                          className="btn btn--danger btn--small"
                          disabled={remove.isPending}
                          onClick={() => cancel(appointment)}
                        >
                          {remove.isPending ? 'Cancelling…' : 'Yes, cancel it'}
                        </button>
                        <button type="button" className="btn btn--secondary btn--small" onClick={() => setConfirmingId(null)}>
                          Keep it
                        </button>
                      </div>
                    ) : (
                      <div className="appointment-card__actions">
                        <Link to={`/appointments/${appointment.appointmentId}/edit`} className="btn btn--secondary btn--small">
                          Reschedule or edit
                        </Link>
                        <button
                          type="button"
                          className="btn btn--quiet btn--small"
                          onClick={() => {
                            setCancelled(null);
                            setConfirmingId(appointment.appointmentId);
                          }}
                        >
                          Cancel appointment
                        </button>
                      </div>
                    )}
                  </AppointmentCard>
                ))}
              </ul>
            )}
          </section>

          {past.length > 0 && (
            <section aria-labelledby="past-heading" className="stack">
              <h2 id="past-heading" className="section-title">Past</h2>
              <ul className="appointment-list appointment-list--past">
                {past.map((appointment) => (
                  <AppointmentCard key={appointment.appointmentId} appointment={appointment}>
                    <div className="appointment-card__actions">
                      <button
                        type="button"
                        className="btn btn--quiet btn--small"
                        disabled={remove.isPending}
                        onClick={() => cancel(appointment)}
                        aria-label={`Delete past appointment with ${appointment.provider.name}`}
                      >
                        Delete
                      </button>
                    </div>
                  </AppointmentCard>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function AppointmentCard({ appointment, children }: { appointment: Appointment; children: React.ReactNode }) {
  const { provider } = appointment;
  return (
    <li className="card appointment-card">
      <div className="appointment-card__when">
        <span className="appointment-card__date">{formatAppointment(appointment.startsAt)}</span>
        <span className="pill">{appointment.durationMinutes} min</span>
      </div>
      <h3>{provider.name}</h3>
      <p className="appointment-card__practice">{provider.practiceName} · {provider.specialty}</p>
      <p>{provider.address}, {provider.city}, {provider.state} {provider.zip}</p>
      <p><a href={`tel:${provider.phone.replace(/[^\d+]/g, '')}`}>{provider.phone}</a></p>
      {appointment.reason && <p className="appointment-card__reason"><strong>Reason:</strong> {appointment.reason}</p>}
      {children}
    </li>
  );
}
