import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Global resilience handlers for iframe / cross-origin benign script errors
if (typeof window !== 'undefined') {
  window.addEventListener('error', (event) => {
    // Gracefully handle cross-origin or extension script errors
    if (event.message === 'Script error.' || !event.error) {
      event.preventDefault?.();
      return;
    }
    console.warn('[Global Error Handler]:', event.error || event.message);
  });

  window.addEventListener('unhandledrejection', (event) => {
    console.warn('[Global Unhandled Rejection]:', event.reason);
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

