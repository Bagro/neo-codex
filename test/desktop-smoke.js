import assert from 'node:assert/strict';
import { realpath, readdir, readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { app, Menu } from 'electron';
import { tree } from './fixture.js';
import { checkPhase3, checkPhase3Moved } from './desktop-phase3.js';
import { checkFinalization } from './desktop-finalization.js';

export async function smoke(window, load, run, setPicker, setConfirm, setDispatch) {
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
    await checkInterface(window, evaluate, run, remoteRequests, source, setPicker, setConfirm, setDispatch);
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
      heading: document.querySelector('.codex-book-title, h1')?.textContent,
      language: document.documentElement.lang,
      status: document.getElementById('status')?.textContent,
      controls: [...document.querySelectorAll('button, select')].map(control => ({
        label: control.getAttribute('aria-label') || control.textContent.trim(),
        disabled: control.disabled,
        value: control.tagName === 'SELECT' ? control.value : undefined
      })),
      libraryWarnings: [...document.querySelectorAll('.notice li, .codex-notice li')].map(item => item.textContent),
      bookCards: document.querySelectorAll('.book-card').length,
      decodedImages: [...document.images].filter(image => image.naturalWidth).length,
      canvases: document.querySelectorAll('canvas').length,
      scenes: document.querySelectorAll('.scene').length
    })`).catch(error => ({ unavailable: error.message }));
    throw new Error(`${error.message}\nObserved desktop state:\n` +
      JSON.stringify({ observed, messages, remoteRequests }, null, 2), { cause: error });
  } finally {
    if (debuggerApi.isAttached()) debuggerApi.detach();
  }
}

async function checkInterface(window, evaluate, run, remoteRequests, source, setPicker, setConfirm, setDispatch) {
  async function until(expression) {
    for (let attempt = 0; attempt < 120; attempt++) {
      if (await evaluate(`Boolean(${expression})`)) return;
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

  const control = label => `[...document.querySelectorAll('button')].find(b => b.querySelector('.entity-list-name')?.textContent === ${JSON.stringify(label)} || b.textContent.trim() === ${JSON.stringify(label)})`;
  async function click(label) {
    const expression = control(label);
    await until(`(${expression})?.disabled === false`);
    await evaluate(`(${expression}).click()`);
  }
  async function clickAria(label) {
    const expression = `[...document.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === ${JSON.stringify(label)})`;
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
  if (scenario === 'phase3-moved') {
    await until("document.querySelectorAll('.book-card').length === 3");
    await checkPhase3Moved({ evaluate, run });
    assert.deepEqual(remoteRequests, []);
    return;
  }
  if (scenario === 'phase3') {
    await until("document.querySelectorAll('.book-card').length === 3");
    await checkPhase3({ evaluate, until, click, clickAria, menu, run });
    assert.deepEqual(remoteRequests, []);
    return;
  }
  if (scenario === 'phase2-finalization') {
    await until("document.querySelectorAll('.book-card').length === 3");
    await checkFinalization({ evaluate, until, click, clickAria, menu, run, setDispatch,
      command: (method, params) => window.webContents.debugger.sendCommand(method, params),
      portable: path.join(path.dirname(source), 'NEO Codex Library') });
    assert.deepEqual(remoteRequests, []);
    return;
  }
  if (scenario === 'phase2' || scenario === 'phase2-returning') {
    await until("document.querySelectorAll('.book-card').length === 3");
    await checkWorkspace({ evaluate, until, click, clickAria, menu, run, returning: scenario === 'phase2-returning' });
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
  await until("document.querySelector('.codex-book-title')?.textContent === 'Natt över sjön' && document.querySelector('.codex-sidebar')");
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.codex-tab')].map(tab => tab.textContent)"),
    ['Characters', 'Locations', 'Objects', 'Events', 'Timeline']);
  assert.equal(await evaluate("Boolean(document.getElementById('manuscript'))"), false);
  assert.equal(await evaluate('Boolean(globalThis.codexExecuted)'), false);
  assert.deepEqual(remoteRequests, []);
  const parsed = await evaluate(`import('/prose.js').then(({parseProse}) =>
    parseProse('<p data-sec-id="a">First</p><p class="scene-break">***</p>' +
      '<p data-sec-id="a">Second</p><p data-sec-id="b">Third</p>' +
      '<iframe src="https://invalid.example/codex-frame"></iframe>' +
      '<script>globalThis.codexExecuted=true</script>', ['a', 'b']))`);
  assert.deepEqual(parsed.map(scene => scene.sectionId), ['a', 'b']);
  assert.equal(await evaluate('Boolean(globalThis.codexExecuted)'), false);

  menu('View', 'Refresh');
  await until("document.getElementById('status').textContent === '' && document.querySelector('.codex-book-title')?.textContent === 'Natt över sjön' && !document.querySelector('.codex-tab')?.disabled");

  menu('View', 'Theme', 'Night');
  await until("document.body.classList.contains('night') && !document.querySelector('.codex-tab')?.disabled");
  menu('View', 'Theme', 'Light');
  await until("getComputedStyle(document.body).backgroundColor === 'rgb(239, 237, 232)' && !document.querySelector('.codex-tab')?.disabled");
  menu('View', 'Interface language', 'Svenska');
  await until("document.documentElement.lang === 'sv' && document.querySelector('.codex-tab').textContent === 'Karaktärer'");
  assert.equal((await run('shelf')).language, 'sv');
  menu('Arkiv', 'Bibliotek');
  await until("!document.getElementById('library-panel').hidden");
  const profile = await realpath(process.env.NEO_CODEX_TEST_PROFILE);
  assert.equal(app.getPath('userData'), profile);
  assert.equal(app.getPath('sessionData'), path.join(profile, 'runtime'));
  assert.equal(app.getPath('logs'), path.join(profile, 'logs'));
  const settings = JSON.parse(await readFile(path.join(profile, 'settings.json'), 'utf8'));
  assert.equal(settings.codex, portable);
  assert.deepEqual((await readdir(portable)).sort(), ['.gitattributes', '.gitignore', 'books', 'library.json']);
}

async function checkWorkspace({ evaluate, until, click, clickAria, menu, run, returning }) {
  await until("document.documentElement.lang === 'sv'");
  menu('Visa', 'Gränssnittsspråk', 'English');
  await until("document.documentElement.lang === 'en'");
  const open = async title => {
    await until(`document.querySelector('.tile[aria-label="${title}"]')`);
    await evaluate(`document.querySelector('.tile[aria-label="${title}"]').click()`);
    await until("document.querySelector('.codex-sidebar')");
  };
  const setInput = (selector, value) => evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    el.value = ${JSON.stringify(value)};
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  const addAlias = alias => evaluate(`(() => {
    const el = document.querySelector('.alias-input');
    el.value = ${JSON.stringify(alias)};
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  })()`);
  const blur = selector => evaluate(`document.querySelector(${JSON.stringify(selector)})?.blur()`);
  const selectedName = name => until(`document.querySelector('.entity-list-item[aria-current="true"] .entity-list-name')?.textContent === ${JSON.stringify(name)}`);
  const saved = () => until("document.querySelector('.codex-save-state')?.textContent === 'Saved'");
  const shelf = () => click('⇤ Bookshelf');
  const expandMentions = async bookTitle => {
    await until("document.querySelector('.mentions-toggle') && !document.querySelector('.mentions-toggle').textContent.includes('Looking for mentions') && !document.querySelector('.mentions-toggle').disabled");
    assert.equal(await evaluate("document.querySelector('.occurrence-list')"), null);
    if (await evaluate("document.querySelector('.mentions-toggle').getAttribute('aria-expanded') === 'false'")) {
      await evaluate("document.querySelector('.mentions-toggle').click()");
    }
    await until("document.querySelector('.mention-book-toggle')");
    const bookScope = bookTitle
      ? `[...document.querySelectorAll('.mention-book')].find(b => b.querySelector('.mention-book-toggle').textContent.includes(${JSON.stringify(bookTitle)}))`
      : "document.querySelector('.mention-book')";
    if (!await evaluate(`${bookScope}?.querySelector('.mention-chapter-toggle')`)) {
      await evaluate(`${bookScope}.querySelector('.mention-book-toggle').click()`);
    }
    await until(`${bookScope}?.querySelector('.mention-chapter-toggle')`);
    if (!await evaluate(`${bookScope}?.querySelector('.mention-scene-toggle')`)) {
      await evaluate(`${bookScope}.querySelector('.mention-chapter-toggle').click()`);
    }
    await until(`${bookScope}?.querySelector('.mention-scene-toggle')`);
    assert.equal(await evaluate(`${bookScope}.querySelector('.occurrence-list')`), null);
    const sceneButtons = await evaluate(`${bookScope}.querySelectorAll('.mention-scene-toggle').length`);
    for (let index = 0; index < sceneButtons; index++) {
      await evaluate(`${bookScope}.querySelectorAll('.mention-scene-toggle')[${index}].click()`);
    }
    await until(`${bookScope}?.querySelector('.occurrence-list li')`);
    assert.equal(await evaluate(`${bookScope}.querySelector('.occurrence-scene')`), null);
    return evaluate(`[...${bookScope}.querySelectorAll('.occurrence-excerpt mark')].map(mark => mark.textContent)`);
  };

  await open('Natt över sjön');
  if (returning) {
    await click('Åsa Öberg');
    await selectedName('Åsa Öberg');
    assert.equal(await evaluate("document.querySelector('.entry-description').value"), 'Bär en blå anteckningsbok.');
    assert.equal(await evaluate("document.querySelector('.mentions-toggle')?.getAttribute('aria-expanded')"), 'false');
    const { entities, categories, relationships } = await run('records');
    assert.equal(entities.length, 4);
    assert.deepEqual(categories.map(item => item.name), ['Sites']);
    assert.equal(relationships.length, 2);
    await click('Locations');
    await click('North Harbour');
    await selectedName('North Harbour');
    assert.equal(await evaluate("document.querySelector('.entry-description').value"), 'Lights on the pier.');
    assert.deepEqual(await expandMentions(), ['North Harbour', 'North Harbour’s']);
    const location = entities.find(item => item.type === 'location');
    assert.equal(location.bookIds.length, 2);
    assert.deepEqual(location.aliases, ['Old Port']);
    menu('View', 'Interface language', 'Svenska');
    await until("document.documentElement.lang === 'sv' && document.querySelector('.codex-tab[aria-selected=true]').textContent === 'Platser'");
    await clickAria('Ny plats');
    await until("document.querySelector('.entry-name-input')?.placeholder === 'Platsens namn'");
    return;
  }

  // Empty workspace state
  await until("document.querySelector('.entity-list-empty') && document.querySelector('.detail-empty')");

  // Create character with inline aliases and description
  await clickAria('New character');
  await setInput('.entry-name-input', 'Åsa Öberg');
  await addAlias('Ms. Lake');
  await addAlias('Footnote');
  await addAlias('Unwritten');
  await addAlias('Placeholder');
  await setInput('.entry-description', 'Bär en blå anteckningsbok.');
  await click('Save');
  await selectedName('Åsa Öberg');
  assert.deepEqual(await expandMentions(), ['Åsa', 'Åsa Öberg', 'Åsas']);
  const mentionRef = await evaluate("document.querySelector('.mention-chapter-toggle').textContent");
  assert.match(mentionRef, /Chapter 1 · Ängen/u);
  const sceneLabels = await evaluate("[...document.querySelectorAll('.mention-scene-toggle')].map(b => [b.firstChild.lastChild.textContent, b.querySelector('.mention-count').textContent])");
  assert.deepEqual(sceneLabels, [['Scene 1', '1'], ['Scene 2', '2']]);

  // Navigate to highlighted passage in supporting manuscript reader and return
  await evaluate("document.querySelector('.occurrence').click()");
  await until("document.querySelector('.passage-match')?.textContent === 'Åsa'");
  assert.equal(await evaluate("document.activeElement.className"), 'passage-match');
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.scene .prose')].map(p => p.textContent)"), [
    'Åsa såg sjön & snön.', 'Nästa scen.', '***', '*** still prose',
    'Åsa Öberg såg ljuset.', 'Åsas och Asa.',
    'North Harbour låg norrut. North Harbour’s light was off. North was on the map.'
  ]);
  assert.equal(await evaluate('Boolean(globalThis.codexExecuted)'), false);
  await click('⇤ Back to Codex');
  await selectedName('Åsa Öberg');

  // Verify View -> Refresh while in the manuscript reader preserves active chapter
  await until("document.querySelector('.occurrence')");
  await evaluate("document.querySelector('.occurrence').click()");
  await until("document.querySelectorAll('.scene').length === 2");
  menu('View', 'Refresh');
  await until("document.getElementById('status').textContent === '' && document.querySelectorAll('.scene').length === 2");
  assert.equal(await evaluate("document.querySelector('[data-chapter=ch-a]').getAttribute('aria-current')"), 'true');
  await click('⇤ Back to Codex');
  await click('Åsa Öberg');
  await selectedName('Åsa Öberg');

  // Create location & test inline autosave editing
  await click('Locations');
  await clickAria('New location');
  assert.equal(await evaluate("document.querySelector('.category-input')"), null);
  await setInput('.entry-name-input', 'North Harbor');
  await addAlias('Old Port');
  await click('Save');
  await selectedName('North Harbor');
  await setInput('.entry-name-input', 'North Harbour');
  await blur('.entry-name-input');
  await saved();
  await setInput('.entry-description', 'Lights on the pier.');
  await blur('.entry-description');
  await saved();
  await selectedName('North Harbour');
  assert.deepEqual(await expandMentions(), ['North Harbour', 'North Harbour’s']);
  await evaluate("document.querySelectorAll('.occurrence')[1].click()");
  await until("document.querySelector('.passage-match')?.textContent === 'North Harbour’s'");
  await click('⇤ Back to Codex');
  await selectedName('North Harbour');

  // Associate second book via discreet + Link book menu
  await click('+ Link book');
  await until("document.querySelector('.pop-menu')");
  await click('The Forest');
  await until("[...document.querySelectorAll('.book-chip')].some(chip => chip.textContent.includes('The Forest'))");

  // Objects: inline category creation during object creation while preserving unsaved object fields
  await click('Objects');
  await clickAria('New object');
  await setInput('.entry-name-input', 'The lake');
  await addAlias('sjön');
  await setInput('.entry-description', 'Deep forest water.');
  await evaluate(`(() => {
    const box = document.querySelector('.category-input');
    box.focus();
    box.value = 'Places';
    box.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await until("document.querySelector('.combobox-option.is-create')?.textContent.includes('Places')");
  await evaluate(`document.querySelector('.category-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
  await until("document.querySelector('.category-input').value === 'Places'");
  // Verify unsaved object info was preserved!
  assert.equal(await evaluate("document.querySelector('.entry-name-input').value"), 'The lake');
  assert.equal(await evaluate("document.querySelector('.entry-description').value"), 'Deep forest water.');
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.alias-chip span:first-child')].map(s => s.textContent)"), ['sjön']);
  await click('Save');
  await selectedName('The lake');

  // Rename category via Manage categories modal
  await clickAria('Manage categories');
  await until("document.querySelector('.pop-menu')");
  await click('Manage categories');
  await until("document.querySelector('.codex-modal')");
  await click('Rename');
  await setInput('.category-manager-row input', 'Sites');
  await evaluate("document.querySelector('.category-manager-row input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))");
  await until("document.querySelector('.category-manager-row span')?.textContent === 'Sites'");
  await click('Close');
  await until("document.querySelector('.category-input')?.value === 'Sites'");

  // Create second object without category, then verify case-insensitive/Unicode duplicate prevention
  await clickAria('New object');
  await until("document.querySelector('.entry-name-input')?.value === ''");
  await setInput('.entry-name-input', 'Field Notes');
  await click('Save');
  await selectedName('Field Notes');
  assert.equal(await evaluate("document.querySelector('.category-input').value"), '');

  // Verify case-insensitive + NFC Unicode category matching and unsaved discard guard
  await clickAria('New object');
  await until("document.querySelector('.entry-name-input')?.value === ''");
  await setInput('.entry-name-input', 'Café Cup');
  await evaluate(`(() => {
    const box = document.querySelector('.category-input');
    box.focus();
    box.value = 'sites';
    box.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await until("document.querySelector('.combobox-option')");
  assert.equal(await evaluate("document.querySelector('.combobox-option.is-create')"), null);
  assert.equal(await evaluate("document.querySelector('.combobox-option').textContent"), 'Sites');
  await evaluate("document.querySelector('.category-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))");
  await until("document.querySelector('.category-input').value === 'Sites'");
  // Cancel with unsaved content prompts confirmation without silently discarding
  await click('Cancel');
  await until("document.querySelector('.codex-modal')");
  await evaluate("document.querySelector('.codex-modal .btn-quiet').click()");
  await until("!document.querySelector('.codex-modal')");
  assert.equal(await evaluate("document.querySelector('.entry-name-input').value"), 'Café Cup');
  await click('Cancel');
  await until("document.querySelector('.codex-modal')");
  await evaluate("document.querySelector('.codex-modal .btn-danger').click()");
  await until("!document.querySelector('.codex-modal')");

  // Also test composed/decomposed Unicode duplicate prevention and delete via More actions menu
  await clickAria('New object');
  await until("document.querySelector('.entry-name-input')?.value === ''");
  await setInput('.entry-name-input', 'Temp Lantern');
  await evaluate(`(() => {
    const box = document.querySelector('.category-input');
    box.focus();
    box.value = 'Cafe\\u0301';
    box.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await until("document.querySelector('.combobox-option.is-create')");
  await evaluate("document.querySelector('.category-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))");
  await until("document.querySelector('.category-input').value === 'Café'");
  await click('Save');
  await selectedName('Temp Lantern');
  await evaluate(`(() => {
    const box = document.querySelector('.category-input');
    box.focus();
    box.value = 'CAFÉ';
    box.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await until("document.querySelector('.combobox-option')");
  assert.equal(await evaluate("document.querySelector('.combobox-option.is-create')"), null);
  assert.equal(await evaluate("document.querySelector('.combobox-option').textContent"), 'Café');
  // Clean up Temp Lantern via More actions menu and Café category via Manage categories
  await clickAria('More actions');
  await until("document.querySelector('.pop-menu')");
  await click('Delete from library');
  await until("document.querySelector('.codex-modal')");
  await click('Delete');
  await until("!document.querySelector('.codex-modal') && ![...document.querySelectorAll('.entity-list-name')].some(n => n.textContent === 'Temp Lantern')");
  await clickAria('Manage categories');
  await until("document.querySelector('.pop-menu')");
  await click('Manage categories');
  await until("document.querySelector('.codex-modal')");
  await evaluate("[...document.querySelectorAll('.category-manager-row')].find(r => r.firstChild.textContent === 'Café').querySelector('.danger').click()");
  await until("document.querySelectorAll('.codex-modal').length === 2");
  await evaluate("document.querySelectorAll('.codex-modal')[1].querySelector('.btn-danger').click()");
  await until("document.querySelectorAll('.codex-modal').length === 1 && !document.querySelector('.category-manager-list').textContent.includes('Café')");
  await click('Close');
  await until("!document.querySelector('.codex-modal')");

  const { categories } = await run('records');
  assert.deepEqual(categories.map(item => item.name), ['Sites']);

  // Category filter menu in sidebar
  const names = () => evaluate("[...document.querySelectorAll('.entity-list-name')].map(item => item.textContent)");
  await clickAria('Filter by category');
  await until("document.querySelector('.pop-menu')");
  await click('No category');
  assert.deepEqual(await names(), ['Field Notes']);
  await clickAria('Filter by category');
  await until("document.querySelector('.pop-menu')");
  await evaluate("[...document.querySelectorAll('.pop-menu button')].find(b => b.textContent === 'Sites').click()");
  assert.deepEqual(await names(), ['The lake']);
  await clickAria('All categories');
  assert.deepEqual(await names(), ['Field Notes', 'The lake']);

  // Relationships: add via searchable entity combobox, navigate directly, cross-type
  await click('The lake');
  await selectedName('The lake');
  await click('+ Add');
  await until("document.querySelector('.relation-composer')");
  await evaluate(`(() => {
    const box = document.querySelector('.relation-composer .category-input');
    box.focus();
    box.value = 'Åsa';
    box.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await until("document.querySelector('.relation-composer .combobox-option')");
  await evaluate("document.querySelector('.relation-composer .combobox-option').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))");
  await setInput('.relation-composer .inline-text-input', 'Often visits');
  await evaluate("document.querySelector('.relation-composer button[type=submit]').click()");
  await until("document.querySelector('.relation-row')?.textContent.includes('Often visits')");
  await click('Åsa Öberg');
  await selectedName('Åsa Öberg');
  await until("document.querySelector('.relation-row')?.textContent.includes('The lake')");
  await click('The lake');
  await selectedName('The lake');
  await click('+ Add');
  await evaluate(`(() => {
    const box = document.querySelector('.relation-composer .category-input');
    box.focus();
    box.value = 'North';
    box.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await until("document.querySelector('.relation-composer .combobox-option')?.textContent.includes('North Harbour')");
  await evaluate("document.querySelector('.relation-composer .combobox-option').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))");
  await setInput('.relation-composer .inline-text-input', 'Borders');
  await evaluate("document.querySelector('.relation-composer button[type=submit]').click()");
  await until("[...document.querySelectorAll('.relation-row')].some(r => r.textContent.includes('Borders'))");
  await click('North Harbour');
  await selectedName('North Harbour');
  await until("document.querySelector('.relation-row')?.textContent.includes('The lake')");
  assert.equal(await evaluate("document.querySelector('.relation-row .relation-label')"), null);
  // Add a reverse description, preserving the original direction.
  await evaluate("document.querySelector('.relation-row .row-action-btn').click()");
  await until("document.querySelector('.relation-inline-edit input')");
  await setInput('.relation-inline-edit input', 'Edges');
  await evaluate("document.querySelector('.relation-inline-edit input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))");
  await until("document.querySelector('.relation-row')?.textContent.includes('Edges')");
  await evaluate("document.querySelector('.relation-row .row-action-btn').click()");
  await until("document.querySelector('.relation-inline-edit input')");
  await setInput('.relation-inline-edit input', 'Borders');
  await evaluate("document.querySelector('.relation-inline-edit input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))");
  await until("document.querySelector('.relation-row')?.textContent.includes('Borders')");

  await click('The lake');
  await selectedName('The lake');
  await until("[...document.querySelectorAll('.relation-row')].some(row => row.textContent.includes('North Harbour') && row.textContent.includes('Borders'))");

  // Whole library browsing, associating with current book, mention in second book, contextual removal
  await shelf();
  await open('The Forest');
  await click('Whole library');
  await setInput('.sidebar-search', 'MS. LAKE');
  await click('Åsa Öberg');
  await selectedName('Åsa Öberg');
  await click('+ Associate with this book');
  await until("document.querySelectorAll('.book-chip').length >= 2 && ![...document.querySelectorAll('button')].some(b => b.textContent.includes('Associate with this book'))");
  assert.deepEqual(await expandMentions('The Forest'), ['MS. LAKE']);
  const english = await evaluate("[...document.querySelectorAll('.occurrence')].find(o => o.textContent.includes('MS. LAKE')).textContent");
  assert.match(english, /MS\. LAKE/u);
  await evaluate("[...document.querySelectorAll('.occurrence')].find(o => o.textContent.includes('MS. LAKE')).click()");
  await until("document.querySelector('.passage-match')?.textContent === 'MS. LAKE'");
  await click('⇤ Back to Codex');
  await selectedName('Åsa Öberg');

  // Remove book association via contextual chip button
  await evaluate("[...document.querySelectorAll('.book-chip')].find(c => c.textContent.includes('The Forest')).querySelector('.chip-remove').click()");
  await until("[...document.querySelectorAll('button')].some(b => b.textContent.includes('Associate with this book'))");
  const recordsAfter = await run('records');
  const asa = recordsAfter.entities.find(item => item.type === 'character');
  assert.equal(asa.bookIds.length, 1);
  assert.equal(recordsAfter.entities.length, 4);

  // Verify all 3 themes use workspace theme on detail and paper theme in manuscript reader
  for (const [theme, classes, wsRgb, paperRgb] of [
    ['Paper', 'body:not(.night, .light)', '25, 25, 25', '251, 250, 247'],
    ['Night', 'body.night', '25, 25, 25', '35, 34, 33'],
    ['Light', 'body.light', '239, 237, 232', '251, 250, 247']
  ]) {
    menu('View', 'Theme', theme);
    await until(`document.body.matches('${classes}') &&
      getComputedStyle(document.querySelector('.codex-detail-scroll')).backgroundColor === 'rgb(${wsRgb})'`);
    // Open reader briefly on Paper/Night/Light to verify manuscript paper styling
    if (!await evaluate("document.querySelector('.occurrence')")) {
      await until("document.querySelector('.mentions-toggle') && !document.querySelector('.mentions-toggle').textContent.includes('Looking for mentions')");
      if (await evaluate("document.querySelector('.mentions-toggle').getAttribute('aria-expanded') === 'false'")) {
        await evaluate("document.querySelector('.mentions-toggle').click()");
      }
      await until("document.querySelector('.mention-book-toggle')");
      if (!await evaluate("document.querySelector('.mention-chapter-toggle')")) {
        await evaluate("document.querySelector('.mention-book-toggle').click()");
      }
      await until("document.querySelector('.mention-chapter-toggle')");
      await evaluate("document.querySelector('.mention-chapter-toggle').click()");
      await until("document.querySelector('.mention-scene-toggle')");
      await evaluate("document.querySelector('.mention-scene-toggle').click()");
      await until("document.querySelector('.occurrence')");
    }
    await evaluate("document.querySelector('.occurrence').click()");
    await until(`getComputedStyle(document.querySelector('.manuscript')).backgroundColor === 'rgb(${paperRgb})'`);
    await click('⇤ Back to Codex');
    await selectedName('Åsa Öberg');
  }

  menu('View', 'Interface language', 'Svenska');
  await until("document.documentElement.lang === 'sv' && document.querySelector('.codex-tab').textContent === 'Karaktärer'");
  assert.ok(await evaluate("document.querySelector('.codex-detail').textContent.includes('Kopplade böcker')"));
  await click('Objekt');
  assert.ok(await evaluate("document.querySelector('.filter-trigger').textContent.includes('Alla kategorier')"));
}
