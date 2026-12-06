import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Host } from './Host.js';
import { Play } from './Play.js';
import '@fontsource-variable/fredoka';
import '@fontsource-variable/grenze-gotisch';
import './styles.css';

// Two screens, one app: the TV opens /host, phones open / (usually via the QR code).
const isHost = window.location.pathname.replace(/\/+$/, '') === '/host';

createRoot(document.getElementById('root')!).render(<StrictMode>{isHost ? <Host /> : <Play />}</StrictMode>);
