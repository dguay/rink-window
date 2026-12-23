import { Component, lazy, StrictMode, Suspense, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Analytics } from '@vercel/analytics/react';
import './styles/tokens.css';
import './styles/app.css';
import App from './App';
import { withoutSharedPicks } from './lib/analytics';
import { resolveLandingRoute } from './lib/landingRoutes';
import { registerServiceWorker } from './lib/pwa';

// The picks page ships as its own chunk, so the schedule never pays for it.
const PicksPage = lazy(() => import('./picks/PicksPage'));

/** A picks chunk that cannot load (offline before the first visit) says so instead of a blank page. */
class PicksBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="app-shell">
        <h1 className="results-title">Your picks did not load</h1>
        <p>
          Check your connection, then <a href={window.location.href}>try again</a> or go to{' '}
          <a href="/">the schedule</a>.
        </p>
      </main>
    );
  }
}

const isPicks = resolveLandingRoute(window.location.pathname)?.kind === 'picks';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isPicks ? (
      <PicksBoundary>
        <Suspense fallback={null}>
          <PicksPage />
        </Suspense>
      </PicksBoundary>
    ) : (
      <App />
    )}
    {/* Cookie-free Vercel Web Analytics: production builds only, so dev stays offline and quiet. */}
    {import.meta.env.PROD && <Analytics beforeSend={withoutSharedPicks} />}
  </StrictMode>
);

registerServiceWorker();
