import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App as AntdApp } from 'antd'
import './index.css'
import App from './App.tsx'
import ErrorBoundary from './components/common/ErrorBoundary.tsx'
import ConfigMissing from './components/common/ConfigMissing.tsx'
import { isSupabaseConfigured } from './services/supabase'
import { claimChunkReload } from './utils/chunkReload'

// Vite avisa cuando no puede precargar un módulo dinámico (versión nueva publicada).
// Se recarga una sola vez; si vuelve a fallar, el ErrorBoundary muestra la pantalla.
window.addEventListener('vite:preloadError', (event) => {
  if (claimChunkReload(localStorage)) {
    event.preventDefault()
    window.location.reload()
  }
})

const root = createRoot(document.getElementById('root')!)

root.render(
  <StrictMode>
    <ErrorBoundary>
      {isSupabaseConfigured ? (
        <AntdApp>
          <App />
        </AntdApp>
      ) : (
        <ConfigMissing />
      )}
    </ErrorBoundary>
  </StrictMode>,
)
