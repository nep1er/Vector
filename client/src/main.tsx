import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, HashRouter } from 'react-router-dom';
import { bootstrap } from '#vector-bootstrap';
import App from './App';
import { AuthProvider } from './auth/AuthContext';
import { ThemeProvider } from './theme/ThemeContext';
import '../../resources/design/tokens.css';
import './web-theme.css';
import './styles.css';
import './workspace.css';

bootstrap((Shell) => {
  const Router = Shell ? HashRouter : BrowserRouter;
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Router>
        <ThemeProvider>
          <AuthProvider>
            {Shell ? <Shell><App /></Shell> : <App />}
          </AuthProvider>
        </ThemeProvider>
      </Router>
    </StrictMode>,
  );
});
