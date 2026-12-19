import { useState, type FormEvent } from 'react';
import { Link, NavLink, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { FormField } from '../components/FormField';
import { useMember, useNearestZips, useProviderSearch, useSpecialties } from '../queries/hooks';
import { ApiError } from '../api/http';
import { validateZip } from '../forms/validation';
import { NotFoundPage } from './NotFoundPage';
import type { Provider, ProviderSearchParams, ProviderType, ZipSuggestion } from '../api/types';

const TABS: { type: ProviderType; label: string }[] = [
  { type: 'medical', label: 'Doctors' },
  { type: 'dentist', label: 'Dentists' },
  { type: 'vision', label: 'Vision' },
  { type: 'pharmacy', label: 'Pharmacies' },
];

const RADIUS_OPTIONS = [5, 10, 25, 50, 100];
const PAGE_SIZE = 10;

function isProviderType(value: string | undefined): value is ProviderType {
  return TABS.some((tab) => tab.type === value);
}

export function FindCarePage() {
  const { type } = useParams<{ type: string }>();
  if (!isProviderType(type)) return <NotFoundPage />;
  return <FindCare type={type} />;
}

function FindCare({ type }: { type: ProviderType }) {
  const { token, session } = useAuth();
  const member = useMember(token);
  const [searchParams, setSearchParams] = useSearchParams();

  const memberZip = session ? member.data?.zip ?? '' : '';
  const zipParam = searchParams.get('zip') ?? '';
  const zip = zipParam || memberZip;
  const radius = Number(searchParams.get('radius') ?? '25') || 25;
  const name = searchParams.get('name') ?? '';
  const specialty = searchParams.get('specialty') ?? '';
  const acceptingNew = searchParams.get('acceptingNew') === 'true';
  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1);

  const zipError = zip ? validateZip(zip) : undefined;
  const queryParams: ProviderSearchParams | null =
    zip && !zipError
      ? {
          type,
          zip,
          radius,
          pageSize: PAGE_SIZE,
          page,
          ...(name ? { name } : {}),
          ...(specialty ? { specialty } : {}),
          ...(acceptingNew ? { acceptingNew: true } : {}),
        }
      : null;
  const search = useProviderSearch(queryParams);
  // The provider search answers 404 for a ZIP outside the service area; suggest the closest ones instead.
  const unknownZip = search.error instanceof ApiError && search.error.status === 404 ? zip : null;
  const nearest = useNearestZips(unknownZip);

  const submitSearch = (next: { zip: string; radius: number; name: string; specialty: string; acceptingNew: boolean }) => {
    const params = new URLSearchParams({ zip: next.zip.trim(), radius: String(next.radius) });
    if (next.name.trim()) params.set('name', next.name.trim());
    if (next.specialty) params.set('specialty', next.specialty);
    if (next.acceptingNew) params.set('acceptingNew', 'true');
    params.set('page', '1');
    setSearchParams(params);
  };

  const totalPages = search.data ? Math.max(1, Math.ceil(search.data.total / PAGE_SIZE)) : 1;
  const formKey = `${type}|${zipParam}|${memberZip}|${radius}|${name}|${specialty}|${acceptingNew}`;

  return (
    <div className="stack-lg">
      <section className={`page-banner page-banner--${type}`} aria-labelledby="find-care-title">
        <div>
          <p className="eyebrow">In-network providers</p>
          <h1 id="find-care-title">Find care</h1>
          <p className="lede">Search {labelFor(type).toLowerCase()} near you by distance, name, and specialty.</p>
        </div>
        <img className="page-banner__art" src={`/assets/illustrations/care-${type}.svg`} alt="" width="160" height="120" />
      </section>
      <nav aria-label="Provider type" className="tabs">
        {TABS.map((tab) => (
          <NavLink
            key={tab.type}
            to={`/find-care/${tab.type}${zipParam ? `?zip=${encodeURIComponent(zipParam)}` : ''}`}
            className="tabs__link"
          >
            {tab.label}
          </NavLink>
        ))}
      </nav>

      <SearchForm
        key={formKey}
        type={type}
        initial={{ zip, radius, name, specialty, acceptingNew }}
        onSubmit={submitSearch}
      />

      <section aria-labelledby="results-heading" className="stack">
        <h2 id="results-heading" className="sr-only">Results</h2>
        {!zip && <p className="hint-box">Enter a ZIP code to search for {labelFor(type).toLowerCase()}.</p>}
        {zipError && <p role="alert" className="alert alert--error">{zipError}</p>}
        {search.isPending && queryParams && <p role="status">Searching…</p>}
        {search.isError && !unknownZip && <p role="alert" className="alert alert--error">{search.error.message}</p>}
        {unknownZip && (
          <UnknownZipNotice
            zip={unknownZip}
            suggestions={nearest.data}
            loading={nearest.isPending}
            hrefFor={(suggested) => `/find-care/${type}?${withZip(searchParams, suggested, radius).toString()}`}
          />
        )}
        {search.data && (
          <>
            <p role="status" aria-live="polite" className="results-count">
              {search.data.total} result{search.data.total === 1 ? '' : 's'} within {radius} miles of {zip}
            </p>
            <ul className="provider-list">
              {search.data.items.map((provider) => (
                <ProviderCard key={provider.providerId} provider={provider} />
              ))}
            </ul>
            {search.data.total > PAGE_SIZE && (
              <nav aria-label="Pagination" className="pagination">
                <button type="button" className="btn btn--secondary btn--small" disabled={page <= 1} onClick={() => setSearchParams(withPage(searchParams, page - 1))}>
                  Previous
                </button>
                <span>Page {page} of {totalPages}</span>
                <button type="button" className="btn btn--secondary btn--small" disabled={page >= totalPages} onClick={() => setSearchParams(withPage(searchParams, page + 1))}>
                  Next
                </button>
              </nav>
            )}
          </>
        )}
      </section>
    </div>
  );
}

