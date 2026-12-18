import { useAuth } from '../auth/AuthContext';
import { useMember } from '../queries/hooks';

export function ProfilePage() {
  const { token, logout } = useAuth();
  const { data: member, isPending, isError, error } = useMember(token);

  if (isPending) return <p role="status">Loading your profile…</p>;
  if (isError) return <p role="alert" className="alert alert--error">{error.message}</p>;

  return (
    <div className="stack-lg">
      <h1>Your profile</h1>
      <section className="card" aria-labelledby="profile-heading">
        <h2 id="profile-heading">Member details</h2>
        <dl className="details">
          <div><dt>Name</dt><dd>{member.firstName} {member.lastName}</dd></div>
          <div><dt>Member number</dt><dd>{member.memberNumber}</dd></div>
          <div><dt>Email</dt><dd>{member.email}</dd></div>
          <div><dt>Date of birth</dt><dd>{formatDob(member.dob)}</dd></div>
          <div><dt>ZIP code</dt><dd>{member.zip}</dd></div>
        </dl>
      </section>
      <section className="card" aria-labelledby="plan-heading">
        <h2 id="plan-heading">Plan</h2>
        <p>{member.plan.name} ({member.plan.type})</p>
      </section>
      <div>
        <button type="button" className="btn btn--secondary" onClick={logout}>Sign out</button>
      </div>
    </div>
  );
}

function formatDob(dob: string): string {
  const date = new Date(`${dob}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return dob;
  return date.toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' });
}
