import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const server = `http://localhost:${process.env.PORT ?? 3001}`;

export default defineConfig({
  plugins: [react()],
  server: {
    host: true, // listen on the LAN so phones can reach the dev server
    proxy: { '/socket.io': { target: server, ws: true } },
  },
});
