import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { ErrorBoundary } from '@datadog/browser-rum-react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import { AuthProvider } from './auth/AuthContext';
import { ViewChangeLogger } from './components/ViewChangeLogger';
import { ApiError } from './api/http';
import { initObservability } from './observability';
import './theme/tokens.css';
import './styles/global.css';
import './styles/refresh.css';

initObservability();

const queryClient = new QueryClient({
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
      <BrowserRouter>
        <ViewChangeLogger />
        <AuthProvider>
          {/* Reports React render errors to RUM (with component stack) and shows a fallback. */}
          <ErrorBoundary fallback={AppErrorFallback}>
            <App />
          </ErrorBoundary>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
