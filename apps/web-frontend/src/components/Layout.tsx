import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { ChatWidget } from '../chat/ChatWidget';
import { useClaimsEnabled } from './FeatureGate';

export function Layout() {
  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <Header />
      <main id="main" className="page" tabIndex={-1}>
        <Outlet />
      </main>
      <Footer />
      <ChatWidget />
    </>
  );
}

function Header() {
  const { session, logout } = useAuth();
  const claimsEnabled = useClaimsEnabled();
  const navigate = useNavigate();

  const handleSignOut = () => {
    logout();
    navigate('/');
  };

  return (
    <header className="site-header">
      <div className="site-header__inner">
        <NavLink to="/" className="brand" aria-label="HealthWeb home">
          {/* TODO: replace with official Datadog logo from public/assets/datadog-logo-white.svg */}
          <span className="brand__placeholder">Datadog</span>
          <span className="brand__product">HealthWeb</span>
        </NavLink>
        <nav aria-label="Main" className="site-nav">
          <NavLink to="/">Home</NavLink>
          <NavLink to="/find-care">Find Care</NavLink>
          {session && (
            <>
              <NavLink to="/id-card">ID Card</NavLink>
              <NavLink to="/wellness">Wellness</NavLink>
              <NavLink to="/appointments">Appointments</NavLink>
              {claimsEnabled && <NavLink to="/claims">Claims</NavLink>}
            </>
          )}
        </nav>
        <div className="site-header__account">
          {session ? (
            <>
              <NavLink to="/me" className="account-link">
                {session.member.firstName} {session.member.lastName}
              </NavLink>
              <button type="button" className="btn btn--secondary btn--small" onClick={handleSignOut}>
                Sign out
              </button>
            </>
          ) : (
            <>
              <NavLink to="/login">Sign in</NavLink>
              <NavLink to="/register" className="btn btn--primary btn--small">
                Register
              </NavLink>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

function Footer() {
  return (
    <footer className="site-footer">
      <div className="site-footer__inner">
        <div className="site-footer__brand">
          <span className="brand__product">HealthWeb</span>
          <p>Your plan, your providers, and your wellness, all in one place.</p>
        </div>
        <nav aria-label="Footer" className="site-footer__links">
          <div>
            <h2>Care</h2>
            <Link to="/find-care/medical">Find a doctor</Link>
            <Link to="/find-care/dentist">Find a dentist</Link>
            <Link to="/find-care/pharmacy">Find a pharmacy</Link>
          </div>
          <div>
            <h2>Your plan</h2>
            <Link to="/id-card">ID card</Link>
            <Link to="/wellness">Wellness programs</Link>
            <Link to="/me">Profile</Link>
          </div>
          <div>
            <h2>Help</h2>
            <span>Member Services 1-800-555-0100</span>
            <span>Mon–Fri, 8am–8pm CT</span>
          </div>
        </nav>
      </div>
      <p className="site-footer__legal">Demo application. Synthetic data only. Not a real health plan.</p>
    </footer>
  );
}
