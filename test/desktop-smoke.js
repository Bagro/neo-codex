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
  if (scenario === 'phase2' || scenario === 'phase2-returning') {
    await until("document.querySelectorAll('.book-card').length === 3");
    await checkWorkspace({ evaluate, until, click, menu, run, returning: scenario === 'phase2-returning' });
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
  await until("document.querySelector('h1').textContent === 'Natt över sjön' && document.querySelector('.codex-sidebar')");
  assert.equal(await evaluate("Boolean(document.getElementById('manuscript'))"), false);
  await click('Manuscript');
  await until("document.querySelector('[data-chapter=ch-a]')");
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

async function checkWorkspace({ evaluate, until, click, menu, run, returning }) {
  await until("document.documentElement.lang === 'sv'");
  menu('Visa', 'Gränssnittsspråk', 'English');
  await until("document.documentElement.lang === 'en'");
  const open = async title => {
    await until(`document.querySelector('.tile[aria-label="${title}"]')`);
    await evaluate(`document.querySelector('.tile[aria-label="${title}"]').click()`);
    await until("document.querySelector('.codex-sidebar')");
  };
  const set = (label, value) => evaluate(`(() => {
    const field = [...document.querySelectorAll('.record-field')].find(label =>
      label.firstChild.textContent === ${JSON.stringify(label)}).lastElementChild;
    field.value = ${JSON.stringify(value)};
    field.dispatchEvent(new Event('input'));
    field.dispatchEvent(new Event('change'));
  })()`);
  const heading = title => until(`document.querySelector('.codex-detail h2')?.textContent === ${JSON.stringify(title)} &&
    !document.querySelector('.record-form')`);
  const shelf = () => evaluate("document.getElementById('home').click()");
  const mentions = async () => {
    await until("!document.querySelector('.record-section:last-child').textContent.includes('Looking for mentions') && document.querySelector('.occurrence-list li')");
    return evaluate("[...document.querySelectorAll('.occurrence-excerpt mark')].map(mark => mark.textContent)");
  };

  await open('Natt över sjön');
  if (returning) {
    await click('Åsa Öberg');
    await heading('Åsa Öberg');
    assert.equal(await evaluate("document.querySelector('.record-description').textContent"), 'Bär en blå anteckningsbok.');
    await until("document.querySelector('.occurrence-excerpt mark')");
    const { entities, categories, relationships } = await run('records');
    assert.equal(entities.length, 4);
    assert.deepEqual(categories.map(item => item.name), ['Sites']);
    assert.equal(relationships.length, 2);
    await click('Locations');
    await click('North Harbour');
    await heading('North Harbour');
    assert.equal(await evaluate("document.querySelector('.record-description').textContent"), 'Lights on the pier.');
    assert.deepEqual(await mentions(), ['North Harbour', 'North Harbour’s']);
    const location = entities.find(item => item.type === 'location');
    assert.equal(location.bookIds.length, 2);
    assert.deepEqual(location.aliases, ['Old Port']);
    menu('View', 'Interface language', 'Svenska');
    await until("document.documentElement.lang === 'sv' && document.querySelector('.codex-tab[aria-pressed=true]').textContent === 'Platser'");
    await click('Ny plats');
    await until("document.querySelector('.codex-detail h2')?.textContent === 'Ny plats'");
    return;
  }

  await click('New character');
  await set('Name', 'Åsa Öberg');
  await set('Aliases (one per line)', 'Ms. Lake\nFootnote\nUnwritten\nPlaceholder');
  await set('Description', 'Bär en blå anteckningsbok.');
  await click('Save');
  await heading('Åsa Öberg');
  assert.deepEqual(await mentions(), ['Åsa', 'Åsa Öberg', 'Åsas']);
  const mention = await evaluate("document.querySelector('.occurrence').textContent");
  assert.match(mention, /Natt över sjön · Chapter 1 · Ängen · Scene 1/u);
  await evaluate("document.querySelector('.occurrence').click()");
  await until("document.querySelector('.passage-match')?.textContent === 'Åsa'");
  assert.equal(await evaluate("document.activeElement.className"), 'passage-match');
  assert.match(await evaluate("document.querySelector('.passage-match').parentElement.textContent"), /Åsa såg sjön & snön/u);
  await click('⇤ Back to Codex');
  await heading('Åsa Öberg');

  await click('Locations');
  await click('New location');
  assert.equal(await evaluate("document.querySelector('.record-form select')"), null);
  await set('Name', 'North Harbor');
  await set('Aliases (one per line)', 'Old Port');
  await click('Save');
  await heading('North Harbor');
  await click('Edit');
  await set('Name', 'North Harbour');
  await set('Description', 'Lights on the pier.');
  await click('Save');
  await heading('North Harbour');
  assert.deepEqual(await mentions(), ['North Harbour', 'North Harbour’s']);
  await evaluate("document.querySelectorAll('.occurrence')[1].click()");
  await until("document.querySelector('.passage-match')?.textContent === 'North Harbour’s'");
  await click('⇤ Back to Codex');
  await heading('North Harbour');
  const library = await run('records');
  const forest = library.books.find(item => item.lastKnownTitle === 'The Forest');
  await evaluate(`(() => {
    const books = document.querySelector('select[aria-label="Choose a book"]');
    books.value = ${JSON.stringify(forest.id)};
    books.dispatchEvent(new Event('change'));
  })()`);
  await click('Associate book');
  await until("[...document.querySelectorAll('.record-section:first-of-type .workspace-actions')].some(row => row.firstChild.textContent === 'The Forest')");

  await click('Objects');
  await click('Manage categories');
  await click('New category');
  await set('Category name', 'Places');
  await click('Save');
  await click('Rename');
  await set('Category name', 'Sites');
  await click('Save');
  await until("!document.querySelector('.record-form') && document.querySelector('.codex-detail').textContent.includes('Sites')");
  const { categories } = await run('records');
  await click('New object');
  await set('Name', 'The lake');
  await set('Aliases (one per line)', 'sjön');
  await set('Category', categories[0].id);
  await click('Save');
  await heading('The lake');
  assert.equal(await evaluate("document.querySelector('.record-category').textContent"), 'Sites');
  await click('New object');
  await set('Name', 'Field Notes');
  await click('Save');
  await heading('Field Notes');
  assert.equal(await evaluate("document.querySelector('.record-category')"), null);
  const filter = ".codex-sidebar details";
  assert.equal(await evaluate(`document.querySelector('${filter}').open`), false);
  await evaluate(`document.querySelector('${filter} summary').click()`);
  const selectCategory = category => evaluate(`(() => {
    const select = document.querySelector('${filter} select');
    select.value = ${JSON.stringify(category)};
    select.dispatchEvent(new Event('change'));
  })()`);
  const names = () => evaluate("[...document.querySelectorAll('.entity-list-item')].map(item => item.textContent)");
  await selectCategory('');
  assert.deepEqual(await names(), ['Field Notes']);
  await selectCategory(categories[0].id);
  assert.deepEqual(await names(), ['The lake']);
  await selectCategory('all');
  assert.deepEqual(await names(), ['Field Notes', 'The lake']);
  await click('The lake');
  await click('Add relationship');
  const { entities } = await run('records');
  const character = entities.find(item => item.type === 'character');
  await set('Related record', character.id);
  await set('Relationship description', 'Often visits');
  await click('Save');
  await until("document.querySelector('.record-section:nth-last-child(2)').textContent.includes('Often visits')");
  await evaluate("[...document.querySelectorAll('.codex-detail button')].find(button => button.textContent === 'Åsa Öberg').click()");
  await heading('Åsa Öberg');
  await until("document.querySelector('.record-section:nth-last-child(2)').textContent.includes('The lake')");
  await evaluate("[...document.querySelectorAll('.codex-detail button')].find(button => button.textContent === 'The lake').click()");
  await heading('The lake');
  const location = entities.find(item => item.type === 'location');
  await click('Add relationship');
  assert.equal(await evaluate(`document.querySelector('option[value="${location.id}"]').textContent`), 'North Harbour · Location');
  await set('Related record', location.id);
  await set('Relationship description', 'Borders');
  await click('Save');
  await until("document.querySelector('.record-section:nth-last-child(2)').textContent.includes('Borders')");
  await evaluate("[...document.querySelectorAll('.codex-detail button')].find(button => button.textContent === 'North Harbour').click()");
  await heading('North Harbour');
  await until("document.querySelector('.record-section:nth-last-child(2)').textContent.includes('The lake')");

  await shelf();
  await open('The Forest');
  await evaluate(`(() => {
    const scope = document.querySelector('.codex-sidebar select');
    scope.value = 'all';
    scope.dispatchEvent(new Event('change'));
    const search = document.querySelector('.codex-sidebar input');
    search.value = 'MS. LAKE';
    search.dispatchEvent(new Event('input'));
  })()`);
  await click('Åsa Öberg');
  await heading('Åsa Öberg');
  await click('Associate with this book');
  await until("document.querySelectorAll('.record-section:first-of-type .workspace-actions').length >= 2 && ![...document.querySelectorAll('button')].some(b => b.textContent === 'Associate with this book')");
  await until("Array.from(document.querySelectorAll('.occurrence')).some(b => b.textContent.includes('The Forest'))");
  const english = await evaluate("[...document.querySelectorAll('.occurrence')].find(b => b.textContent.includes('The Forest')).textContent");
  assert.match(english, /The Forest · Chapter 1 · Scene 1.*MS. LAKE/u);
  await evaluate("[...document.querySelectorAll('.occurrence')].find(b => b.textContent.includes('The Forest')).click()");
  await until("document.querySelector('.passage-match')?.textContent === 'MS. LAKE'");
  await click('⇤ Back to Codex');
  await heading('Åsa Öberg');

  await evaluate("[...document.querySelectorAll('.record-section:first-of-type .workspace-actions')].find(row => row.firstChild.textContent === 'The Forest').querySelector('button').click()");
  await until("[...document.querySelectorAll('button')].some(b => b.textContent === 'Associate with this book')");
  const updated = (await run('records')).entities.find(item => item.id === character.id);
  assert.deepEqual(updated.bookIds, character.bookIds);
  assert.equal((await run('records')).entities.length, 4);

  for (const [theme, classes, rgb] of [
    ['Paper', 'body:not(.night, .light)', '251, 250, 247'],
    ['Night', 'body.night', '35, 34, 33'],
    ['Light', 'body.light', '251, 250, 247']
  ]) {
    menu('View', 'Theme', theme);
    await until(`document.body.matches('${classes}') &&
      getComputedStyle(document.querySelector('.codex-detail')).backgroundColor === 'rgb(${rgb})'`);
  }
  menu('View', 'Interface language', 'Svenska');
  await until("document.documentElement.lang === 'sv' && document.querySelector('.codex-tab').textContent === 'Karaktärer'");
  assert.ok(await evaluate("document.querySelector('.codex-detail').textContent.includes('Kopplade böcker')"));
  await click('Objekt');
  assert.equal(await evaluate(`document.querySelector('${filter} summary').textContent`), 'Filtrera efter kategori');
}
