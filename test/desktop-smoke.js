import assert from 'node:assert/strict';
import { realpath, readdir } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { app } from 'electron';
import { tree } from './fixture.js';

export async function smoke(window, run) {
  const source = path.join(process.env.NEO_CODEX_TEST_DOCUMENTS, 'NEO Library');
  const before = await tree(source);
  const remoteRequests = [];
  const debuggerApi = window.webContents.debugger;
  debuggerApi.attach('1.3');
  debuggerApi.on('message', (_event, method, params) => {
    if (method === 'Network.requestWillBeSent' && /^https?:/.test(params.request.url)) {
      remoteRequests.push(params.request.url);
    }
  });
  await debuggerApi.sendCommand('Network.enable');
  const evaluate = expression => window.webContents.executeJavaScript(expression);
  async function until(expression) {
    for (let attempt = 0; attempt < 120; attempt++) {
      if (await evaluate(expression)) return;
      await delay(50);
    }
    throw new Error('Desktop interface did not reach expected state: ' + expression);
  }

  await until("document.querySelector('h1')?.textContent === 'Bookshelf' || document.querySelector('h1')?.textContent === 'Bokhylla'");
  await run('language', 'en');
  await evaluate("document.getElementById('refresh').click()");
  await until("document.getElementById('language').value === 'en' && [...document.querySelectorAll('button')].some(b => b.textContent === 'Open NEO Library in Documents')");
  await evaluate("[...document.querySelectorAll('button')].find(b => b.textContent === 'Open NEO Library in Documents').click()");
  await until("document.querySelectorAll('.book-card').length === 3 && Array.from(document.images).filter(img => img.naturalWidth).length === 2 && document.querySelector('canvas')");
  await evaluate("document.querySelector('.tile').click()");
  await until("document.querySelector('h1').textContent === 'Natt över sjön'");
  await evaluate("document.querySelector('[data-chapter=ch-a]').click()");
  await until("document.querySelectorAll('.scene').length === 2");
  assert.deepEqual(await evaluate(
    "[...document.querySelectorAll('.scene .prose')].map(p => p.textContent)"),
  ['Åsa såg sjön & snön.', 'Nästa scen.', '***', '*** still prose']);
  assert.equal(await evaluate('Boolean(globalThis.codexExecuted)'), false);
  assert.deepEqual(remoteRequests, []);
  const parsed = await evaluate(`import('/prose.js').then(({parseProse}) =>
    parseProse('<p data-sec-id="a">First</p><p class="scene-break">***</p>' +
      '<p data-sec-id="a">Second</p><p data-sec-id="b">Third</p>', ['a', 'b']))`);
  assert.deepEqual(parsed.map(scene => scene.sectionId), ['a', 'b']);

  await evaluate(`document.getElementById('language').value = 'sv';
    document.getElementById('language').dispatchEvent(new Event('change'))`);
  await until("document.documentElement.lang === 'sv' && document.querySelector('h3')?.textContent === 'Scen 1'");
  assert.equal((await run('shelf')).language, 'sv');
  assert.deepEqual(await tree(source), before);
  const profile = await realpath(process.env.NEO_CODEX_TEST_PROFILE);
  assert.equal(app.getPath('userData'), profile);
  assert.equal(app.getPath('sessionData'), path.join(profile, 'runtime'));
  assert.equal(app.getPath('logs'), path.join(profile, 'logs'));
  const portable = path.join(process.env.NEO_CODEX_TEST_DOCUMENTS, 'NEO Codex Library');
  assert.deepEqual((await readdir(portable)).sort(), ['books', 'library.json']);
  debuggerApi.detach();
}
