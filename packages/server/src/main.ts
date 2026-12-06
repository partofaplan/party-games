import { fileURLToPath } from 'node:url';
import { startServer } from './server.js';

const port = Number(process.env.PORT ?? 3001);
const publicUrl = process.env.PUBLIC_URL;
// Every game is recorded for `npm run report`. RECORDINGS=off turns that off; any other value is the folder to use.
const recordings = process.env.RECORDINGS ?? fileURLToPath(new URL('../../../recordings', import.meta.url));
const recordingsDir = recordings === 'off' ? null : recordings;
const server = await startServer({
  port,
  ...(publicUrl ? { publicUrl } : {}),
  clientDir: fileURLToPath(new URL('../../client/dist', import.meta.url)),
  ...(recordingsDir ? { recordingsDir } : {}),
});
console.log(`Murder at Mothwick Manor server listening on port ${server.port}`);
console.log(recordingsDir ? `Recording gameplay to ${recordingsDir}` : 'Gameplay recording is off');
