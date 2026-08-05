import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import ErrorBoundary from './components/common/ErrorBoundary.tsx'
import { conditionallySeedOmelet } from './services/seedOmelet';

// Auto-seed recipe script (run once per session)
if (!sessionStorage.getItem('seed_omelet_ran')) {
    sessionStorage.setItem('seed_omelet_ran', '1');
    conditionallySeedOmelet();
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
