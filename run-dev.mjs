import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const isWin = process.platform === 'win32';

const services = [
  {
    name: 'ML',
    color: '\x1b[36m', // cyan
    cmd: isWin ? 'python' : 'python3',
    args: ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8000', '--reload'],
    cwd: path.join(root, 'ml_service'),
  },
  {
    name: 'BACKEND',
    color: '\x1b[33m', // yellow
    cmd: isWin ? 'npm.cmd' : 'npm',
    args: ['run', 'dev'],
    cwd: path.join(root, 'backend'),
  },
  {
    name: 'FRONTEND',
    color: '\x1b[34m', // blue
    cmd: isWin ? 'npm.cmd' : 'npm',
    args: ['run', 'dev'],
    cwd: path.join(root, 'frontend'),
  },
];

const reset = '\x1b[0m';
console.log('\n\x1b[1m\x1b[34mRouteSense AI\x1b[0m — starting all services...\n');
console.log('  \x1b[34mFrontend UI\x1b[0m : http://localhost:5173/');
console.log('  \x1b[33mBackend API\x1b[0m : http://127.0.0.1:5000/api/health');
console.log('  \x1b[36mML Service \x1b[0m : http://127.0.0.1:8000/health');
console.log('\n  Press Ctrl+C to stop all services.\n');

const children = [];

function prefixStream(stream, label, color) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.length) {
        process.stdout.write(`${color}[${label}]${reset} ${line}\n`);
      }
    }
  });
  stream.on('end', () => {
    if (buffer.length) {
      process.stdout.write(`${color}[${label}]${reset} ${buffer}\n`);
    }
  });
}

for (const svc of services) {
  const child = spawn(svc.cmd, svc.args, {
    cwd: svc.cwd,
    shell: isWin,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  prefixStream(child.stdout, svc.name, svc.color);
  prefixStream(child.stderr, svc.name, svc.color);
  child.on('exit', (code) => {
    if (code !== null && code !== 0) {
      process.stdout.write(`${svc.color}[${svc.name}]${reset} exited with code ${code}\n`);
    }
  });
  children.push(child);
}

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('\nStopping RouteSense AI services...');
  for (const child of children) {
    if (!child.pid) continue;
    try {
      if (isWin) {
        spawn('taskkill', ['/pid', String(child.pid), '/f', '/t'], { stdio: 'ignore' });
      } else {
        child.kill('SIGTERM');
      }
    } catch {
      // ignore already exited
    }
  }
  setTimeout(() => process.exit(0), 600);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
