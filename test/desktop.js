import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { fixture } from './fixture.js';

const require = createRequire(import.meta.url);
const root = await mkdtemp(path.join(tmpdir(), 'neo-codex-desktop-'));
try {
  const documents = path.join(root, 'Documents');
  await mkdir(documents);
  await fixture(path.join(documents, 'NEO Library'));
  const child = spawn(process.env.NEO_CODEX_TEST_ELECTRON || require('electron'),
    [fileURLToPath(new URL('../', import.meta.url)), '--disable-background-networking'], {
      env: {
        ...process.env,
        NEO_CODEX_DESKTOP_TEST: '1',
        NEO_CODEX_TEST_PROFILE: path.join(root, 'profile'),
        NEO_CODEX_TEST_DOCUMENTS: documents
      },
      stdio: 'inherit'
    });
  const timer = setTimeout(() => child.kill('SIGKILL'), 25000);
  try {
    const { code, signal } = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code, signal) => resolve({ code, signal }));
    });
    if (code !== 0) throw new Error(`Electron smoke test exited with ${signal || code}`);
  } finally {
    clearTimeout(timer);
  }
} finally {
  await rm(root, { force: true, recursive: true });
}
