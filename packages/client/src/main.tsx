import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/fraunces/wonk.css';
import '@fontsource-variable/fraunces/wght-italic.css';
import '@fontsource-variable/source-sans-3';
import './styles.css';
import { Host } from './Host.js';
import { Play } from './Play.js';

// Two screens, one app: the TV opens /host, phones open / (usually via the QR code).
const isHost = window.location.pathname.replace(/\/+$/, '') === '/host';

createRoot(document.getElementById('root')!).render(<StrictMode>{isHost ? <Host /> : <Play />}</StrictMode>);
