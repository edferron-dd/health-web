import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useIdCard } from '../queries/hooks';

export function IdCardPage() {
  const { token } = useAuth();
  const { data: card, isPending, isError, error } = useIdCard(token);
  const [flipped, setFlipped] = useState(false);

  if (isPending) return <p role="status">Loading your ID card…</p>;
  if (isError) return <p role="alert" className="alert alert--error">{error.message}</p>;

  return (
    <div className="stack-lg id-card-page">
      <div className="page-actions no-print">
        <h1>ID card</h1>
        <div className="page-actions__buttons">
          <button type="button" className="btn btn--secondary" aria-pressed={flipped} onClick={() => setFlipped((v) => !v)}>
            Flip card
          </button>
          <button type="button" className="btn btn--primary" onClick={() => window.print()}>
            Print
          </button>
        </div>
      </div>

      <div className={`id-card-flip${flipped ? ' id-card-flip--flipped' : ''}`}>
        <div className="id-card-flip__inner">
          <section className="id-card id-card--front" aria-label="Front of ID card" aria-hidden={flipped}>
            <p className="id-card__brand">HealthWeb</p>
            <p className="id-card__name">{card.memberName}</p>
            <dl className="id-card__fields">
              <div><dt>Member</dt><dd>{card.memberNumber}</dd></div>
              <div><dt>Group</dt><dd>{card.groupNumber}</dd></div>
              <div><dt>Plan</dt><dd>{card.planName} ({card.planType})</dd></div>
              <div><dt>Effective</dt><dd>{card.effectiveDate}</dd></div>
            </dl>
          </section>
          <section className="id-card id-card--back" aria-label="Back of ID card" aria-hidden={!flipped}>
            <dl className="id-card__fields">
              <div><dt>Rx BIN</dt><dd>{card.rxBin}</dd></div>
              <div><dt>Rx PCN</dt><dd>{card.rxPcn}</dd></div>
              <div><dt>Rx Group</dt><dd>{card.rxGroup}</dd></div>
              <div><dt>Payer ID</dt><dd>{card.payerId}</dd></div>
              <div><dt>Primary care</dt><dd>${card.copays.primaryCare}</dd></div>
              <div><dt>Specialist</dt><dd>${card.copays.specialist}</dd></div>
              <div><dt>Urgent care</dt><dd>${card.copays.urgentCare}</dd></div>
              <div><dt>Emergency room</dt><dd>${card.copays.emergencyRoom}</dd></div>
              <div><dt>Member services</dt><dd>{card.memberServicesPhone}</dd></div>
              <div><dt>Provider services</dt><dd>{card.providerServicesPhone}</dd></div>
            </dl>
          </section>
        </div>
      </div>
      <p className="hint-box no-print">Demo card. Not valid for care.</p>
    </div>
  );
}
