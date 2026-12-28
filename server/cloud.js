import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.NASVEN_RUNTIME = 'cloud';
process.env.AGENT_STUDIO_DATA_DIR ||= path.join(os.homedir(), '.nasven-cloud');
fs.mkdirSync(process.env.AGENT_STUDIO_DATA_DIR, { recursive: true, mode: 0o700 });
const { startServer, stopAllServices } = await import('./index.js');
const { server } = await startServer({ host: '127.0.0.1' });
function shutdown() {
  stopAllServices();
  server.close(() => process.exit(0));
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
