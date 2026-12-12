import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';
import './styles-replay.css';
import './styles-live.css';
import './styles-follow.css';
import './styles-ticker.css';
import './styles-tv.css';

const el = document.getElementById('root');
if (!el) throw new Error('root introuvable');

createRoot(el).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
