import { spawn } from 'node:child_process';

const isWin = process.platform === 'win32';
const server = spawn('node', ['server/index.js'], { stdio: 'inherit', shell: isWin });
const ui = spawn('npx', ['vite'], { stdio: 'inherit', shell: isWin });

const shutdown = () => {
  server.kill();
  ui.kill();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
