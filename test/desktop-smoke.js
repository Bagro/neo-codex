import assert from 'node:assert/strict';
import { realpath, readdir, readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { app, Menu } from 'electron';
import { tree } from './fixture.js';
import { checkPhase3, checkPhase3Moved } from './desktop-phase3.js';
import { checkPreferences } from './desktop-preferences.js';
import { checkFinalization } from './desktop-finalization.js';
import { checkRelationshipOverview } from './desktop-relationship-overview.js';
import { checkDocumentation } from './desktop-documentation.js';
import { checkImages } from './desktop-images.js';
import { checkShutdown } from './desktop-shutdown.js';
import { checkTimelineRefinements } from './desktop-timeline-refinements.js';
import { checkTimelines } from './desktop-timelines.js';
import { checkRelationshipMap } from './desktop-relationship-map.js';
import { checkSettings } from './desktop-settings.js';

export async function smoke(window, load, run, setPicker, setConfirm, setDispatch) {
  const source = path.join(process.env.NEO_CODEX_TEST_DOCUMENTS, 'NEO Library');
  const before = await tree(source).catch(error => { if (error.code !== 'ENOENT') throw error; });
  const contents = window.webContents;
  // Hidden smoke-test windows still need renderer frames for layout and input checks.
  contents.backgroundThrottling = false;
  const messages = [];
  let rendererExit;
  const rendererGone = new Promise((_, reject) => {
    contents.once('render-process-gone', (_event, details) => {
      rendererExit = details;
      console.error('Desktop renderer exited', details);
      reject(new Error('Desktop renderer exited: ' + details.reason));
    });
  });
  contents.on('console-message', ({ level, message, sourceId, lineNumber }) => {
    messages.push({ level, message, sourceId, lineNumber });
  });
  contents.on('preload-error', (_event, file, error) => {
    messages.push({ level: 'error', message: `Preload failed (${file}): ${error.stack}` });
  });
  const remoteRequests = [];
  const exceptions = [];
  const debuggerApi = contents.debugger;
  debuggerApi.on('message', (_event, method, params) => {
    if (method === 'Runtime.exceptionThrown') {
      exceptions.push(params.exceptionDetails);
      console.error('Desktop renderer exception', params.exceptionDetails.exception?.description || params.exceptionDetails.text);
    }
    if (method === 'Network.requestWillBeSent' && /^https?:/.test(params.request.url)) {
      remoteRequests.push(params.request.url);
    }
  });
  const evaluate = expression => contents.executeJavaScript(expression);
  // The compositor owns native window bounds. Control the renderer viewport for layout checks.
  const resize = (width, height) => debuggerApi.sendCommand('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 0, mobile: false
  });
  try {
    await Promise.race([rendererGone, (async () => {
      const loading = load();
      debuggerApi.attach('1.3');
      await Promise.all([loading, debuggerApi.sendCommand('Network.enable'), debuggerApi.sendCommand('Runtime.enable')]);
      await checkInterface(window, evaluate, resize, run, remoteRequests, source, setPicker, setConfirm, setDispatch);
    })()]);
    assert.deepEqual(await tree(source).catch(error => { if (error.code !== 'ENOENT') throw error; }), before);
    // The hostile chapter fixture deliberately includes an inline onerror handler.
    const unexpectedErrors = messages.filter(({ level, sourceId, message }) =>
      level === 'error' && !(sourceId === 'codex://app/prose.js' &&
        message.startsWith('Executing inline event handler violates the following Content Security Policy directive')));
    assert.deepEqual(unexpectedErrors, []);
    assert.deepEqual(exceptions, []);
  } catch (error) {
    const observed = rendererExit || await Promise.resolve().then(() => evaluate(`({
      url: location.href,
      readyState: document.readyState,
      heading: document.querySelector('.codex-book-title, h1')?.textContent,
      language: document.documentElement.lang,
      viewport: { width: innerWidth, height: innerHeight, visibility: document.visibilityState },
      comparison: document.querySelector('.parallel-ruler') && {
        width: document.querySelector('.parallel-ruler').clientWidth,
        range: document.querySelector('.parallel-ruler').getAttribute('aria-label'),
        markers: [...document.querySelectorAll('.parallel-marker')].map(marker => marker.dataset.precision)
      },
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
    })`)).catch(error => ({ unavailable: error.message }));
    throw new Error(`${error.message}\nObserved desktop state:\n` +
      JSON.stringify({ observed, messages, exceptions, remoteRequests }, null, 2), { cause: error });
  } finally {
    if (!contents.isDestroyed() && debuggerApi.isAttached()) debuggerApi.detach();
  }
}

