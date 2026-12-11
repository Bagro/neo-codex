import assert from 'node:assert/strict';
import { realpath, readdir, readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { app, Menu } from 'electron';
import { tree } from './fixture.js';

export async function smoke(window, load, run, setPicker, setConfirm) {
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
    await checkInterface(window, evaluate, run, remoteRequests, source, setPicker, setConfirm);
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
        const cover = card.querySelector('.book');
        const image = cover?.querySelector('img');
        const canvas = cover?.querySelector('canvas');
        return {
          book: cover?.getAttribute('aria-label'),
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

async function checkInterface(window, evaluate, run, remoteRequests, source, setPicker, setConfirm) {
  async function until(expression) {
    for (let attempt = 0; attempt < 120; attempt++) {
      if (await evaluate(expression)) return;
      await delay(50);
    }
    throw new Error('Desktop interface did not reach expected state: ' + expression);
  }

  function menu(...labels) {
    let list = Menu.getApplicationMenu();
    for (const [index, label] of labels.entries()) {
      const item = list.items.find(item => item.label === label);
      assert.ok(item, `Native menu item ${label}`);
      if (index === labels.length - 1) item.click(undefined, window);
      else list = item.submenu;
    }
  }

  const control = label => `[...document.querySelectorAll('button')].find(b => b.textContent === ${JSON.stringify(label)})`;
  async function click(label) {
    const expression = control(label);
    await until(`(${expression})?.disabled === false`);
    await evaluate(`(${expression}).click()`);
  }

  const scenario = process.env.NEO_CODEX_TEST_SCENARIO;
  if (scenario === 'recovery') {
    await until("document.querySelector('.setup .location')?.textContent.endsWith('settings.json')");
    const swedish = await evaluate("document.documentElement.lang === 'sv'");
    const reset = swedish ? 'Återställ lokala inställningar' : 'Reset local settings';
    const profile = process.env.NEO_CODEX_TEST_PROFILE;
    const settings = path.join(profile, 'settings.json');
    let response = 0;
    setConfirm(async options => {
      assert.equal(options.defaultId, 0);
      assert.equal(options.cancelId, 0);
      return { response };
    });
    await click(reset);
    await until(`(${control(reset)})?.disabled === false`);
    assert.equal(await readFile(settings, 'utf8'), '{');
    assert.ok(!(await readdir(profile)).some(name => name.startsWith('settings-backup-')));
    response = 1;
    await click(reset);
    await until("document.querySelector('.setup .location')?.textContent.endsWith('settings.json') !== true && document.querySelector('.setup button')");
    const backup = (await readdir(profile)).find(name => name.startsWith('settings-backup-'));
    assert.ok(backup);
    assert.equal(await readFile(path.join(profile, backup), 'utf8'), '{');
    assert.deepEqual(JSON.parse(await readFile(settings, 'utf8')), { version: 1, paths: {} });
    assert.deepEqual(remoteRequests, []);
    return;
  }
  const custom = process.env.NEO_CODEX_TEST_CUSTOM;
  const portable = scenario === 'custom' ? custom : path.join(path.dirname(source), 'NEO Codex Library');
  if (scenario !== 'returning') {
    await until("document.querySelector('.setup h1') && !document.querySelector('.setup button').disabled");
    const swedish = await evaluate("document.documentElement.lang === 'sv'");
    menu(swedish ? 'Visa' : 'View', swedish ? 'Gränssnittsspråk' : 'Interface language', 'English');
    const standard = 'Open NEO Library in Documents';
    await until(`document.documentElement.lang === 'en' && (${control(standard)})?.disabled === false`);
    if (scenario === 'first') {
      await click(standard);
      assert.equal(await evaluate(`(${control(standard)})?.disabled ?? true`), true);
      await until("document.querySelector('.setup h1')?.textContent === 'Select your NEO Codex Library'");
      assert.equal(await evaluate("document.querySelector('.setup .location').textContent"), portable);
      await click('Use this location');
    } else {
      const picks = [undefined, source, custom];
      const shown = [];
      setPicker(async options => {
        shown.push(options);
        const location = picks.shift();
        return { canceled: !location, filePaths: location ? [location] : [] };
      });
      await click('Choose another NEO Library…');
      await until(`(${control(standard)})?.disabled === false`);
      await click('Choose another NEO Library…');
      await click('Choose another folder…');
      await until("document.querySelector('.setup select')?.options.length === 3");
      const spoof = path.join(path.dirname(custom), 'Unpicked Codex Library');
      assert.equal((await evaluate(`window.codex.inspectCodex(${JSON.stringify(spoof)})`)).value.location,
        path.join(path.dirname(source), 'NEO Codex Library'));
      assert.equal((await evaluate(`window.codex.configure(${JSON.stringify(spoof)})`)).error, 'conflict');
      await assert.rejects(readdir(spoof), { code: 'ENOENT' });
      picks.push(custom);
      await click('Choose another folder…');
      await until("document.querySelector('.setup select')?.options.length === 3 && !document.querySelector('.setup select').disabled");
      assert.deepEqual(shown.map(options => options.defaultPath), [source, source, path.dirname(source), path.dirname(source)]);
      assert.equal(await evaluate(`(${control('Open Codex Library')}).disabled`), true);
      await evaluate(`const option = document.querySelector('.setup select');
        option.selectedIndex = 1; option.dispatchEvent(new Event('change'))`);
      await click('Open Codex Library');
    }
  } else {
    await until("document.querySelectorAll('.book-card').length === 3");
    assert.equal(await evaluate("Boolean(document.querySelector('.setup'))"), false);
    assert.equal(await evaluate("document.documentElement.lang"), 'sv');
    assert.equal(await evaluate("getComputedStyle(document.body).backgroundColor"), 'rgb(239, 237, 232)');
    menu('Visa', 'Gränssnittsspråk', 'English');
    await until("document.documentElement.lang === 'en'");
  }

  await until("document.querySelectorAll('.book-card').length === 3 && Array.from(document.images).filter(img => img.naturalWidth).length === 1 && document.querySelectorAll('canvas').length === 2");
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('.shelf')].map(section => [
    section.querySelector('.shelf-label').textContent,
    [...section.querySelectorAll('.tile')].map(tile => tile.getAttribute('aria-label'))
  ])`), [['Sjöar', ['Natt över sjön']], ['Forest', ['The Forest']], ['Empty shelf', []], ['Unshelved', ['Unshelved']]]);
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('.tile')].map(tile => {
    const rect = tile.getBoundingClientRect();
    return [rect.width, rect.height, tile.querySelector('.b-text').hidden];
  })`), [[104, 150, false], [104, 150, true], [104, 150, false]]);
  assert.ok(await evaluate(`[...document.querySelectorAll('.tile:has(canvas)')].every(tile => {
    const line = tile.querySelector('.b-line');
    const font = getComputedStyle(line).fontFamily.split(',')[0];
    const canvas = tile.querySelector('canvas');
    const author = tile.querySelector('.b-author');
    return font.includes('NEO') && line.style.fontSize.endsWith('px') &&
      [...document.fonts].some(face => face.family === font.replaceAll('"', '') && face.status === 'loaded') &&
      getComputedStyle(author).fontFamily.includes('NEO Josefin') &&
      canvas.getContext('2d').getImageData(0, 0, 1, 1).data[3] > 0;
  })`), 'Painted and seeded covers use the upstream layout, local fonts and visible canvas art');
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

  menu('View', 'Refresh');
  await until("document.getElementById('status').textContent === '' && document.querySelectorAll('.scene').length === 2");
  assert.equal(await evaluate("document.querySelector('[data-chapter=ch-a]').getAttribute('aria-current')"), 'true');

  menu('View', 'Theme', 'Light');
  await until("getComputedStyle(document.body).backgroundColor === 'rgb(239, 237, 232)'");
  menu('View', 'Interface language', 'Svenska');
  await until("document.documentElement.lang === 'sv' && document.querySelector('h3')?.textContent === 'Scen 1'");
  assert.equal((await run('shelf')).language, 'sv');
  menu('Arkiv', 'Bibliotek');
  await until("!document.getElementById('library-panel').hidden");
  const profile = await realpath(process.env.NEO_CODEX_TEST_PROFILE);
  assert.equal(app.getPath('userData'), profile);
  assert.equal(app.getPath('sessionData'), path.join(profile, 'runtime'));
  assert.equal(app.getPath('logs'), path.join(profile, 'logs'));
  const settings = JSON.parse(await readFile(path.join(profile, 'settings.json'), 'utf8'));
  assert.equal(settings.codex, portable);
  assert.deepEqual((await readdir(portable)).sort(), ['.gitattributes', 'books', 'library.json']);
}
