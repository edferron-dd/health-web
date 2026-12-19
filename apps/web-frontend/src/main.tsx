import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { ErrorBoundary } from '@datadog/browser-rum-react';
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import { AuthProvider } from './auth/AuthContext';
import { ViewChangeLogger } from './components/ViewChangeLogger';
import { ApiError } from './api/http';
import { OpenFeatureProvider } from '@openfeature/react-sdk';
import { initObservability, reportError } from './observability';
import { initFeatureFlags, initialFlagContext } from './flags';
import { getSession } from './api/session-store';
import './theme/tokens.css';
import './styles/global.css';
import './styles/refresh.css';

initObservability();
// A reloaded signed-in page asks for the member's own flag values from the start.
const startupSession = getSession();
initFeatureFlags(
  import.meta.env,
  initialFlagContext(
    startupSession?.member.email ? { memberId: startupSession.member.memberId, email: startupSession.member.email } : null,
  ),
);

// 4xx answers (validation, not found, conflicts, expired sign-in) are handled in the UI; server errors
// and network failures go to RUM Error Tracking.
function reportApiError(error: unknown, context: object) {
  if (error instanceof ApiError && error.status < 500) return;
  reportError(error, {
    source: 'react-query',
    ...(error instanceof ApiError ? { http: { status_code: error.status } } : {}),
    ...context,
  });
}

const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) => reportApiError(error, { query: { key: JSON.stringify(query.queryKey) } }),
  }),
  mutationCache: new MutationCache({
    onError: (error, _variables, _context, mutation) =>
      reportApiError(error, { mutation: { key: JSON.stringify(mutation.options.mutationKey ?? null) } }),
  }),
  defaultOptions: {
    queries: {
      retry: (failureCount, error) => {
        if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
        return failureCount < 2;
      },
      refetchOnWindowFocus: false,
    },
  },
});

function AppErrorFallback({ resetError }: { resetError: () => void }) {
  return (
    <main className="container stack" role="alert">
      <h1>Something went wrong</h1>
      <p>The page hit an unexpected error. It has been reported.</p>
      <button type="button" className="btn btn--primary" onClick={resetError}>
        Try again
      </button>
    </main>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <OpenFeatureProvider>
        <BrowserRouter>
          <ViewChangeLogger />
          <AuthProvider>
            {/* Reports React render errors to RUM (with component stack) and shows a fallback. */}
            <ErrorBoundary fallback={AppErrorFallback}>
              <App />
            </ErrorBoundary>
          </AuthProvider>
        </BrowserRouter>
      </OpenFeatureProvider>
    </QueryClientProvider>
  </StrictMode>,
);
