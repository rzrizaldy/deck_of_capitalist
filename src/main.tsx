import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { registerOffline } from './offline';
import '@fontsource-variable/manrope/index.css';
import '@fontsource/dm-mono/latin-400.css';
import '@fontsource/dm-mono/latin-500.css';
import './index.css';
import './table.css';
import './duel.css';
import './readability.css';
import './city-rules.css';

registerOffline();
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
