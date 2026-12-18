import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useEnrollmentMutations, useEnrollments, usePrograms } from '../queries/hooks';

const CATEGORIES = ['Fitness', 'Nutrition', 'Mental Health', 'Preventive Care', 'Tobacco Cessation', 'Sleep'];

export function WellnessPage() {
  const { token } = useAuth();
  const [category, setCategory] = useState<string | undefined>();
  const programs = usePrograms(token, category);
  const enrollments = useEnrollments(token);
  const { enroll, unenroll } = useEnrollmentMutations(token);
  const mutationError = enroll.error ?? unenroll.error;

  return (
    <div className="stack-lg">
      <h1>Wellness programs</h1>
      <p className="lede">
        You are enrolled in {enrollments.data?.length ?? 0} program{enrollments.data?.length === 1 ? '' : 's'}.
      </p>

      <div className="chip-group" role="group" aria-label="Filter by category">
        <button type="button" className="chip" aria-pressed={category === undefined} onClick={() => setCategory(undefined)}>
          All
        </button>
        {CATEGORIES.map((item) => (
          <button key={item} type="button" className="chip" aria-pressed={category === item} onClick={() => setCategory(item)}>
            {item}
          </button>
        ))}
      </div>

      {mutationError && <p role="alert" className="alert alert--error">{mutationError.message}</p>}
      {programs.isPending && <p role="status">Loading programs…</p>}
      {programs.isError && <p role="alert" className="alert alert--error">{programs.error.message}</p>}

      <ul className="card-grid card-grid--list">
        {programs.data?.map((program) => {
          const busy = (enroll.isPending && enroll.variables === program.programId) || (unenroll.isPending && unenroll.variables === program.programId);
          return (
            <li key={program.programId} className="card program-card">
              <div className="program-card__header">
                <h2>{program.name}</h2>
                {program.enrolled && <span className="badge badge--success">Enrolled</span>}
              </div>
              <p className="program-card__meta">{program.category} · {program.durationWeeks} weeks · Reward: {program.reward}</p>
              <p>{program.description}</p>
              {program.enrolled ? (
                <button type="button" className="btn btn--secondary" disabled={busy} onClick={() => unenroll.mutate(program.programId)}>
                  {busy ? 'Updating…' : `Unenroll from ${program.name}`}
                </button>
              ) : (
                <button type="button" className="btn btn--primary" disabled={busy} onClick={() => enroll.mutate(program.programId)}>
                  {busy ? 'Enrolling…' : `Enroll in ${program.name}`}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
