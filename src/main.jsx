import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource/onest/latin-400'
import '@fontsource/onest/latin-500'
import '@fontsource/onest/latin-600'
import '@fontsource/big-shoulders-display/latin-600'
import '@fontsource/big-shoulders-display/latin-700'
import './index.css'
import App from './App'
import { AppProvider } from './lib/store'
import { LimiteDeErro, AvisoAtualizacao } from './pages/Estados'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <LimiteDeErro>
      <AppProvider>
        <App />
      </AppProvider>
      <AvisoAtualizacao />
    </LimiteDeErro>
  </React.StrictMode>
)
