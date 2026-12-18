import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useEnrollments, useIdCard } from '../queries/hooks';
import { validateZip } from '../forms/validation';
import { FormField } from '../components/FormField';
import type { ProviderType } from '../api/types';

const CARE_TILES: { type: ProviderType; label: string }[] = [
  { type: 'medical', label: 'Doctor' },
  { type: 'dentist', label: 'Dentist' },
  { type: 'vision', label: 'Vision' },
  { type: 'pharmacy', label: 'Pharmacy' },
];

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
    <div className="stack-lg">
      <section className="hero" aria-labelledby="hero-title">
        <h1 id="hero-title">Your health plan, in one place</h1>
        <p className="lede">Find a doctor, dentist, vision or pharmacy near you, and manage your coverage.</p>
        <form className="search-bar" onSubmit={handleSubmit} noValidate>
          <FormField label="Search near ZIP code" name="hero-zip" value={zip} onChange={setZip} error={error} inputMode="numeric" maxLength={5} />
          <button type="submit" className="btn btn--primary">Find a provider</button>
        </form>
      </section>
      <div className="card-grid">
        <article className="card">
          <h2>New member?</h2>
          <p>Create an account to see your ID card and wellness programs.</p>
          <Link to="/register" className="btn btn--primary">Register</Link>
        </article>
        <article className="card">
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

  return (
    <div className="stack-lg">
      <h1>Hi, {firstName}</h1>
      <div className="card-grid">
        <Link to="/id-card" className="card card--link">
          <h2>ID card</h2>
          {idCard.data ? <p>Member number {idCard.data.memberNumber}</p> : <p>View your member ID card</p>}
        </Link>
        <Link to="/wellness" className="card card--link">
          <h2>Wellness</h2>
          <p>
            {enrollments.data
              ? `${enrollments.data.length} active program${enrollments.data.length === 1 ? '' : 's'}`
              : 'Browse wellness programs'}
          </p>
        </Link>
      </div>
      <section aria-labelledby="quick-find">
        <h2 id="quick-find">Find care</h2>
        <div className="tile-grid">
          {CARE_TILES.map((tile) => (
            <Link key={tile.type} to={`/find-care/${tile.type}`} className="tile">
              {tile.label}
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
