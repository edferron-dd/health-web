import { Link } from 'react-router-dom';

export function NotFoundPage() {
  return (
    <div className="narrow">
      <h1>Page not found</h1>
      <p>The page you asked for does not exist.</p>
      <Link to="/" className="btn btn--primary">Back to home</Link>
    </div>
  );
}
