import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { endpoints } from '../api/endpoints';
import { ApiError } from '../api/http';
import { FormField } from '../components/FormField';
import { validateRegister, type FieldErrors, type RegisterFormValues } from '../forms/validation';

const EMPTY: RegisterFormValues = {
  email: '',
  password: '',
  confirmPassword: '',
  firstName: '',
  lastName: '',
  dob: '',
  zip: '',
};

export function RegisterPage() {
  const navigate = useNavigate();
  const [values, setValues] = useState<RegisterFormValues>(EMPTY);
  const [errors, setErrors] = useState<FieldErrors<RegisterFormValues>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (form: RegisterFormValues) =>
      endpoints.register({
        email: form.email.trim(),
        password: form.password,
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        dob: form.dob,
        zip: form.zip.trim(),
      }),
    onSuccess: (result) => {
      navigate('/login', { state: { registered: result.memberNumber } });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        setErrors((prev) => ({ ...prev, email: 'An account with this email already exists' }));
        return;
      }
      setFormError(error instanceof ApiError ? error.message : 'Registration failed. Try again.');
    },
  });

  const update = (key: keyof RegisterFormValues) => (value: string) => {
    setValues((prev) => ({ ...prev, [key]: value }));
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    const nextErrors = validateRegister(values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    mutation.mutate(values);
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
        <h1>Create your account</h1>
        <p className="lede">Demo account. Use any details; no real information is stored.</p>
        {formError && <div role="alert" className="alert alert--error">{formError}</div>}
        <form onSubmit={handleSubmit} noValidate className="form-card" aria-label="Registration form">
          <div className="form-row">
            <FormField label="First name" name="firstName" value={values.firstName} onChange={update('firstName')} error={errors.firstName} autoComplete="given-name" />
            <FormField label="Last name" name="lastName" value={values.lastName} onChange={update('lastName')} error={errors.lastName} autoComplete="family-name" />
          </div>
          <FormField label="Email" name="email" type="email" value={values.email} onChange={update('email')} error={errors.email} autoComplete="email" inputMode="email" />
          <div className="form-row">
            <FormField label="Date of birth" name="dob" type="date" value={values.dob} onChange={update('dob')} error={errors.dob} hint="Must be in the past" />
            <FormField label="ZIP code" name="zip" value={values.zip} onChange={update('zip')} error={errors.zip} inputMode="numeric" maxLength={5} autoComplete="postal-code" />
          </div>
          <div className="form-row">
            <FormField label="Password" name="password" type="password" value={values.password} onChange={update('password')} error={errors.password} autoComplete="new-password" hint="At least 8 characters" />
            <FormField label="Confirm password" name="confirmPassword" type="password" value={values.confirmPassword} onChange={update('confirmPassword')} error={errors.confirmPassword} autoComplete="new-password" />
          </div>
          <button type="submit" className="btn btn--primary" disabled={mutation.isPending}>
            {mutation.isPending ? 'Creating account…' : 'Create account'}
          </button>
        </form>
        <p>Already registered? <Link to="/login">Sign in</Link></p>
      </div>
    </div>
  );
}
