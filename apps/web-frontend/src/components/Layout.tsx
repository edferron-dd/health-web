import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { ChatWidget } from '../chat/ChatWidget';

export function Layout() {
  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <Header />
      <main id="main" className="page" tabIndex={-1}>
        <Outlet />
      </main>
      <Footer />
      <ChatWidgetSlot />
    </>
  );
}

function Header() {
  const { session, logout } = useAuth();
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
        <p>Demo application. Synthetic data only. Not a real health plan.</p>
      </div>
    </footer>
  );
}

function ChatWidgetSlot() {
  const { session } = useAuth();
  return session ? <ChatWidget /> : null;
}
