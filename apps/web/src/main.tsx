import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { Analytics } from '@vercel/analytics/react';
import { App } from './App';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
    {/* Contador de visitas da Vercel (sem cookies). O painel da equipe não entra na conta. */}
    <Analytics beforeSend={(event) => (new URL(event.url).pathname === '/admin' ? null : event)} />
  </StrictMode>,
);
