import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App.tsx';
import './ui/styles.css';

const root = document.getElementById('root');
if (!root) {
  throw new Error('index.html has no element with id "root" to mount RugSim into');
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
