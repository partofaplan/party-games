import { fileURLToPath } from 'node:url';
import { startServer } from './server.js';

const port = Number(process.env.PORT ?? 3001);
const publicUrl = process.env.PUBLIC_URL;
const server = await startServer({
  port,
  ...(publicUrl ? { publicUrl } : {}),
  clientDir: fileURLToPath(new URL('../../client/dist', import.meta.url)),
});
console.log(`Great Bake Betrayal server listening on port ${server.port}`);