async function checkInterface(window, evaluate, resize, run, remoteRequests, source, setPicker, setConfirm, setDispatch) {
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

  const settingsMenuPath = () => {
    const sv = Menu.getApplicationMenu().items.some(item => item.label === 'Visa');
    if (process.platform === 'darwin') return ['NEO Codex', sv ? 'Inställningar' : 'Settings'];
    return [sv ? 'Redigera' : 'Edit', sv ? 'Inställningar' : 'Settings'];
  };
  async function openAppSettingsModal() {
    menu(...settingsMenuPath());
    await until("document.querySelector('.settings-modal')");
  }
  async function closeSettingsModal() {
    await evaluate("document.querySelector('.settings-modal .codex-modal-actions button:last-child').click()");
    await until("!document.querySelector('.settings-modal')");
  }
  async function setTheme(theme, manuscript) {
    await openAppSettingsModal();
    const sv = await evaluate("document.querySelector('.settings-modal')?.lang === 'sv'");
    const appLabels = {
      System: 'System',
      Dark: sv ? 'Mörkt' : 'Dark',
      Light: sv ? 'Ljust' : 'Light'
    };
    const msLabels = {
      Follow: sv ? 'Följ applikationstemat' : 'Follow application theme',
      Paper: sv ? 'Papper' : 'Paper'
    };
    let effectiveApp = theme;
    let effectiveMs = manuscript;
    if (theme === 'Paper') {
      effectiveApp = 'Dark';
      effectiveMs ??= 'Paper';
    } else if (theme === 'Night') {
      effectiveApp = 'Dark';
      effectiveMs ??= 'Follow';
    }
    const appLabel = appLabels[effectiveApp] || effectiveApp;
    await click(appLabel);
    await until(`[...document.querySelectorAll('.settings-modal .settings-seg-btn')].find(b => b.textContent === ${JSON.stringify(appLabel)})?.getAttribute('aria-pressed') === 'true'`);
    if (effectiveMs) {
      const msLabel = msLabels[effectiveMs] || effectiveMs;
      await click(msLabel);
      await until(`[...document.querySelectorAll('.settings-modal .settings-seg-btn')].find(b => b.textContent === ${JSON.stringify(msLabel)})?.getAttribute('aria-pressed') === 'true'`);
    }
    await closeSettingsModal();
  }
  async function setAppLanguage(targetLang) {
    await openAppSettingsModal();
    await click(targetLang === 'sv' ? 'Svenska' : 'English');
    await until(`document.querySelector('.settings-modal')?.lang === ${JSON.stringify(targetLang)}`);
    await closeSettingsModal();
  }
  async function setLanguage(targetLang) {
    if (await evaluate("Boolean(document.getElementById('codex-settings-btn')) && !document.getElementById('bookshelf-view').inert")) {
      await evaluate("document.getElementById('codex-settings-btn').click()");
      await until("document.querySelector('.settings-modal')");
      await click(targetLang === 'sv' ? 'Svenska' : 'English');
      await until(`document.documentElement.lang === ${JSON.stringify(targetLang)}`);
      await closeSettingsModal();
    } else {
      await setAppLanguage(targetLang);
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
    assert.deepEqual(JSON.parse(await readFile(settings, 'utf8')),
      { version: 1, paths: {}, theme: 'system', manuscriptAppearance: 'follow' });
    assert.deepEqual(remoteRequests, []);
    return;
  }
  const story = 'Natt över sjön';
  const openStory = async () => {
    await clickAria(story);
    await until("document.querySelector('.codex-tab')");
  };
  if (scenario.startsWith('entity-associations')) {
    await clickAria('Association story');
    await click('Characters');
    const chips = () => evaluate("[...document.querySelectorAll('.book-chip > span')].map(chip => chip.textContent).sort()");
    const setName = name => evaluate(`{
      const input = document.querySelector('.entry-name-input');
      input.value = ${JSON.stringify(name)};
      input.dispatchEvent(new Event('input'));
    }`);
    const selected = name => until(`document.querySelector('.entity-list-item[aria-current=true] .entity-list-name')?.textContent === ${JSON.stringify(name)}`);
    const { books } = await run('records');
    const name = 'Standalone by choice';
    await click('Existing character');
    await selected('Existing character');
    assert.deepEqual(await chips(), []);
    if (scenario === 'entity-associations') {
      assert.deepEqual(books.map(book => book.folderId), ['book-night']);
      await clickAria('New character');
      assert.deepEqual(await chips(), ['Natt över sjön']);
      await setName(name);
      await clickAria('Remove book association: Natt över sjön');
      await until("[...document.querySelectorAll('.section-empty')].some(item => item.textContent === 'No books associated.')");
      assert.deepEqual((await run('records')).entities.map(entity => entity.name), ['Existing character']);
      await click('Save');
      await selected(name);
      assert.deepEqual((await run('records')).entities.find(entity => entity.name === name).bookIds, []);
    } else {
      await click(name);
      await selected(name);
      assert.deepEqual(await chips(), []);
      assert.deepEqual(books.map(book => book.folderId).sort(), ['book-night', 'book-side']);
      assert.equal(books.find(book => book.folderId === 'book-side').mapped, false);
      await click('Objects');
      await clickAria('New object');
      assert.deepEqual(await chips(), ['Natt över sjön', 'Side Book · Source unavailable']);
      await setName('Signal lamp');
      await click('Save');
      await selected('Signal lamp');
      assert.deepEqual((await run('records')).entities.find(entity => entity.name === 'Signal lamp').bookIds,
        books.map(book => book.id).sort());

      await click('Timeline');
      await click('+ Add event');
      await evaluate(`{
        const input = document.querySelector('.timeline-quick-title');
        input.value = 'Light the lamp';
        input.dispatchEvent(new Event('input'));
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      }`);
      await until("document.querySelector('.story-panel')?.textContent.includes('Added “Light the lamp”')");
      const event = (await run('records')).entities.find(entity => entity.name === 'Light the lamp');
      assert.deepEqual(event.bookIds, []);
      assert.deepEqual(event.manuscriptIds, []);
    }
    assert.deepEqual(remoteRequests, []);
    return;
  }
  if (scenario.startsWith('phase9-')) {
    await checkSettings({ scenario, evaluate, until, click, clickAria, menu, run, window, resize, setPicker, setDispatch });
    assert.deepEqual(remoteRequests, []);
    return;
  }
  if (scenario.startsWith('phase8-')) {
    await checkImages({ scenario, evaluate, until, click, clickAria, menu, setTheme, setLanguage, setAppLanguage, run, window, resize, setPicker });
    assert.deepEqual(remoteRequests, []);
    return;
  }
  if (scenario.startsWith('documentation-')) {
    await checkDocumentation({ scenario, evaluate, until, click, clickAria, menu, setTheme, setLanguage, run, window, resize });
    assert.deepEqual(remoteRequests, []);
    return;
  }
  if (scenario.startsWith('shutdown-')) {
    await checkShutdown({ scenario, evaluate, until, click, clickAria, run, window, setDispatch });
    assert.deepEqual(remoteRequests, []);
    return;
  }
  if (scenario.startsWith('phase91-timelines')) {
    await checkTimelineRefinements({ scenario, evaluate, until, click, clickAria, run, window, resize, setTheme, setDispatch });
    assert.deepEqual(remoteRequests, []);
    return;
  }
  if (scenario.startsWith('phase7-')) {
    await checkTimelines({ scenario, evaluate, until, click, clickAria, menu, setTheme, setLanguage, setAppLanguage, run, window, resize, setDispatch });
    assert.deepEqual(remoteRequests, []);
    return;
  }
  if (scenario.startsWith('preferences-')) {
    await checkPreferences({ scenario, evaluate, until, click, clickAria, run });
    assert.deepEqual(remoteRequests, []);
    return;
  }
  if (scenario.startsWith('relationship-overview')) {
    await checkRelationshipOverview({ scenario, evaluate, until, click, clickAria, menu, setTheme, setLanguage, setAppLanguage, run, window, resize, setDispatch });
    assert.deepEqual(remoteRequests, []);
    return;
  }
  if (scenario === 'relationship-map') {
    await checkRelationshipMap({ evaluate, until, click, clickAria, menu, setTheme, setLanguage, run,
      command: (method, params) => window.webContents.debugger.sendCommand(method, params),
      resize });
    assert.deepEqual(remoteRequests, []);
    return;
  }
  if (scenario === 'standalone') {
    await until("document.querySelector('.setup .location')");
    if (await evaluate("document.documentElement.lang === 'sv'")) await setAppLanguage('en');
    await click('Use this location');
    await clickAria('New Codex');
    await evaluate(`const name = document.querySelector('.codex-modal input');
      name.value = 'Before a manuscript'; name.dispatchEvent(new Event('input'))`);
    await click('Save');
    for (const [tab, type] of [['Characters', 'character'], ['Locations', 'location'], ['Objects', 'object']]) {
      await click(tab);
      await clickAria('New ' + type);
      assert.equal(await evaluate("document.querySelector('.book-chip')"), null);
      const name = JSON.stringify('Standalone ' + type);
      await evaluate(`{
        const input = document.querySelector('.entry-name-input');
        input.value = ${name};
        input.dispatchEvent(new Event('input'));
      }`);
      await click('Save');
      await until(`document.querySelector('.entity-list-name')?.textContent === ${name}`);
      assert.deepEqual((await run('records')).entities.find(entity => entity.type === type).bookIds, []);
    }
    await click('Books');
    await until("document.querySelector('.codex-books')?.textContent.includes('Connect a NEO Library')");
    assert.deepEqual((await run('records')).books, []);
    assert.deepEqual(remoteRequests, []);
    return;
  }
  if (scenario === 'isolation') {
    await until("document.querySelector('.codex-cover .tile')");
    if (await evaluate("document.documentElement.lang === 'sv'")) await setAppLanguage('en');
    await openStory();
    if (await evaluate("document.documentElement.lang === 'sv'")) await setLanguage('en');
    await click('Characters');
    const first = await run('records');
    const foreign = first.entities.find(entity => entity.type === 'character');
    const foreignBook = first.books.find(book => book.folderId === 'book-night');
    await click('Nils Eriksson');
    await until("document.querySelector('.mentions-toggle')?.textContent.includes('1')");
    await click('Books');
    await until("document.querySelectorAll('.codex-books .book-card').length === 3");
    await evaluate(`[...document.querySelectorAll('.codex-books .book-card')]
      .find(card => card.querySelector('.tile').getAttribute('aria-label') === 'Natt över sjön')
      .querySelector('.card-menu-btn').click()`);
    await until("document.querySelector('.pop-menu')");
    await click('Remove book from Codex');
    await until("document.querySelector('.codex-modal .btn-danger')");
    await evaluate("document.querySelector('.codex-modal .btn-danger').click()");
    await until("document.querySelectorAll('.codex-books .book-card').length === 2");
    await click('Characters');
    await click('Nils Eriksson');
    await until("document.querySelector('.mentions-summary')?.textContent === 'No mentions found.'");
    await click('Timeline');
    await until("document.querySelector('.story-filters')");
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('[data-story-filter=books] label')]
      .some(label => label.textContent.includes('Natt över sjön'))`), false);
    await click('Books');
    await click('+ Associate books');
    await until("document.querySelectorAll('.codex-books .book-card').length === 3");
    await evaluate(`[...document.querySelectorAll('.codex-books .book-card')]
      .find(card => card.querySelector('.tile').getAttribute('aria-label') === 'Natt över sjön')
      .querySelector('button').click()`);
    await until("document.querySelectorAll('.codex-books .book-card').length === 3 && !document.querySelector('.codex-books .book-card button')");
    await click('Back to Books');
    assert.ok((await run('records')).books.some(book => book.id === foreignBook.id));
    await click('⇤ Bookshelf');
    await clickAria('New Codex');
    await evaluate(`const name = document.querySelector('.codex-modal input');
      name.value = 'Separate story'; name.dispatchEvent(new Event('input'))`);
    await click('Save');
    await until("document.querySelector('.codex-book-title')?.textContent === 'Separate story' && document.querySelector('.codex-sidebar')");
    const second = await run('records');
    assert.deepEqual([second.entities, second.categories, second.relationships, second.books], [[], [], [], []]);
    const reject = async (method, args, code) => {
      const result = await evaluate(`window.codex[${JSON.stringify(method)}](...${JSON.stringify(args)})`);
      assert.equal(result.error, code);
    };
    const fields = { type: 'character', name: 'Unrelated', aliases: [], description: '', bookIds: [] };
    await reject('saveEntity', [first.libraryId, null, null, fields], 'conflict');
    await reject('saveEntity', [second.libraryId, foreign.id, foreign.revision, fields], 'conflict');
    await reject('saveEntity', [second.libraryId, null, null, { ...fields, bookIds: [foreignBook.id] }], 'recordReference');
    await reject('boundBook', [second.libraryId, foreignBook.id], 'missing');
    await click('Timeline');
    await until("document.querySelector('.story-filters')");
    assert.deepEqual(await evaluate("[...document.querySelectorAll('[data-story-filter=books] label')].map(el => el.textContent)"), []);
    await click('Books');
    await click('+ Associate books');
    await until("document.querySelector('.codex-books')?.textContent.includes('Associated with Natt över sjön')");
    await reject('addBook', ['book-night'], 'bookMembership');
    await click('Back to Books');
    await until("document.querySelector('.codex-books')?.textContent.includes('has no associated books')");
    assert.deepEqual(remoteRequests, []);
    return;
  }
  if (scenario === 'migration') {
    const portable = process.env.NEO_CODEX_TEST_LEGACY;
    const metadata = path.join(portable, 'library.json');
    const before = await readFile(metadata);
    await click('New Codex');
    await until("document.querySelectorAll('.codex-migration input').length === 2");
    await evaluate(`const names = document.querySelectorAll('.codex-migration input');
      names[0].value = 'First story';
      names[1].value = 'Second story';
      names[1].dispatchEvent(new Event('change'));
      for (const select of document.querySelectorAll('.codex-migration select')) {
        const label = select.getAttribute('aria-label');
        if (label.startsWith('Preserved character') || /^Book A · /.test(label)) select.value = '0';
        else if (/^Book B · /.test(label)) select.value = '1';
        else continue;
        select.dispatchEvent(new Event('change'));
      }`);
    await click('Migrate library');
    await until("document.querySelector('.codex-modal .btn-gold')");
    await evaluate("document.querySelector('.codex-modal .btn-gold').click()");
    await until("document.querySelector('.codex-migration [role=alert]').textContent.includes('both endpoints')");
    assert.match(await evaluate("document.querySelector('.codex-migration [role=alert]').textContent"), /Book [AB] character/u);
    assert.deepEqual(await readFile(metadata), before);
    assert.equal(await evaluate("document.querySelectorAll('.codex-migration input')[1].value"), 'Second story');
    await click('Use one Codex');
    await evaluate("document.querySelector('.codex-migration input').value = 'Recovered story'");
    await click('Migrate library');
    await until("document.querySelector('.codex-modal')");
    await click('Cancel');
    assert.deepEqual(await readFile(metadata), before);
    await click('Migrate library');
    await until("document.querySelector('.codex-modal .btn-gold')");
    await evaluate("document.querySelector('.codex-modal .btn-gold').click()");
    await until("document.querySelector('.codex-migration p')?.textContent.includes('format 3') && document.querySelector('.codex-migration .btn-gold')");
    const flat = await readFile(metadata);
    assert.equal(JSON.parse(flat).version, 2);
    await click('Migrate library');
    await until("document.querySelector('.codex-modal .btn-gold')");
    await click('Cancel');
    assert.deepEqual(await readFile(metadata), flat);
    await click('Migrate library');
    await until("document.querySelector('.codex-modal .btn-gold')");
    await evaluate("document.querySelector('.codex-modal .btn-gold').click()");
    await until("document.querySelector('.codex-cover .tile')");
    assert.deepEqual(await readFile(path.join(portable, 'library.before-codices.json')), before);
    await openAppSettingsModal();
    assert.ok((await evaluate("[...document.querySelectorAll('.settings-modal .settings-path')].map(p => p.textContent)"))
      .includes(await realpath(process.env.NEO_CODEX_TEST_PROFILE)));
    await closeSettingsModal();
    await clickAria('Recovered story');
    await click('Preserved character');
    assert.deepEqual((await run('records')).entities.find(entity => entity.name === 'Preserved character').aliases, ['Original']);
    await click('⇤ Bookshelf');
    await clickAria('Actions for Recovered story');
    await until("document.querySelector('.pop-menu')");
    await click('Codex settings');
    await until("document.querySelector('.settings-modal')");
    await evaluate(`const name = document.querySelector('.settings-modal input[type="text"]');
      name.value = 'Renamed story'; name.dispatchEvent(new Event('input'))`);
    await click('Save');
    await until("document.querySelector('.codex-cover .tile')?.getAttribute('aria-label') === 'Renamed story'");
    await closeSettingsModal();
    await clickAria('Actions for Renamed story');
    await until("document.querySelector('.pop-menu')");
    await click('Delete');
    await click('Cancel');
    assert.equal((await run('shelf')).stories[0].title, 'Renamed story');
    await clickAria('Actions for Renamed story');
    await until("document.querySelector('.pop-menu')");
    await click('Delete');
    await until("document.querySelector('.codex-modal .btn-danger')");
    await evaluate("document.querySelector('.codex-modal .btn-danger').click()");
    await until("!document.querySelector('.codex-cover')");
    assert.deepEqual(remoteRequests, []);
    return;
  }
  if (scenario === 'phase3-moved') {
    await openStory();
    await checkPhase3Moved({ evaluate, run });
    assert.deepEqual(remoteRequests, []);
    return;
  }
  if (scenario === 'phase3-promotion') {
    await openStory();
    const portable = path.join(path.dirname(source), 'NEO Codex Library');
    const before = await tree(portable);
    const { libraryId, manuscript, entities } = await run('records');
    const original = manuscript.find(record => record.target.chapterId === 'ch-b' && record.target.scene?.fingerprint);
    const event = entities.find(item => item.name === 'On the pier');
    assert.ok(event.manuscriptIds.includes(original.id));
    await click('Books');
    await clickAria(story);
    const row = "[...document.querySelectorAll('.story-chapter')].find(item => item.textContent.includes('Nils Eriksson returned'))";
    await until(row);
    await evaluate(`(${row}).open = true`);
    await click('Use persistent scene ID');
    await click('Cancel');
    assert.deepEqual(await tree(portable), before);

    await click('Use persistent scene ID');
    const moment = { ...original.moment, time: '12:34' };
    await run('changeRecord', libraryId, 'manuscript', original.id, original.revision, { target: original.target, moment });
    await click('Save');
    await until("document.querySelector('.story-form-error')?.textContent.includes('changed during this operation')");
    await click('Cancel');
    menu('View', 'Refresh');
    await until(`(${row})?.textContent.includes('12:34')`);
    await click('Use persistent scene ID');
    await click('Save');
    await until("!document.querySelector('.codex-modal') && !document.querySelector('[data-story-focus^=persistent]')");
    const updated = await run('records');
    const promoted = updated.manuscript.find(record => record.id === original.id);
    assert.deepEqual(promoted.target, { ...original.target, scene: { sectionId: 'sec-new' } });
    assert.deepEqual(promoted.moment, moment);
    assert.deepEqual(updated.entities.find(item => item.id === event.id), event);
    assert.deepEqual(remoteRequests, []);
    return;
  }
  if (scenario === 'phase3') {
    await until("document.querySelector('.codex-cover .tile')");
    await checkPhase3({ evaluate, until, click, clickAria, menu, setTheme, setLanguage, setAppLanguage, run, resize });
    assert.deepEqual(remoteRequests, []);
    return;
  }
  if (scenario === 'phase2-finalization') {
    await until("document.querySelector('.codex-cover .tile')");
    await checkFinalization({ evaluate, until, click, clickAria, menu, setTheme, setLanguage, setAppLanguage, run, setDispatch,
      command: (method, params) => window.webContents.debugger.sendCommand(method, params),
      portable: path.join(path.dirname(source), 'NEO Codex Library') });
    assert.deepEqual(remoteRequests, []);
    return;
  }
  if (scenario === 'phase2' || scenario === 'phase2-returning') {
    await until("document.querySelector('.codex-cover .tile')");
    await checkWorkspace({ evaluate, until, click, clickAria, menu, setTheme, setLanguage, setAppLanguage, run, returning: scenario === 'phase2-returning' });
    assert.deepEqual(remoteRequests, []);
    return;
  }
  const custom = process.env.NEO_CODEX_TEST_CUSTOM;
  const portable = scenario === 'custom' ? custom : path.join(path.dirname(source), 'NEO Codex Library');
  if (scenario !== 'returning') {
    await until("document.querySelector('.setup h1')");
    if (await evaluate("document.documentElement.lang === 'sv'")) await setAppLanguage('en');
    await until("document.documentElement.lang === 'en'");
    assert.equal(await evaluate("document.querySelector('.setup .location').textContent"),
      path.join(path.dirname(source), 'NEO Codex Library'));
    if (scenario === 'first') {
      await click('Use this location');
      await clickAria('New Codex');
      await evaluate(`const name = document.querySelector('.codex-modal input');
        name.value = ${JSON.stringify(story)}; name.dispatchEvent(new Event('input'))`);
      await click('Save');
      await until("document.querySelector('.codex-sidebar')");
    } else {
      const shown = [];
      const picks = [undefined, source, custom];
      setPicker(async options => {
        shown.push(options);
        const location = picks.shift();
        return { canceled: !location, filePaths: location ? [location] : [] };
      });
      await click('Choose another folder…');
      await click('Choose another folder…');
      await until("document.getElementById('status').textContent && !document.querySelector('.setup button').disabled");
      const spoof = path.join(path.dirname(custom), 'Unpicked Codex Library');
      assert.equal((await evaluate(`window.codex.chooseCodex(${JSON.stringify(spoof)})`)).value.hasCodex, true);
      await assert.rejects(readdir(spoof), { code: 'ENOENT' });
      assert.deepEqual(shown.map(options => options.defaultPath), Array(3)
        .fill(path.join(path.dirname(source), 'NEO Codex Library')));
      menu('View', 'Refresh');
      await openStory();
      if (await evaluate("document.documentElement.lang === 'sv'")) await setLanguage('en');
    }
  } else {
    await until("document.querySelector('.codex-cover .tile')");
    assert.equal(await evaluate("Boolean(document.querySelector('.setup'))"), false);
    assert.equal(await evaluate("document.documentElement.lang"), 'sv');
    assert.equal(await evaluate("getComputedStyle(document.body).backgroundColor"), 'rgb(239, 237, 232)');
    await setAppLanguage('en');
    await until("document.documentElement.lang === 'en'");
    await openStory();
    if (await evaluate("document.documentElement.lang === 'sv'")) await setLanguage('en');
  }

  await click('Books');
  setPicker(async () => ({ canceled: false, filePaths: [source] }));
  if (scenario === 'custom') {
    await openAppSettingsModal();
    await click('Locate…');
    await until("document.querySelectorAll('.codex-modal').length === 2");
    await evaluate("document.querySelectorAll('.codex-modal')[1].querySelector('.btn-gold').click()");
    await until("document.querySelector('.codex-books canvas')");
    await closeSettingsModal();
  } else if (scenario !== 'returning') {
    await click('Open NEO Library…');
    await until("document.querySelector('.codex-books')?.textContent.includes('Associate books')");
  }
  if (scenario === 'first') {
    await click('+ Associate books');
    await until("document.querySelectorAll('.book-card').length === 3");
    for (const title of [story, 'The Forest', 'Unshelved']) {
      const associate = `[...document.querySelectorAll('.book-card')].find(card => card.querySelector('.tile').getAttribute('aria-label') === ${JSON.stringify(title)})?.querySelector('button')`;
      await until(`(${associate})?.disabled === false`);
      await evaluate(`(${associate}).click()`);
      await until(`[...document.querySelectorAll('.book-card')].some(card => card.querySelector('.tile').getAttribute('aria-label') === ${JSON.stringify(title)} && card.textContent.includes('Associated with this Codex'))`);
    }
    await click('Back to Books');
  }
  await until("document.querySelectorAll('.book-card').length === 3 && Array.from(document.images).filter(img => img.naturalWidth).length === 1 && document.querySelectorAll('canvas').length === 2");
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('.shelf')].map(section => [
    section.querySelector('.shelf-label').textContent,
    [...section.querySelectorAll('.tile')].map(tile => tile.getAttribute('aria-label'))
  ])`), [['Sjöar', ['Natt över sjön']], ['Forest', ['The Forest']], ['Unshelved', ['Unshelved']]]);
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

  await click('Characters');
  await until("document.querySelector('.codex-sidebar')");
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.codex-tab')].map(tab => tab.textContent)"),
    ['Characters', 'Locations', 'Objects', 'Events', 'Relationships', 'Timeline', 'Documentation', 'Books']);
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

  await setTheme('Dark', 'Follow');
  await until("document.body.classList.contains('manuscript-dark') && !document.querySelector('.codex-tab')?.disabled");
  await setTheme('Light', 'Follow');
  await until("getComputedStyle(document.body).backgroundColor === 'rgb(239, 237, 232)' && !document.querySelector('.codex-tab')?.disabled");
  await setAppLanguage('sv');
  await setLanguage('sv');
  await until("document.documentElement.lang === 'sv' && document.querySelector('.codex-tab').textContent === 'Karaktärer'");
  assert.equal((await run('shelf')).language, 'sv');
  await openAppSettingsModal();
  await closeSettingsModal();
  const profile = await realpath(process.env.NEO_CODEX_TEST_PROFILE);
  assert.equal(app.getName(), 'NEO Codex');
  assert.equal(app.getPath('userData'), profile);
  assert.equal(app.getPath('sessionData'), path.join(profile, 'runtime'));
  assert.equal(app.getPath('logs'), path.join(profile, 'logs'));
  const settings = JSON.parse(await readFile(path.join(profile, 'settings.json'), 'utf8'));
  assert.equal(settings.codex, portable);
  assert.deepEqual((await readdir(portable)).sort(), ['.gitattributes', '.gitignore', 'books', 'codices', 'library.json']);
}

