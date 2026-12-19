import { Link, useLocation, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useClaim, useClaims } from '../queries/hooks';
import { STATUS, claimTypeLabel, formatMoney, formatServiceDate } from '../claims/claims';
import { NotFoundPage } from './NotFoundPage';
import type { Claim } from '../api/types';

interface ClaimsLocationState {
  notice?: string;
}

const OPEN_STATUSES = new Set(['submitted', 'in_review']);

/** `/claims`: every claim for the signed-in member, newest service first. */
export function ClaimsPage() {
  const { token } = useAuth();
  const location = useLocation();
  const notice = (location.state as ClaimsLocationState | null)?.notice;
  const claims = useClaims(token);

  const all = claims.data ?? [];
  const open = all.filter((claim) => OPEN_STATUSES.has(claim.status));
  const owed = all.reduce((sum, claim) => sum + (claim.memberOwes ?? 0), 0);

  return (
    <div className="stack-lg">
      <section className="page-banner page-banner--claims" aria-labelledby="claims-title">
        <div>
          <p className="eyebrow">Your coverage at work</p>
          <h1 id="claims-title">Claims</h1>
          <p className="lede">
            {claims.data
              ? `${all.length} claim${all.length === 1 ? '' : 's'} on file, ${open.length} still being processed.`
              : 'Track the claims filed for your care, and file one yourself.'}
          </p>
        </div>
        <Link to="/claims/new" className="btn btn--primary">
          File a claim
        </Link>
      </section>

      {notice && (
        <p role="status" className="alert alert--success">
          {notice}
        </p>
      )}
      {claims.isPending && <p role="status">Loading your claims…</p>}
      {claims.isError && (
        <p role="alert" className="alert alert--error">
          {claims.error.message}
        </p>
      )}

      {claims.data && (
        <>
          <dl className="claims-summary" aria-label="Claims summary">
            <div className="card">
              <dt>Claims on file</dt>
              <dd>{all.length}</dd>
            </div>
            <div className="card">
              <dt>In process</dt>
              <dd>{open.length}</dd>
            </div>
            <div className="card">
              <dt>You owe</dt>
              <dd>{formatMoney(owed)}</dd>
            </div>
          </dl>

          {all.length === 0 ? (
            <p className="hint-box">
              No claims yet. Claims from in-network providers usually arrive on their own;{' '}
              <Link to="/claims/new">file a claim</Link> for care you paid for yourself.
            </p>
          ) : (
            <ul className="claim-list" aria-label="Your claims">
              {all.map((claim) => (
                <ClaimCard key={claim.claimId} claim={claim} />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function ClaimCard({ claim }: { claim: Claim }) {
  return (
    <li className="card claim-card">
      <div className="claim-card__header">
        <div>
          <h2 className="claim-card__title">
            <Link to={`/claims/${claim.claimId}`}>{claim.description}</Link>
          </h2>
          <p className="claim-card__meta">
            {claimTypeLabel(claim.claimType)} · {formatServiceDate(claim.serviceDate)} · {claim.claimNumber}
          </p>
        </div>
        <StatusBadge claim={claim} />
      </div>
      <p>
        {claim.provider.name}
        {!claim.provider.inNetwork && <span className="pill pill--muted">Out of network</span>}
      </p>
      <dl className="claim-card__amounts">
        <div>
          <dt>Billed</dt>
          <dd>{formatMoney(claim.billedAmount)}</dd>
        </div>
        <div>
          <dt>Plan allowed</dt>
          <dd>{formatMoney(claim.allowedAmount)}</dd>
        </div>
        <div>
          <dt>You owe</dt>
          <dd>{formatMoney(claim.memberOwes)}</dd>
        </div>
      </dl>
    </li>
  );
}

function StatusBadge({ claim }: { claim: Claim }) {
  const status = STATUS[claim.status];
  return <span className={`status-badge status-badge--${status.tone}`}>{status.label}</span>;
}

/** `/claims/:claimId`: one claim in full. */
export function ClaimDetailPage() {
  const { token } = useAuth();
  const { claimId } = useParams<{ claimId: string }>();
  const id = Number(claimId);
  const valid = Number.isInteger(id) && id > 0;
  const claim = useClaim(token, valid ? id : 0);

  if (!valid) return <NotFoundPage />;
  if (claim.isPending) return <p role="status">Loading claim…</p>;
  if (claim.isError)
    return (
      <p role="alert" className="alert alert--error">
        {claim.error.message}
      </p>
    );

  const c = claim.data;
  const { provider } = c;
  return (
    <div className="stack-lg">
      <div className="card__header-row">
        <div>
          <p className="eyebrow">Claim {c.claimNumber}</p>
          <h1>{c.description}</h1>
        </div>
        <StatusBadge claim={c} />
      </div>

      {c.statusReason && (
        <p role="note" className={`alert ${c.status === 'denied' ? 'alert--error' : 'alert--info'}`}>
          {c.statusReason}
        </p>
      )}

      <section className="card" aria-labelledby="claim-details-heading">
        <h2 id="claim-details-heading">Details</h2>
        <dl className="detail-list">
          <dt>Type</dt>
          <dd>{claimTypeLabel(c.claimType)}</dd>
          <dt>Date of service</dt>
          <dd>{formatServiceDate(c.serviceDate)}</dd>
          <dt>Provider</dt>
          <dd>
            {provider.name}
            {provider.practiceName && <> · {provider.practiceName}</>}
            {provider.city && (
              <>
                {' '}
                · {provider.city}, {provider.state}
              </>
            )}
            {!provider.inNetwork && <span className="pill pill--muted">Out of network</span>}
          </dd>
          <dt>Submitted</dt>
          <dd>{new Date(c.submittedAt).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}</dd>
          <dt>Last updated</dt>
          <dd>{new Date(c.updatedAt).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}</dd>
        </dl>
      </section>

      <section className="card" aria-labelledby="claim-costs-heading">
        <h2 id="claim-costs-heading">Costs</h2>
        <dl className="detail-list">
          <dt>Billed by provider</dt>
          <dd>{formatMoney(c.billedAmount)}</dd>
          <dt>Allowed by your plan</dt>
          <dd>{c.allowedAmount === null ? 'Not processed yet' : formatMoney(c.allowedAmount)}</dd>
          <dt>You owe</dt>
          <dd>{c.memberOwes === null ? 'Not processed yet' : formatMoney(c.memberOwes)}</dd>
        </dl>
      </section>

      <div className="form-actions">
        <Link to="/claims" className="btn btn--secondary">
          Back to claims
        </Link>
      </div>
    </div>
  );
}