interface SearchValues {
  zip: string;
  radius: number;
  name: string;
  specialty: string;
  acceptingNew: boolean;
}

function SearchForm({
  type,
  initial,
  onSubmit,
}: {
  type: ProviderType;
  initial: SearchValues;
  onSubmit: (values: SearchValues) => void;
}) {
  const [values, setValues] = useState<SearchValues>(initial);
  const [zipError, setZipError] = useState<string | undefined>();
  const specialties = useSpecialties(type);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const message = validateZip(values.zip);
    setZipError(message);
    if (message) return;
    onSubmit(values);
  };

  return (
    <form className="search-form" onSubmit={handleSubmit} noValidate aria-label={`Search ${labelFor(type).toLowerCase()}`}>
      <FormField label="ZIP code" name="search-zip" value={values.zip} onChange={(zip) => setValues((v) => ({ ...v, zip }))} error={zipError} inputMode="numeric" maxLength={5} />
      <div className="field">
        <label htmlFor="search-radius">Radius</label>
        <select id="search-radius" value={values.radius} onChange={(event) => setValues((v) => ({ ...v, radius: Number(event.target.value) }))}>
          {RADIUS_OPTIONS.map((miles) => (
            <option key={miles} value={miles}>{miles} miles</option>
          ))}
        </select>
      </div>
      <FormField label="Name" name="search-name" value={values.name} onChange={(name) => setValues((v) => ({ ...v, name }))} />
      <div className="field">
        <label htmlFor="search-specialty">Specialty</label>
        <select id="search-specialty" value={values.specialty} onChange={(event) => setValues((v) => ({ ...v, specialty: event.target.value }))}>
          <option value="">Any</option>
          {(specialties.data ?? []).map((option) => (
            <option key={option} value={option}>{option}</option>
          ))}
        </select>
      </div>
      <div className="field field--checkbox">
        <input id="search-accepting" type="checkbox" checked={values.acceptingNew} onChange={(event) => setValues((v) => ({ ...v, acceptingNew: event.target.checked }))} />
        <label htmlFor="search-accepting">Accepting new patients only</label>
      </div>
      <button type="submit" className="btn btn--primary">Search</button>
    </form>
  );
}

function ProviderCard({ provider }: { provider: Provider }) {
  return (
    <li className="provider-card">
      <div className="provider-card__header">
        <h3>{provider.name}</h3>
        {provider.distanceMiles !== null && <span className="provider-card__distance">{provider.distanceMiles.toFixed(1)} mi</span>}
      </div>
      <p className="provider-card__practice">{provider.practiceName} · {provider.specialty}</p>
      <p>{provider.address}, {provider.city}, {provider.state} {provider.zip}</p>
      <p>{provider.hours}</p>
      <div className="badges">
        <span className={`badge ${provider.acceptingNewPatients ? 'badge--success' : 'badge--muted'}`}>
          {provider.acceptingNewPatients ? 'Accepting new patients' : 'Not accepting new patients'}
        </span>
        {provider.open24Hours && <span className="badge badge--info">Open 24 hours</span>}
      </div>
      <p><a href={`tel:${provider.phone.replace(/[^\d+]/g, '')}`}>{provider.phone}</a></p>
      {provider.type !== 'pharmacy' && (
        <p className="provider-card__actions">
          <Link to={`/appointments/new?providerId=${provider.providerId}`} className="btn btn--primary btn--small">
            Book appointment
          </Link>
        </p>
      )}
    </li>
  );
}

function UnknownZipNotice({
  zip,
  suggestions,
  loading,
  hrefFor,
}: {
  zip: string;
  suggestions: ZipSuggestion[] | undefined;
  loading: boolean;
  hrefFor: (zip: string) => string;
}) {
  return (
    <div role="alert" className="alert alert--warning zip-suggestions">
      <p>ZIP code {zip} is not in our service area.</p>
      {loading && <p>Looking for the nearest ZIP codes…</p>}
      {suggestions && suggestions.length > 0 && (
        <>
          <p>The nearest ZIP codes are:</p>
          <ul aria-label="Nearest ZIP codes">
            {suggestions.map((suggestion) => (
              <li key={suggestion.zip}>
                <Link to={hrefFor(suggestion.zip)}>
                  {suggestion.zip}
                </Link>{' '}
                ({suggestion.city}, {suggestion.state})
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function withZip(current: URLSearchParams, zip: string, radius: number): URLSearchParams {
  const next = new URLSearchParams(current);
  next.set('zip', zip);
  next.set('radius', String(radius));
  next.set('page', '1');
  return next;
}

function withPage(current: URLSearchParams, page: number): URLSearchParams {
  const next = new URLSearchParams(current);
  next.set('page', String(page));
  return next;
}

function labelFor(type: ProviderType): string {
  return TABS.find((tab) => tab.type === type)?.label ?? type;
}
