import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useAppointments, useClaims, useEnrollments, useIdCard } from '../queries/hooks';
import { useClaimsEnabled } from '../components/FeatureGate';
import { formatAppointment, isUpcoming } from '../appointments/time';
import { validateZip } from '../forms/validation';
import { FormField } from '../components/FormField';
import type { ProviderType } from '../api/types';

const CARE_TILES: { type: ProviderType; label: string; blurb: string }[] = [
  { type: 'medical', label: 'Doctor', blurb: 'Primary care and specialists' },
  { type: 'dentist', label: 'Dentist', blurb: 'Cleanings, orthodontics, and more' },
  { type: 'vision', label: 'Vision', blurb: 'Eye exams, glasses, contacts' },
  { type: 'pharmacy', label: 'Pharmacy', blurb: 'Retail and mail-order pharmacies' },
];

// Each card leads to a signed-in page. Signed-out visitors go to sign in first; LoginPage sends them on to `to`.
const HIGHLIGHTS = [
  { icon: '📍', title: 'Care near you', text: 'Search thousands of in-network providers by distance and specialty.', to: '/find-care/medical' },
  { icon: '🪪', title: 'Digital ID card', text: 'Your member ID card, ready to show or print any time.', to: '/id-card' },
  { icon: '💜', title: 'Wellness rewards', text: 'Join programs for fitness, sleep, nutrition, and more.', to: '/wellness' },
];

function CareTiles() {
  return (
    <div className="tile-grid">
      {CARE_TILES.map((tile) => (
        <Link key={tile.type} to={`/find-care/${tile.type}`} className="tile">
          <img src={`/assets/illustrations/care-${tile.type}.svg`} alt="" width="160" height="120" />
          <span className="tile__label">{tile.label}</span>
          <span className="tile__blurb">{tile.blurb}</span>
        </Link>
      ))}
    </div>
  );
}

export function HomePage() {
  const { session } = useAuth();
  return session ? <Dashboard firstName={session.member.firstName} /> : <Hero />;
}

function Hero() {
  const navigate = useNavigate();
  const [zip, setZip] = useState('');
  const [error, setError] = useState<string | undefined>();

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const message = validateZip(zip);
    setError(message);
    if (message) return;
    navigate(`/find-care/medical?zip=${encodeURIComponent(zip.trim())}`);
  };

  return (
    <div className="stack-xl">
      <section className="hero hero--split" aria-labelledby="hero-title">
        <div className="hero__content">
          <p className="eyebrow">Member portal</p>
          <h1 id="hero-title">Your health plan, in one place</h1>
          <p className="lede">Find a doctor, dentist, vision or pharmacy near you, and manage your coverage.</p>
          <form className="search-bar" onSubmit={handleSubmit} noValidate>
            <FormField label="Search near ZIP code" name="hero-zip" value={zip} onChange={setZip} error={error} inputMode="numeric" maxLength={5} />
            <button type="submit" className="btn btn--accent">Find a provider</button>
          </form>
        </div>
        <img className="hero__art" src="/assets/illustrations/hero-family.svg" alt="" width="640" height="420" />
      </section>

      <ul className="highlights" aria-label="What you can do">
        {HIGHLIGHTS.map((item) => (
          <li key={item.title}>
            <Link to="/login" state={{ from: item.to, intent: item.title }} className="highlight highlight--link">
              <span className="highlight__icon" aria-hidden="true">{item.icon}</span>
              <div>
                <h2>{item.title}</h2>
                <p>{item.text}</p>
              </div>
            </Link>
          </li>
        ))}
      </ul>

      <section aria-labelledby="browse-care" className="stack">
        <h2 id="browse-care" className="section-title">Browse care</h2>
        <CareTiles />
      </section>

      <div className="card-grid">
        <article className="card card--feature">
          <span className="card__icon" aria-hidden="true">✨</span>
          <h2>New member?</h2>
          <p>Create an account to see your ID card and wellness programs.</p>
          <Link to="/register" className="btn btn--primary">Register</Link>
        </article>
        <article className="card card--feature">
          <span className="card__icon" aria-hidden="true">🔐</span>
          <h2>Already registered?</h2>
          <p>Sign in to continue.</p>
          <Link to="/login" className="btn btn--secondary">Sign in</Link>
        </article>
      </div>
    </div>
  );
}

function Dashboard({ firstName }: { firstName: string }) {
  const { token } = useAuth();
  const idCard = useIdCard(token);
  const enrollments = useEnrollments(token);
  const appointments = useAppointments(token);
  const next = appointments.data?.find((item) => isUpcoming(item.startsAt));
  const claimsEnabled = useClaimsEnabled();
  const claims = useClaims(token, claimsEnabled);
  const openClaims = claims.data?.filter((claim) => claim.status === 'submitted' || claim.status === 'in_review').length;

  return (
    <div className="stack-xl">
      <section className="welcome-banner" aria-labelledby="welcome-title">
        <div>
          <p className="eyebrow">Welcome back</p>
          <h1 id="welcome-title">Hi, {firstName}</h1>
          <p className="lede">Here is your plan at a glance. Need a hand? Ask the HealthWeb assistant any time.</p>
        </div>
        <img className="welcome-banner__art" src="/assets/illustrations/dashboard-banner.svg" alt="" width="560" height="220" />
      </section>

      <div className="card-grid">
        <Link to="/id-card" className="card card--link card--stat">
          <span className="card__icon" aria-hidden="true">🪪</span>
          <h2>ID card</h2>
          {idCard.data ? <p>Member number {idCard.data.memberNumber}</p> : <p>View your member ID card</p>}
          <span className="card__cta">View card →</span>
        </Link>
        <Link to="/wellness" className="card card--link card--stat">
          <span className="card__icon card__icon--green" aria-hidden="true">💚</span>
          <h2>Wellness</h2>
          <p>
            {enrollments.data
              ? `${enrollments.data.length} active program${enrollments.data.length === 1 ? '' : 's'}`
              : 'Browse wellness programs'}
          </p>
          <span className="card__cta">See programs →</span>
        </Link>
        <Link to="/appointments" className="card card--link card--stat">
          <span className="card__icon" aria-hidden="true">📅</span>
          <h2>Appointments</h2>
          <p>{next ? `Next: ${formatAppointment(next.startsAt)} with ${next.provider.name}` : 'No upcoming appointments'}</p>
          <span className="card__cta">Manage appointments →</span>
        </Link>
        {claimsEnabled && (
          <Link to="/claims" className="card card--link card--stat">
            <span className="card__icon" aria-hidden="true">🧾</span>
            <h2>Claims</h2>
            <p>{openClaims === undefined ? 'Track and file claims' : `${openClaims} claim${openClaims === 1 ? '' : 's'} in process`}</p>
            <span className="card__cta">View claims →</span>
          </Link>
        )}
        <Link to="/me" className="card card--link card--stat">
          <span className="card__icon card__icon--orange" aria-hidden="true">👤</span>
          <h2>Profile</h2>
          <p>Your contact details and plan</p>
          <span className="card__cta">Open profile →</span>
        </Link>
      </div>

      <section aria-labelledby="quick-find" className="stack">
        <h2 id="quick-find" className="section-title">Find care</h2>
        <CareTiles />
      </section>
    </div>
  );
}
