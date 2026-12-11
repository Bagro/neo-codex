import assert from 'node:assert/strict';
import { realpath, readdir } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { app } from 'electron';
import { tree } from './fixture.js';

export async function smoke(window, load, run) {
  const source = path.join(process.env.NEO_CODEX_TEST_DOCUMENTS, 'NEO Library');
  const before = await tree(source);
  const contents = window.webContents;
  const messages = [];
  contents.on('console-message', ({ level, message, sourceId, lineNumber }) => {
    messages.push({ level, message, sourceId, lineNumber });
  });
  contents.on('preload-error', (_event, file, error) => {
    messages.push({ level: 'error', message: `Preload failed (${file}): ${error.stack}` });
  });
  contents.on('render-process-gone', (_event, details) => {
    messages.push({ level: 'error', message: 'Renderer exited', ...details });
  });

  const remoteRequests = [];
  const debuggerApi = contents.debugger;
  debuggerApi.on('message', (_event, method, params) => {
    if (method === 'Network.requestWillBeSent' && /^https?:/.test(params.request.url)) {
      remoteRequests.push(params.request.url);
    }
  });
  const evaluate = expression => contents.executeJavaScript(expression);
  try {
    const loading = load();
    debuggerApi.attach('1.3');
    await Promise.all([loading, debuggerApi.sendCommand('Network.enable')]);
    await checkInterface(evaluate, run, remoteRequests);
    assert.deepEqual(await tree(source), before);
    // The hostile chapter fixture deliberately includes an inline onerror handler.
    const unexpectedErrors = messages.filter(({ level, sourceId, message }) =>
      level === 'error' && !(sourceId === 'codex://app/prose.js' &&
        message.startsWith('Executing inline event handler violates the following Content Security Policy directive')));
    assert.deepEqual(unexpectedErrors, []);
  } catch (error) {
    const observed = await evaluate(`({
      url: location.href,
      readyState: document.readyState,
      heading: document.querySelector('h1')?.textContent,
      language: document.documentElement.lang,
      status: document.getElementById('status')?.textContent,
      controls: [...document.querySelectorAll('button, select')].map(control => ({
        label: control.getAttribute('aria-label') || control.textContent.trim(),
        disabled: control.disabled,
        value: control.tagName === 'SELECT' ? control.value : undefined
      })),
      libraryWarnings: [...document.querySelectorAll('.notice li')].map(item => item.textContent),
      bookCards: document.querySelectorAll('.book-card').length,
      decodedImages: [...document.images].filter(image => image.naturalWidth).length,
      canvases: document.querySelectorAll('canvas').length,
      covers: [...document.querySelectorAll('.book-card')].map(card => {
        const cover = card.querySelector('.cover');
        const image = cover?.querySelector('img');
        const canvas = cover?.querySelector('canvas');
        return {
          book: card.querySelector('.book-title')?.textContent,
          issue: cover?.title,
          image: image && { complete: image.complete, width: image.naturalWidth, height: image.naturalHeight },
          canvas: canvas && { width: canvas.width, height: canvas.height }
        };
      }),
      scenes: document.querySelectorAll('.scene').length
    })`).catch(error => ({ unavailable: error.message }));
    throw new Error(`${error.message}\nObserved desktop state:\n` +
      JSON.stringify({ observed, messages, remoteRequests }, null, 2), { cause: error });
  } finally {
    if (debuggerApi.isAttached()) debuggerApi.detach();
  }
}

async function checkInterface(evaluate, run, remoteRequests) {
  async function until(expression) {
    for (let attempt = 0; attempt < 120; attempt++) {
      if (await evaluate(expression)) return;
      await delay(50);
    }
    throw new Error('Desktop interface did not reach expected state: ' + expression);
  }

  await until("['Bookshelf', 'Bokhylla'].includes(document.querySelector('h1')?.textContent) && !document.getElementById('refresh').disabled");
  await evaluate(`document.getElementById('language').value = 'en';
    document.getElementById('language').dispatchEvent(new Event('change'))`);
  const defaultButton = "[...document.querySelectorAll('button')].find(b => b.textContent === 'Open NEO Library in Documents')";
  await until(`document.documentElement.lang === 'en' && (${defaultButton})?.disabled === false`);

  // The English button already exists when refresh starts. Check its state in the
  // same task so the regression test does not depend on how quickly IPC replies.
  assert.equal(await evaluate(`document.getElementById('refresh').click();
    (${defaultButton})?.disabled`), true, 'Library selection should be disabled during refresh');
  await until(`(${defaultButton})?.disabled === false`);
  await evaluate(`(${defaultButton}).click()`);
  await until("document.querySelectorAll('.book-card').length === 3 && Array.from(document.images).filter(img => img.naturalWidth).length === 2 && Boolean(document.querySelector('canvas'))");
  assert.ok(await evaluate(`(() => {
    const sample = document.createElement('canvas');
    sample.width = sample.height = 1;
    const context = sample.getContext('2d');
    context.drawImage(document.querySelector('canvas'), 0, 0);
    return context.getImageData(0, 0, 1, 1).data[3];
  })()`),
    'Seeded cover should paint pixels to the canvas');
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

  await evaluate("document.getElementById('refresh').click()");
  await until("!document.getElementById('refresh').disabled && document.querySelectorAll('.scene').length === 2");
  assert.equal(await evaluate("document.querySelector('[data-chapter=ch-a]').getAttribute('aria-current')"), 'true');

  await evaluate(`document.getElementById('language').value = 'sv';
    document.getElementById('language').dispatchEvent(new Event('change'))`);
  await until("document.documentElement.lang === 'sv' && document.querySelector('h3')?.textContent === 'Scen 1'");
  assert.equal((await run('shelf')).language, 'sv');
  const profile = await realpath(process.env.NEO_CODEX_TEST_PROFILE);
  assert.equal(app.getPath('userData'), profile);
  assert.equal(app.getPath('sessionData'), path.join(profile, 'runtime'));
  assert.equal(app.getPath('logs'), path.join(profile, 'logs'));
  const portable = path.join(process.env.NEO_CODEX_TEST_DOCUMENTS, 'NEO Codex Library');
  assert.deepEqual((await readdir(portable)).sort(), ['books', 'library.json']);
}
