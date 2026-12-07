import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

const services = [
  {
    name: 'prover-service',
    cmd: 'cargo',
    args: ['run', '--offline', '--', 'serve', '--addr', '127.0.0.1:3001'],
    cwd: resolve(rootDir, 'prover-service'),
  },
  {
    name: 'relayer',
    cmd: 'npm',
    args: ['run', 'dev:server'],
    cwd: resolve(rootDir, 'relayer-and-ui'),
  },
  {
    name: 'ui',
    cmd: 'npm',
    args: ['run', 'dev:ui'],
    cwd: resolve(rootDir, 'relayer-and-ui'),
  },
];

const children = services.map((svc) => {
  const child = spawn(svc.cmd, svc.args, {
    cwd: svc.cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: process.env,
  });

  const prefix = `[${svc.name}] `;
  child.stdout?.on('data', (chunk) => {
    for (const line of chunk.toString().split('\n')) {
      if (line.trim()) process.stdout.write(`${prefix}${line}\n`);
    }
  });
  child.stderr?.on('data', (chunk) => {
    for (const line of chunk.toString().split('\n')) {
      if (line.trim()) process.stderr.write(`${prefix}${line}\n`);
    }
  });
  child.on('exit', (code) => {
    console.log(`${prefix}exited with code ${code ?? 'null'}`);
  });
  return child;
});

function shutdown() {
  for (const child of children) {
    child.kill('SIGTERM');
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
