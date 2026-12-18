import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { ApiError } from '../api/http';
import { FormField } from '../components/FormField';
import { validateEmail, validatePassword, type FieldErrors } from '../forms/validation';

interface LoginLocationState {
  from?: string;
  registered?: string;
  reason?: string;
  /** Name of what the visitor was trying to open, shown while asking them to sign in. */
  intent?: string;
}

interface LoginValues {
  email: string;
  password: string;
}

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state ?? {}) as LoginLocationState;

  const [values, setValues] = useState<LoginValues>({ email: '', password: '' });
  const [errors, setErrors] = useState<FieldErrors<LoginValues>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    const nextErrors: FieldErrors<LoginValues> = {};
    const emailError = validateEmail(values.email);
    if (emailError) nextErrors.email = emailError;
    const passwordError = validatePassword(values.password);
    if (passwordError) nextErrors.password = passwordError;
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      await login(values.email.trim(), values.password);
      navigate(safeReturnPath(state.from), { replace: true });
    } catch (error) {
      setFormError(
        error instanceof ApiError && error.status === 401
          ? 'We could not sign you in with that email. Check the address or register first.'
          : error instanceof ApiError
            ? error.message
            : 'Sign-in failed. Try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-layout">
      <aside className="auth-aside" aria-hidden="true">
        <img src="/assets/illustrations/auth-welcome.svg" alt="" width="480" height="400" />
        <ul>
          <li>Find in-network doctors, dentists, and pharmacies</li>
          <li>Show or print your digital ID card</li>
          <li>Chat with the HealthWeb assistant</li>
        </ul>
      </aside>
      <div className="auth-main">
        <h1>Sign in</h1>
        {state.registered && (
          <div role="status" className="alert alert--success">
            Account created. Your member number is {state.registered}.
          </div>
        )}
        {state.reason === 'expired' && (
          <div role="status" className="alert alert--warning">Your session expired. Please sign in again.</div>
        )}
        {state.intent && state.from && !state.reason && (
          <div role="status" className="alert alert--warning">Sign in to continue to {state.intent}.</div>
        )}
        {formError && <div role="alert" className="alert alert--error">{formError}</div>}
        <form onSubmit={handleSubmit} noValidate className="form-card" aria-label="Sign in form">
          <FormField label="Email" name="email" type="email" value={values.email} onChange={(email) => setValues((v) => ({ ...v, email }))} error={errors.email} autoComplete="email" inputMode="email" />
          <FormField label="Password" name="password" type="password" value={values.password} onChange={(password) => setValues((v) => ({ ...v, password }))} error={errors.password} autoComplete="current-password" />
          <button type="submit" className="btn btn--primary" disabled={submitting}>
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <p>New here? <Link to="/register">Create an account</Link></p>
      </div>
    </div>
  );
}

function safeReturnPath(from: string | undefined): string {
  if (!from || !from.startsWith('/') || from.startsWith('//') || from.startsWith('/login')) return '/';
  return from;
}
