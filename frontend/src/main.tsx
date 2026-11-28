import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { AuthProvider } from './AuthContext'
import App from './App'
import { TrainingModeProvider } from './TrainingMode'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <TrainingModeProvider>
          <App />
        </TrainingModeProvider>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
)
