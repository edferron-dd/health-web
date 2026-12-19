import { useState, type FormEvent } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useChangePassword, useMember, useUpdateProfile } from '../queries/hooks';
import { FormField } from '../components/FormField';
import {
  validateEmail,
  validatePassword,
  validatePhone,
  validateRequiredName,
  validateZip,
  type FieldErrors,
} from '../forms/validation';
import type { Member } from '../api/types';

export function ProfilePage() {
  const { token, logout } = useAuth();
  const { data: member, isPending, isError, error } = useMember(token);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);

  if (isPending) return <p role="status">Loading your profile…</p>;
  if (isError) return <p role="alert" className="alert alert--error">{error.message}</p>;

  return (
    <div className="stack-lg">
      <h1>Your profile</h1>
      {saved && !editing && <p role="status" className="alert alert--success">Your profile was updated.</p>}

      <section className="card" aria-labelledby="profile-heading">
        <div className="card__header-row">
          <h2 id="profile-heading">Member details</h2>
          {!editing && (
            <button type="button" className="btn btn--secondary btn--small" onClick={() => { setSaved(false); setEditing(true); }}>
              Edit profile
            </button>
          )}
        </div>
        {editing ? (
          <ProfileForm
            member={member}
            onCancel={() => setEditing(false)}
            onSaved={() => {
              setEditing(false);
              setSaved(true);
            }}
          />
        ) : (
          <dl className="details">
            <div><dt>Name</dt><dd>{member.firstName} {member.lastName}</dd></div>
            <div><dt>Member number</dt><dd>{member.memberNumber}</dd></div>
            <div><dt>Email</dt><dd>{member.email}</dd></div>
            <div><dt>Phone</dt><dd>{member.phone ?? 'Not provided'}</dd></div>
            <div><dt>Date of birth</dt><dd>{formatDob(member.dob)}</dd></div>
            <div><dt>ZIP code</dt><dd>{member.zip}</dd></div>
          </dl>
        )}
      </section>

      <section className="card" aria-labelledby="plan-heading">
        <h2 id="plan-heading">Plan</h2>
        <p>{member.plan.name} ({member.plan.type})</p>
      </section>

      <PasswordSection />

      <div>
        <button type="button" className="btn btn--secondary" onClick={logout}>Sign out</button>
      </div>
    </div>
  );
}

interface ProfileValues {
  firstName: string;
  lastName: string;
  email: string;
  zip: string;
  phone: string;
}

