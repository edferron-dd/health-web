import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useAppointments, useCreateClaim } from '../queries/hooks';
import {
  CLAIM_TYPES,
  MAX_DESCRIPTION_LENGTH,
  MAX_PROVIDER_NAME_LENGTH,
  PROVIDER_TYPE_FOR,
  earliestServiceDate,
  formatMoney,
  parseAmount,
  todayUtc,
  validateClaim,
  type ClaimFormErrors,
  type ClaimFormValues,
} from '../claims/claims';
import type { AppointmentProvider, ClaimRequest, ClaimType } from '../api/types';

const EMPTY: ClaimFormValues = {
  claimType: '',
  serviceDate: '',
  provider: '',
  providerName: '',
  description: '',
  billedAmount: '',
};

/** `/claims/new`: file a claim for care already received. */
export function NewClaimPage() {
  const { token } = useAuth();
  const navigate = useNavigate();
  const create = useCreateClaim(token);
  const appointments = useAppointments(token);
  const [values, setValues] = useState<ClaimFormValues>(EMPTY);
  const [errors, setErrors] = useState<ClaimFormErrors>({});

  // In-network choices: the providers the member has seen or booked, of the type the claim needs.
  const providers = useMemo(() => {
    const seen = new Map<number, AppointmentProvider>();
    for (const appointment of appointments.data ?? []) seen.set(appointment.provider.providerId, appointment.provider);
    const wanted = values.claimType ? PROVIDER_TYPE_FOR[values.claimType] : null;
    return [...seen.values()].filter((p) => wanted !== null && p.type === wanted);
  }, [appointments.data, values.claimType]);

  const set = <K extends keyof ClaimFormValues>(key: K, value: ClaimFormValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextErrors = validateClaim(values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const body: ClaimRequest = {
      claimType: values.claimType as ClaimType,
      serviceDate: values.serviceDate,
      description: values.description.trim(),
      billedAmount: parseAmount(values.billedAmount),
      ...(values.provider === 'other' ? { providerName: values.providerName.trim() } : { providerId: Number(values.provider) }),
    };
    create.mutate(body, {
      onSuccess: (claim) =>
        navigate('/claims', {
          state: { notice: `Claim ${claim.claimNumber} for ${formatMoney(claim.billedAmount)} was submitted.` },
        }),
    });
  };

  return (
    <div className="stack-lg claim-form-page">
      <div>
        <p className="eyebrow">Paid for care yourself?</p>
        <h1>File a claim</h1>
        <p className="lede">Tell us about the service and we will process it against your plan.</p>
      </div>

      {create.isError && (
        <p role="alert" className="alert alert--error">
          {create.error.message}
        </p>
      )}

      <form className="form-card" onSubmit={handleSubmit} noValidate aria-label="File a claim">
        <div className={`field${errors.claimType ? ' field--error' : ''}`}>
          <label htmlFor="claim-type">Type of claim</label>
          <select
            id="claim-type"
            value={values.claimType}
            onChange={(event) => setValues((v) => ({ ...v, claimType: event.target.value as ClaimType | '', provider: '' }))}
            aria-invalid={Boolean(errors.claimType)}
            aria-describedby={errors.claimType ? 'claim-type-error' : undefined}
          >
            <option value="">Choose a type</option>
            {CLAIM_TYPES.map((type) => (
              <option key={type.value} value={type.value}>
                {type.label}
              </option>
            ))}
          </select>
          {errors.claimType && (
            <p id="claim-type-error" className="field__error">
              {errors.claimType}
            </p>
          )}
        </div>

        <div className={`field${errors.serviceDate ? ' field--error' : ''}`}>
          <label htmlFor="claim-date">Date of service</label>
          <input
            id="claim-date"
            type="date"
            min={earliestServiceDate()}
            max={todayUtc()}
            value={values.serviceDate}
            onChange={(event) => set('serviceDate', event.target.value)}
            aria-invalid={Boolean(errors.serviceDate)}
            aria-describedby={errors.serviceDate ? 'claim-date-error' : undefined}
          />
          {errors.serviceDate && (
            <p id="claim-date-error" className="field__error">
              {errors.serviceDate}
            </p>
          )}
        </div>

        <div className={`field${errors.provider ? ' field--error' : ''}`}>
          <label htmlFor="claim-provider">Provider</label>
          <select
            id="claim-provider"
            value={values.provider}
            onChange={(event) => set('provider', event.target.value)}
            disabled={!values.claimType}
            aria-invalid={Boolean(errors.provider)}
            aria-describedby={errors.provider ? 'claim-provider-error' : 'claim-provider-hint'}
          >
            <option value="">{values.claimType ? 'Choose a provider' : 'Choose the type of claim first'}</option>
            {providers.map((provider) => (
              <option key={provider.providerId} value={provider.providerId}>
                {provider.name} · {provider.practiceName}
              </option>
            ))}
            <option value="other">Another provider (enter the name)</option>
          </select>
          <p id="claim-provider-hint" className="hint">
            In-network providers you have appointments with are listed.
          </p>
          {errors.provider && (
            <p id="claim-provider-error" className="field__error">
              {errors.provider}
            </p>
          )}
        </div>

        {values.provider === 'other' && (
          <div className={`field${errors.providerName ? ' field--error' : ''}`}>
            <label htmlFor="claim-provider-name">Provider name</label>
            <input
              id="claim-provider-name"
              value={values.providerName}
              maxLength={MAX_PROVIDER_NAME_LENGTH}
              onChange={(event) => set('providerName', event.target.value)}
              aria-invalid={Boolean(errors.providerName)}
              aria-describedby={errors.providerName ? 'claim-provider-name-error' : undefined}
            />
            {errors.providerName && (
              <p id="claim-provider-name-error" className="field__error">
                {errors.providerName}
              </p>
            )}
          </div>
        )}

        <div className={`field${errors.description ? ' field--error' : ''}`}>
          <label htmlFor="claim-description">What was the service?</label>
          <textarea
            id="claim-description"
            rows={3}
            maxLength={MAX_DESCRIPTION_LENGTH}
            value={values.description}
            onChange={(event) => set('description', event.target.value)}
            aria-invalid={Boolean(errors.description)}
            aria-describedby={errors.description ? 'claim-description-error' : undefined}
          />
          {errors.description && (
            <p id="claim-description-error" className="field__error">
              {errors.description}
            </p>
          )}
        </div>

        <div className={`field${errors.billedAmount ? ' field--error' : ''}`}>
          <label htmlFor="claim-amount">Amount billed (USD)</label>
          <input
            id="claim-amount"
            inputMode="decimal"
            placeholder="125.00"
            value={values.billedAmount}
            onChange={(event) => set('billedAmount', event.target.value)}
            aria-invalid={Boolean(errors.billedAmount)}
            aria-describedby={errors.billedAmount ? 'claim-amount-error' : undefined}
          />
          {errors.billedAmount && (
            <p id="claim-amount-error" className="field__error">
              {errors.billedAmount}
            </p>
          )}
        </div>

        <div className="form-actions">
          <button type="submit" className="btn btn--primary" disabled={create.isPending}>
            {create.isPending ? 'Submitting…' : 'Submit claim'}
          </button>
          <Link to="/claims" className="btn btn--secondary">
            Back to claims
          </Link>
        </div>
      </form>
    </div>
  );
}
