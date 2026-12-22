import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Analytics } from '@vercel/analytics/react';
import './styles/tokens.css';
import './styles/app.css';
import App from './App';
import { registerServiceWorker } from './lib/pwa';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    {/* Cookie-free Vercel Web Analytics: production builds only, so dev stays offline and quiet. */}
    {import.meta.env.PROD && <Analytics />}
  </StrictMode>
);

registerServiceWorker();
