import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { fixture, tree } from './fixture.js';

const require = createRequire(import.meta.url);
const root = await realpath(await mkdtemp(path.join(tmpdir(), 'neo-codex-desktop-')));
const documents = path.join(root, 'Documents');
const profile = path.join(root, 'profile');
const custom = path.join(root, 'Existing Codex Library');

async function launch(scenario, localProfile = profile) {
  const child = spawn(process.env.NEO_CODEX_TEST_ELECTRON || require('electron'),
    [fileURLToPath(new URL('../', import.meta.url)), '--disable-background-networking'], {
      env: {
        ...process.env,
        NEO_CODEX_DESKTOP_TEST: '1',
        NEO_CODEX_TEST_SCENARIO: scenario,
        NEO_CODEX_TEST_PROFILE: localProfile,
        NEO_CODEX_TEST_DOCUMENTS: documents,
        NEO_CODEX_TEST_CUSTOM: custom
      },
      stdio: 'inherit'
    });
  const timer = setTimeout(() => child.kill('SIGKILL'), 25000);
  try {
    const { code, signal } = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code, signal) => resolve({ code, signal }));
    });
    if (code !== 0) throw new Error(`Electron smoke scenario ${scenario} exited with ${signal || code}`);
  } finally {
    clearTimeout(timer);
  }
}

try {
  await mkdir(documents);
  await fixture(path.join(documents, 'NEO Library'));
  await launch('first');
  await launch('returning');
  await cp(path.join(documents, 'NEO Codex Library'), custom, { recursive: true });
  const before = await tree(custom);
  await launch('custom', path.join(root, 'second-profile'));
  assert.deepEqual(await tree(custom), before);
  const brokenProfile = path.join(root, 'broken-profile');
  await mkdir(brokenProfile);
  await writeFile(path.join(brokenProfile, 'settings.json'), '{');
  await launch('recovery', brokenProfile);
} finally {
  await rm(root, { force: true, recursive: true });
}