function ProfileForm({ member, onCancel, onSaved }: { member: Member; onCancel: () => void; onSaved: () => void }) {
  const { token, renameMember } = useAuth();
  const updateProfile = useUpdateProfile(token);
  const [values, setValues] = useState<ProfileValues>({
    firstName: member.firstName,
    lastName: member.lastName,
    email: member.email,
    zip: member.zip,
    phone: member.phone ?? '',
  });
  const [errors, setErrors] = useState<FieldErrors<ProfileValues>>({});

  const set = (key: keyof ProfileValues) => (value: string) => setValues((v) => ({ ...v, [key]: value }));

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next: FieldErrors<ProfileValues> = {};
    const check = (key: keyof ProfileValues, message: string | undefined) => {
      if (message) next[key] = message;
    };
    check('firstName', validateRequiredName('First name', values.firstName));
    check('lastName', validateRequiredName('Last name', values.lastName));
    check('email', validateEmail(values.email));
    check('zip', validateZip(values.zip));
    check('phone', validatePhone(values.phone));
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    updateProfile.mutate(
      {
        firstName: values.firstName.trim(),
        lastName: values.lastName.trim(),
        email: values.email.trim(),
        zip: values.zip.trim(),
        phone: values.phone.trim() || null,
      },
      {
        onSuccess: (updated) => {
          renameMember(updated.firstName, updated.lastName, updated.email);
          onSaved();
        },
      },
    );
  };

  return (
    <form onSubmit={handleSubmit} noValidate aria-label="Edit profile" className="stack">
      {updateProfile.isError && <p role="alert" className="alert alert--error">{updateProfile.error.message}</p>}
      <div className="form-grid">
        <FormField label="First name" name="profile-first-name" value={values.firstName} onChange={set('firstName')} error={errors.firstName} autoComplete="given-name" />
        <FormField label="Last name" name="profile-last-name" value={values.lastName} onChange={set('lastName')} error={errors.lastName} autoComplete="family-name" />
        <FormField label="Email" name="profile-email" type="email" value={values.email} onChange={set('email')} error={errors.email} autoComplete="email" inputMode="email" />
        <FormField label="Phone (optional)" name="profile-phone" type="tel" value={values.phone} onChange={set('phone')} error={errors.phone} autoComplete="tel" />
        <FormField label="ZIP code" name="profile-zip" value={values.zip} onChange={set('zip')} error={errors.zip} inputMode="numeric" maxLength={5} autoComplete="postal-code" />
      </div>
      <p className="hint">Your member number, date of birth and plan can only be changed by Member Services.</p>
      <div className="form-actions">
        <button type="submit" className="btn btn--primary" disabled={updateProfile.isPending}>
          {updateProfile.isPending ? 'Saving…' : 'Save profile'}
        </button>
        <button type="button" className="btn btn--secondary" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

interface PasswordValues {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

const EMPTY_PASSWORDS: PasswordValues = { currentPassword: '', newPassword: '', confirmPassword: '' };

function PasswordSection() {
  const { token } = useAuth();
  const changePassword = useChangePassword(token);
  const [values, setValues] = useState<PasswordValues>(EMPTY_PASSWORDS);
  const [errors, setErrors] = useState<FieldErrors<PasswordValues>>({});
  const [done, setDone] = useState(false);

  const set = (key: keyof PasswordValues) => (value: string) => setValues((v) => ({ ...v, [key]: value }));

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setDone(false);
    const next: FieldErrors<PasswordValues> = {};
    if (!values.currentPassword) next.currentPassword = 'Current password is required';
    const strength = validatePassword(values.newPassword);
    if (strength) next.newPassword = strength;
    else if (values.newPassword === values.currentPassword) next.newPassword = 'Choose a password you are not using now';
    if (values.confirmPassword !== values.newPassword) next.confirmPassword = 'Passwords must match';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    changePassword.mutate(
      { currentPassword: values.currentPassword, newPassword: values.newPassword },
      {
        onSuccess: () => {
          setValues(EMPTY_PASSWORDS);
          setDone(true);
        },
      },
    );
  };

  return (
    <section className="card" aria-labelledby="password-heading">
      <h2 id="password-heading">Reset password</h2>
      {done && <p role="status" className="alert alert--success">Your password was changed. Use it the next time you sign in.</p>}
      {changePassword.isError && <p role="alert" className="alert alert--error">{changePassword.error.message}</p>}
      <form onSubmit={handleSubmit} noValidate aria-label="Reset password" className="stack">
        <div className="form-grid">
          <FormField label="Current password" name="current-password" type="password" value={values.currentPassword} onChange={set('currentPassword')} error={errors.currentPassword} autoComplete="current-password" />
          <FormField label="New password" name="new-password" type="password" value={values.newPassword} onChange={set('newPassword')} error={errors.newPassword} autoComplete="new-password" hint="At least 8 characters." />
          <FormField label="Confirm new password" name="confirm-new-password" type="password" value={values.confirmPassword} onChange={set('confirmPassword')} error={errors.confirmPassword} autoComplete="new-password" />
        </div>
        <div className="form-actions">
          <button type="submit" className="btn btn--primary" disabled={changePassword.isPending}>
            {changePassword.isPending ? 'Saving…' : 'Change password'}
          </button>
        </div>
      </form>
    </section>
  );
}

function formatDob(dob: string): string {
  const date = new Date(`${dob}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return dob;
  return date.toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' });
}