async function checkWorkspace({ evaluate, until, click, clickAria, menu, setTheme, setLanguage, setAppLanguage, run, returning }) {
  if (await evaluate("document.documentElement.lang === 'sv'")) {
    await setAppLanguage('en');
    await until("document.documentElement.lang === 'en'");
  }
  const open = async title => {
    await until(`document.querySelector('.tile[aria-label="${title}"]')`);
    await evaluate(`document.querySelector('.tile[aria-label="${title}"]').click()`);
    await until("document.querySelector('.codex-tab')");
    if (await evaluate("document.documentElement.lang === 'sv'")) await setLanguage('en');
    await click('Characters');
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
  const chips = () => evaluate("[...document.querySelectorAll('.book-chip > span')].map(chip => chip.textContent).sort()");
  const defaultBooks = ['Natt över sjön', 'The Forest', 'Unshelved'];
  const unlink = title => clickAria('Remove book association: ' + title);
  const link = async title => {
    await click('+ Link book');
    await until("document.querySelector('.pop-menu')");
    await click(title);
    await until(`[...document.querySelectorAll('.book-chip')].some(chip => chip.textContent.includes(${JSON.stringify(title)}))`);
  };
  const expandMentions = async bookTitle => {
    await until("document.querySelector('.mentions-toggle') && !document.querySelector('.mentions-toggle').textContent.includes('Looking for mentions') && !document.querySelector('.mentions-toggle').disabled");
    if (await evaluate("document.querySelector('.mentions-toggle').getAttribute('aria-expanded') === 'false'")) {
      assert.equal(await evaluate("document.querySelector('.occurrence-list')"), null);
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
    const sceneButtons = await evaluate(`${bookScope}.querySelectorAll('.mention-scene-toggle').length`);
    for (let index = 0; index < sceneButtons; index++) {
      await evaluate(`(() => {
        const scene = ${bookScope}.querySelectorAll('.mention-scene-toggle')[${index}];
        if (scene.getAttribute('aria-expanded') === 'false') {
          if (scene.closest('.mention-scene').querySelector('.occurrence-list')) throw new Error('Collapsed mentions are visible');
          scene.click();
        }
      })()`);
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
    const { books, entities, categories, relationships } = await run('records');
    assert.equal(entities.length, 4);
    assert.deepEqual(await chips(), ['Natt över sjön']);
    assert.deepEqual(entities.find(item => item.type === 'character').bookIds,
      [books.find(book => book.folderId === 'book-night').id]);
    assert.deepEqual(categories.map(item => item.name), ['Sites']);
    assert.equal(relationships.length, 2);
    await click('Locations');
    await selectedName('North Harbour');
    assert.equal(await evaluate("document.querySelector('.entry-description').value"), 'Lights on the pier.');
    await until("document.querySelector('.occurrence-excerpt mark')");
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.occurrence-excerpt mark')].map(el => el.textContent)"),
      ['North Harbour', 'North Harbour’s']);
    const location = entities.find(item => item.type === 'location');
    assert.deepEqual(await chips(), ['Natt över sjön', 'The Forest']);
    assert.deepEqual(location.bookIds,
      books.filter(book => book.folderId !== 'book-unshelved').map(book => book.id).sort());
    assert.deepEqual(location.aliases, ['Old Port']);
    await click('View map');
    await until("document.querySelector('.relationship-map-center')?.textContent.includes('North Harbour')");
    await until("document.querySelector('.relationship-map-neighbor button')");
    await clickAria('Close');
    await selectedName('North Harbour');
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.occurrence-excerpt mark')].map(el => el.textContent)"),
      ['North Harbour', 'North Harbour’s']);
    await setLanguage('sv');
    await until("document.documentElement.lang === 'sv' && document.querySelector('.codex-tab[aria-selected=true]').textContent === 'Platser'");
    await clickAria('Ny plats');
    await until("document.querySelector('.entry-name-input')?.placeholder === 'Platsens namn'");
    return;
  }

  // Empty workspace state
  await until("document.querySelector('.entity-list-empty') && document.querySelector('.detail-empty')");

  // Create character with inline aliases and description
  await clickAria('New character');
  assert.equal(await evaluate("document.activeElement === document.querySelector('.entry-name-input')"), true);
  assert.deepEqual(await chips(), defaultBooks);
  await setInput('.entry-name-input', 'Åsa Öberg');
  await addAlias('Ms. Lake');
  await addAlias('Footnote');
  await addAlias('Unwritten');
  await addAlias('Placeholder');
  await setInput('.entry-description', 'Bär en blå anteckningsbok.');
  await unlink('The Forest');
  await unlink('Unshelved');
  await until("document.querySelectorAll('.book-chip').length === 1");
  assert.deepEqual((await run('records')).entities, []);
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
  assert.equal(await evaluate("document.activeElement !== document.querySelector('.entry-name-input')"), true);

  // Create location & test inline autosave editing
  await click('Locations');
  await clickAria('New location');
  assert.equal(await evaluate("document.activeElement === document.querySelector('.entry-name-input')"), true);
  assert.equal(await evaluate("document.querySelector('.category-input')"), null);
  assert.deepEqual(await chips(), defaultBooks);
  await unlink('The Forest');
  await unlink('Unshelved');
  await setInput('.entry-name-input', 'North Harbor');
  await addAlias('Old Port');
  await click('Save');
  await selectedName('North Harbor');
  assert.equal(await evaluate("document.activeElement !== document.querySelector('.entry-name-input')"), true);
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
  await link('The Forest');

  // Objects: inline category creation during object creation while preserving unsaved object fields
  await click('Objects');
  await clickAria('New object');
  assert.equal(await evaluate("document.activeElement === document.querySelector('.entry-name-input')"), true);
  assert.deepEqual(await chips(), defaultBooks);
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
  assert.deepEqual(await chips(), defaultBooks);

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
  assert.equal(await evaluate("document.activeElement !== document.querySelector('.entry-name-input')"), true);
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
  await evaluate("document.querySelector('.relation-row .relation-target').click()");
  await selectedName('Åsa Öberg');
  assert.equal(await evaluate("document.activeElement !== document.querySelector('.entry-name-input')"), true);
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

  // Search the Codex and associate the same record with a second member book.
  await click('Characters');
  await setInput('.sidebar-search', 'MS. LAKE');
  await click('Åsa Öberg');
  await selectedName('Åsa Öberg');
  await link('The Forest');
  assert.deepEqual(await expandMentions('The Forest'), ['MS. LAKE']);
  const english = await evaluate("[...document.querySelectorAll('.occurrence')].find(o => o.textContent.includes('MS. LAKE')).textContent");
  assert.match(english, /MS\. LAKE/u);
  await evaluate("[...document.querySelectorAll('.occurrence')].find(o => o.textContent.includes('MS. LAKE')).click()");
  await until("document.querySelector('.passage-match')?.textContent === 'MS. LAKE'");
  await click('⇤ Back to Codex');
  await selectedName('Åsa Öberg');

  // Remove book association via contextual chip button
  await evaluate("[...document.querySelectorAll('.book-chip')].find(c => c.textContent.includes('The Forest')).querySelector('.chip-remove').click()");
  await until("document.querySelectorAll('.book-chip').length === 1");
  const recordsAfter = await run('records');
  const asa = recordsAfter.entities.find(item => item.type === 'character');
  assert.equal(asa.bookIds.length, 1);
  assert.equal(recordsAfter.entities.length, 4);

  // Verify all combinations of application theme and manuscript appearance
  for (const [appTheme, manuscriptAppearance, classes, wsRgb, paperRgb] of [
    ['Dark', 'Paper', 'body:not(.light, .manuscript-dark)', '25, 25, 25', '251, 250, 247'],
    ['Dark', 'Follow', 'body.manuscript-dark:not(.light)', '25, 25, 25', '35, 34, 33'],
    ['Light', 'Follow', 'body.light:not(.manuscript-dark)', '239, 237, 232', '251, 250, 247'],
    ['Light', 'Paper', 'body.light:not(.manuscript-dark)', '239, 237, 232', '251, 250, 247']
  ]) {
    await setTheme(appTheme, manuscriptAppearance);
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
      if (!await evaluate("document.querySelector('.mention-scene-toggle')")) {
        await evaluate("document.querySelector('.mention-chapter-toggle').click()");
      }
      await until("document.querySelector('.mention-scene-toggle')");
      const closed = "document.querySelector('.mention-scene-toggle[aria-expanded=false]')";
      await evaluate(closed + "?.click()");
      await until("document.querySelector('.occurrence')");
    }
    await evaluate("document.querySelector('.occurrence').click()");
    await until(`getComputedStyle(document.querySelector('.manuscript')).backgroundColor === 'rgb(${paperRgb})'`);
    await click('⇤ Back to Codex');
    await selectedName('Åsa Öberg');
  }

  await setLanguage('sv');
  await until("document.documentElement.lang === 'sv' && document.querySelector('.codex-tab').textContent === 'Karaktärer'");
  assert.ok(await evaluate("document.querySelector('.codex-detail').textContent.includes('Kopplade böcker')"));
  await click('Objekt');
  assert.ok(await evaluate("document.querySelector('.filter-trigger').textContent.includes('Alla kategorier')"));
}
