import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';

import App from './app/App.jsx';
import { AuthProvider } from './shared/auth.jsx';
import { applyTheme, getInitialTheme } from './shared/theme.js';
import './styles/tokens.css';
import './styles/app.css';
import './styles/operations.css';

applyTheme(getInitialTheme());

function Root() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </AuthProvider>
  );
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
