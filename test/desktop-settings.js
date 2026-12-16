import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { savedCodices } from './fixture.js';
import { Menu, nativeTheme } from 'electron';

export async function checkSettings({ scenario, evaluate, until, click, clickAria, menu, run, window, resize, setPicker, setDispatch }) {
  const debug = window.webContents.debugger;
  await debug.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
  const press = async (key, code, windowsVirtualKeyCode, modifiers = 0) => {
    for (const type of ['keyDown', 'keyUp']) {
      await debug.sendCommand('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode, modifiers });
    }
  };
  const profile = process.env.NEO_CODEX_TEST_PROFILE;
  const settingsPath = path.join(profile, 'settings.json');
  const readSettings = async () => JSON.parse(await readFile(settingsPath, 'utf8'));
  const jq = selector => `document.querySelector(${JSON.stringify(selector)})`;
  const readySettings = ".settings-modal [data-settings-focus='choose-codex']:enabled";
  const shot = async file => {
    const directory = process.env.NEO_CODEX_TEST_SCREENSHOTS;
    if (!directory) return;
    await mkdir(directory, { recursive: true });
    const root = path.dirname(profile) + path.sep;
    const displayRoot = '/Example Libraries/';
    const replacePaths = (from, to) => evaluate(`[...document.querySelectorAll('.settings-modal .settings-path')].map(element => {
      if (element.textContent.startsWith(${JSON.stringify(from)})) {
        element.textContent = ${JSON.stringify(to)} + element.textContent.slice(${from.length});
      }
      return element.textContent;
    })`);
    try {
      if (file.startsWith('app-settings-')) {
        const paths = await replacePaths(root, displayRoot);
        assert.ok(paths.includes(displayRoot + 'Phase 9 Codex Library'));
        assert.ok(paths.includes(displayRoot + 'Main Novels'));
      }
      await evaluate('document.fonts.ready.then(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))');
      const capture = await window.webContents.capturePage();
      assert.ok(!capture.isEmpty());
      await writeFile(path.join(directory, 'phase9-' + file + '.png'), capture.toPNG());
    } finally {
      if (file.startsWith('app-settings-')) await replacePaths(displayRoot, root);
    }
  };
  const settingsMenuPath = () => {
    const sv = Menu.getApplicationMenu().items.some(item => item.label === 'Visa');
    if (process.platform === 'darwin') return ['NEO Codex', sv ? 'Inställningar' : 'Settings'];
    return [sv ? 'Redigera' : 'Edit', sv ? 'Inställningar' : 'Settings'];
  };
  const openAppViaMenu = async () => {
    menu(...settingsMenuPath());
    await until(jq('.settings-modal'));
  };
  const closeModal = async () => {
    await press('Escape', 'Escape', 27);
    await until(`!${jq('.settings-modal')}`);
  };

  if (scenario === 'phase9-returning') {
    await until(jq('.codex-tile[aria-label="Copper Coast Revised"]'));
    assert.equal(await evaluate('document.documentElement.lang'), 'sv');
    assert.equal(await evaluate("!document.body.classList.contains('light') && !document.body.classList.contains('manuscript-dark')"), true);
    const saved = await readSettings();
    assert.equal(saved.theme, 'dark');
    assert.equal(saved.manuscriptAppearance, 'paper');
    assert.equal(saved.language, 'sv');

    // Open English Codex while app language is Swedish.
    await clickAria('Copper Coast Revised');
    await until("document.documentElement.lang === 'en' && document.querySelector('#codex-tab-character')?.textContent === 'Characters'");
    await until(`${jq('.codex-book-title')}?.textContent === 'Copper Coast Revised'`);
    await openAppViaMenu();
    assert.equal(await evaluate(`${jq('.settings-modal')}.lang`), 'sv');
    assert.equal(await evaluate(`${jq('.settings-modal h2')}.textContent`), 'Inställningar');
    assert.equal(await evaluate(`[...document.querySelectorAll('.settings-modal .settings-seg-btn')].find(b => b.textContent === 'Mörkt').getAttribute('aria-pressed')`), 'true');
    assert.equal(await evaluate(`[...document.querySelectorAll('.settings-modal .settings-seg-btn')].find(b => b.textContent === 'Papper').getAttribute('aria-pressed')`), 'true');

    // Switch back to System + Follow application theme and verify live OS response after restart.
    await click('System');
    await click('Följ applikationstemat');
    await until(`[...document.querySelectorAll('.settings-modal .settings-seg-btn')].find(b => b.textContent === 'System').getAttribute('aria-pressed') === 'true' &&
      [...document.querySelectorAll('.settings-modal .settings-seg-btn')].find(b => b.textContent === 'Följ applikationstemat').getAttribute('aria-pressed') === 'true'`);
    const prev = nativeTheme.themeSource;
    try {
      nativeTheme.themeSource = 'light';
      await until("document.body.classList.contains('light') && !document.body.classList.contains('manuscript-dark')");
      nativeTheme.themeSource = 'dark';
      await until("!document.body.classList.contains('light') && document.body.classList.contains('manuscript-dark')");
    } finally {
      nativeTheme.themeSource = prev;
    }
    await closeModal();

    // Return to bookshelf -> restores Swedish app language.
    await click('⇤ Bookshelf');
    await until("document.documentElement.lang === 'sv' && document.querySelector('#shelf-settings').textContent.includes('Inställningar')");

    // Open Svensk Kodex -> Swedish; open Legacy Codex -> inherits Swedish app language.
    await clickAria('Svensk Kodex');
    await until("document.documentElement.lang === 'sv' && document.querySelector('#codex-tab-character')?.textContent === 'Karaktärer'");
    await click('⇤ Bokhylla');
    await until(jq('.codex-tile[aria-label="Legacy Codex"]'));
    await clickAria('Legacy Codex');
    await until("document.documentElement.lang === 'sv' && document.querySelector('#codex-tab-character')?.textContent === 'Karaktärer'");
    await click('⇤ Bokhylla');
    await until(jq('.codex-tile[aria-label="Copper Coast Revised"]'));
    await until(`${jq('.codex-tile[aria-label="Copper Coast Revised"]')}?.parentElement.classList.contains('has-custom-cover')`);

    // Apply a Git update while the bookshelf still lists the English Codex and its custom cover.
    const libraryRoot = saved.codex;
    const remote = path.join(path.dirname(profile), 'Phase 9 sync clone');
    const git = (directory, ...args) => execFileSync('git', ['-C', directory, '-c', 'user.name=Codex test',
      '-c', 'user.email=codex@example.invalid', '-c', 'commit.gpgsign=false', ...args]);
    git(libraryRoot, 'init', '-q', '-b', 'main');
    git(libraryRoot, 'add', '.');
    git(libraryRoot, 'commit', '-qm', 'Initial synthetic library');
    git(libraryRoot, 'clone', '-q', libraryRoot, remote);
    const metadata = (await savedCodices(remote)).find(item => item.name === 'Copper Coast Revised');
    const metadataPath = path.join(remote, 'codices', metadata.id, 'codex.json');
    assert.equal(metadata.language, 'en');
    assert.ok(metadata.cover);
    delete metadata.language;
    delete metadata.cover;
    await writeFile(metadataPath, JSON.stringify(metadata, null, 2) + '\n');
    git(remote, 'commit', '-qam', 'Remove explicit language and custom cover');
    git(libraryRoot, 'pull', '-q', '--ff-only', remote, 'main');
    await until(`${jq('.codex-tile[aria-label="Copper Coast Revised"]')}?.parentElement.classList.contains('has-custom-cover')`);

    // Open Application Settings while the unrelated Codex open is still pending.
    const opening = Promise.withResolvers();
    const release = Promise.withResolvers();
    setDispatch(async (name, dispatch) => {
      if (name !== 'openStory') return dispatch();
      opening.resolve();
      await release.promise;
      const result = await dispatch();
      assert.deepEqual(Object.keys(result.codex).sort(), ['id', 'title']);
      return result;
    });
    try {
      await evaluate(`${jq('.codex-tile[aria-label="Copper Coast Revised"]')}.focus()`);
      await clickAria('Copper Coast Revised');
      await opening.promise;
      await openAppViaMenu();
      assert.equal(await evaluate(`${jq(".settings-modal [data-settings-focus='choose-codex']")}.disabled`), true);
      release.resolve();
      await until(jq(readySettings));
      await until("document.documentElement.lang === 'sv' && document.querySelector('#codex-tab-character')?.textContent === 'Karaktärer'");
      assert.ok(Menu.getApplicationMenu().items.some(item => item.label === 'Visa'));
      await click('English');
      await until("document.documentElement.lang === 'en'");
      assert.ok(Menu.getApplicationMenu().items.some(item => item.label === 'View'));
      await click('Svenska');
      await until("document.documentElement.lang === 'sv'");
      assert.ok(Menu.getApplicationMenu().items.some(item => item.label === 'Visa'));
      await closeModal();
      assert.equal(await evaluate('document.activeElement.id'), 'app-settings-btn');
    } finally {
      release.resolve();
      setDispatch(undefined);
    }
    await evaluate("document.getElementById('codex-settings-btn').click()");
    await until(jq(".settings-modal [data-settings-focus='cover-import']"));
    assert.equal(await evaluate(`Boolean(${jq(".settings-modal [data-settings-focus='cover-remove']")})`), false);
    assert.equal(await evaluate(`${jq('.settings-modal .settings-note')}.textContent`),
      'Följer för närvarande programspråket.');
    await closeModal();
    await click('⇤ Bokhylla');
    await until(`${jq('.codex-tile[aria-label="Copper Coast Revised"]')} && !${jq('.codex-tile[aria-label="Copper Coast Revised"]')}.parentElement.classList.contains('has-custom-cover')`);
    return;
  }

  // phase9-settings
  await until(jq('.codex-tile[aria-label="English Codex"]'));
  assert.equal(await evaluate("Boolean(document.getElementById('library-panel'))"), false);

  // Verify native menu structure and absence of obsolete Libraries / View->Theme / View->Language items.
  const topMenus = Menu.getApplicationMenu().items;
  assert.equal(topMenus.find(item => item.label === 'File')?.submenu.items.some(item => item.label === 'Libraries'), false);
  const viewItems = topMenus.find(item => item.label === 'View')?.submenu.items || [];
  assert.equal(viewItems.some(item => item.label === 'Theme' || item.label === 'Interface language'), false);
  if (process.platform === 'darwin') {
    const appMenu = topMenus[0];
    assert.equal(appMenu.label, 'NEO Codex');
    const settingsItem = appMenu.submenu.items.find(item => item.label === 'Settings');
    assert.equal(settingsItem?.accelerator, 'CmdOrCtrl+,');
    assert.equal(topMenus.find(item => item.label === 'Edit')?.submenu.items.some(item => item.label === 'Settings'), false);
  } else {
    const editMenu = topMenus.find(item => item.label === 'Edit');
    assert.equal(editMenu?.submenu.items.find(item => item.label === 'Settings')?.accelerator, 'CmdOrCtrl+,');
  }
  assert.equal(nativeTheme.listenerCount('updated'), 1);

  // Default preferences are System and Follow application theme; test live OS light/dark updates in both Follow and Paper.
  await evaluate("document.getElementById('shelf-settings').focus()");
  await evaluate("document.getElementById('shelf-settings').click()");
  await until(jq('.settings-modal'));
  assert.deepEqual(
    await evaluate("[...document.querySelectorAll('.settings-modal .settings-section-title')].map(el => el.textContent)"),
    ['General', 'Appearance', 'Libraries']
  );
  assert.deepEqual(
    await evaluate("[...document.querySelectorAll('.settings-modal .settings-label')].map(el => el.textContent)"),
    ['Application language', 'Application theme', 'Manuscript appearance', 'Codex Library', 'NEO Libraries']
  );
  assert.equal(await evaluate("[...document.querySelectorAll('.settings-modal .settings-seg-btn')].find(b => b.textContent === 'System').getAttribute('aria-pressed')"), 'true');
  assert.equal(await evaluate("[...document.querySelectorAll('.settings-modal .settings-seg-btn')].find(b => b.textContent === 'Follow application theme').getAttribute('aria-pressed')"), 'true');

  const previousThemeSource = nativeTheme.themeSource;
  try {
    nativeTheme.themeSource = 'dark';
    await until("!document.body.classList.contains('light') && document.body.classList.contains('manuscript-dark') && document.querySelector('.settings-modal').textContent.includes('(Dark)')");
    nativeTheme.themeSource = 'light';
    await until("document.body.classList.contains('light') && !document.body.classList.contains('manuscript-dark') && document.querySelector('.settings-modal').textContent.includes('(Light)')");

    // Switching Manuscript appearance to Paper stays independent of System live tracking.
    await click('Paper');
    await until("[...document.querySelectorAll('.settings-modal .settings-seg-btn')].find(b => b.textContent === 'Paper').getAttribute('aria-pressed') === 'true'");
    assert.equal(await evaluate("[...document.querySelectorAll('.settings-modal .settings-seg-btn')].find(b => b.textContent === 'System').getAttribute('aria-pressed')"), 'true');
    nativeTheme.themeSource = 'dark';
    await until("!document.body.classList.contains('light') && !document.body.classList.contains('manuscript-dark') && document.querySelector('.settings-modal').textContent.includes('(Dark)')");
  } finally {
    nativeTheme.themeSource = previousThemeSource;
  }

  // Test independence and all explicit theme options without leaving Settings.
  await click('Light');
  await until("document.body.classList.contains('light') && !document.body.classList.contains('manuscript-dark')");
  assert.equal(await evaluate("[...document.querySelectorAll('.settings-modal .settings-seg-btn')].find(b => b.textContent === 'Paper').getAttribute('aria-pressed')"), 'true');
  await click('Follow application theme');
  await until("[...document.querySelectorAll('.settings-modal .settings-seg-btn')].find(b => b.textContent === 'Follow application theme').getAttribute('aria-pressed') === 'true'");
  await shot('app-settings-light');

  await click('Dark');
  await until("!document.body.classList.contains('light') && document.body.classList.contains('manuscript-dark')");
  await shot('app-settings-dark');

  await click('Paper');
  await until("!document.body.classList.contains('light') && !document.body.classList.contains('manuscript-dark')");
  await shot('app-settings-paper');

  await click('Follow application theme');
  await until("document.body.classList.contains('manuscript-dark')");
  await click('System');
  await until("[...document.querySelectorAll('.settings-modal .settings-seg-btn')].find(b => b.textContent === 'System').getAttribute('aria-pressed') === 'true'");
  const initialSaved = await readSettings();
  assert.equal(initialSaved.theme, 'system');
  assert.equal(initialSaved.manuscriptAppearance, 'follow');

  // Verify meaningful NEO source names, locations, and error handling for invalid Codex Library choice.
  const modalText = await evaluate(`${jq('.settings-modal')}.textContent`);
  assert.match(modalText, /Main Novels/u);
  assert.match(modalText, /Natt över sjön/u);
  assert.match(modalText, /Side Book/u);
  assert.match(modalText, /Not located on this computer/u);
  assert.doesNotMatch(modalText, /Source library 1/u);

  const nonemptyDir = path.join(path.dirname(profile), 'nonempty-dir');
  await mkdir(nonemptyDir, { recursive: true });
  await writeFile(path.join(nonemptyDir, 'keep.txt'), 'keep');
  setPicker(async () => ({ canceled: false, filePaths: [nonemptyDir] }));
  await click('Choose Codex Library…');
  await until(`${jq('.settings-modal .settings-feedback')}?.textContent.includes('empty folder')`);

  // Escape closes Application Settings and restores focus to #shelf-settings.
  await closeModal();
  assert.equal(await evaluate("document.activeElement.id"), 'shelf-settings');

  // Switch Application language to Swedish -> create new Codex -> defaults to Swedish!
  await openAppViaMenu();
  await click('Svenska');
  await until(`${jq('.settings-modal')}?.lang === 'sv'`);
  await closeModal();
  assert.equal(await evaluate("document.documentElement.lang"), 'sv');
  await clickAria('Ny Codex');
  await until(jq('.codex-modal input'));
  await evaluate(`(() => { const input = document.querySelector('.codex-modal input');
    input.value = 'Svensk Kodex'; input.dispatchEvent(new Event('input')); })()`);
  await click('Spara');
  await until("document.querySelector('#codex-tab-character')?.textContent === 'Karaktärer'");
  assert.equal(await evaluate("document.documentElement.lang"), 'sv');
  assert.ok(Menu.getApplicationMenu().items.some(item => item.label === 'Visa'));
  await click('⇤ Bokhylla');
  await until(jq('.codex-tile[aria-label="English Codex"]'));

  // Open the English Codex in a Swedish app and let its first catalog draw overlap both Settings requests.
  const releaseRecords = Promise.withResolvers();
  const openingSettings = Promise.withResolvers();
  const releaseSettings = Promise.withResolvers();
  setDispatch(async (name, dispatch) => {
    if (name === 'records') await releaseRecords.promise;
    if (name !== 'shelf') return dispatch();
    openingSettings.resolve();
    await releaseSettings.promise;
    return dispatch();
  });
  try {
    await clickAria('English Codex');
    await until("document.documentElement.lang === 'en' && document.querySelector('#codex-tab-character')?.textContent === 'Characters'");
    assert.ok(Menu.getApplicationMenu().items.some(item => item.label === 'View'));
    await evaluate("document.getElementById('codex-settings-btn').focus(); document.getElementById('codex-settings-btn').click()");
    await openingSettings.promise;
    await openAppViaMenu();
    assert.equal(await evaluate(`Boolean(${jq('.codex-sidebar')})`), false);
    releaseRecords.resolve();
    await until(jq('.codex-sidebar'));
    releaseSettings.resolve();
    await until(jq(readySettings));
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.codex-modal h2')].map(h => h.textContent)"), ['Inställningar']);
    await closeModal();
    assert.equal(await evaluate('document.activeElement.id'), 'codex-settings-btn');
  } finally {
    releaseRecords.resolve();
    releaseSettings.resolve();
    setDispatch(undefined);
  }

  await click('Timeline');
  await until(`${jq('.story-day h3')}?.textContent.includes('Oct 28, 1924')`);

  // Open Global Settings while inside English Codex -> Global Settings remains in Swedish!
  await evaluate("document.getElementById('app-settings-btn').focus(); document.getElementById('app-settings-btn').click()");
  await until(jq('.settings-modal'));
  assert.equal(await evaluate(`${jq('.settings-modal')}.lang`), 'sv');
  assert.equal(await evaluate(`${jq('.settings-modal h2')}.textContent`), 'Inställningar');

  // Changing Application language inside Global Settings does NOT override English Codex!
  await click('English');
  await until(`${jq('.settings-modal')}.lang === 'en'`);
  assert.equal(await evaluate("document.documentElement.lang"), 'en');
  assert.equal(await evaluate("document.querySelector('#codex-tab-character').textContent"), 'Characters');
  await click('Svenska');
  await until(`${jq('.settings-modal')}.lang === 'sv'`);

  // Locate unmapped Side NEO Library from within active Codex workspace, then switch active back to Main Novels.
  const secondSource = process.env.NEO_CODEX_TEST_SECOND_SOURCE;
  setPicker(async () => ({ canceled: false, filePaths: [secondSource] }));
  await clickAria('Hitta Side Book…');
  await until("document.querySelectorAll('.codex-modal').length === 2");
  await evaluate("document.querySelectorAll('.codex-modal')[1].querySelector('.btn-gold').click()");
  await until(`${jq('.settings-modal')}.textContent.includes(${JSON.stringify(secondSource)})`);
  await clickAria('Aktivera Main Novels');
  await until("!document.querySelector('.settings-modal button[aria-label=\"Aktivera Main Novels\"]')");
  await closeModal();
  assert.equal(await evaluate("document.activeElement.id"), 'app-settings-btn');

  // Select Aria Stone, scroll detail, edit description (unsaved draft), and verify theme switching preserves everything.
  await click('Characters');
  await click('Aria Stone');
  await until(`${jq('.entry-name-input')}?.value === 'Aria Stone'`);
  await until(`${jq('.entry-description')}?.style.height &&
    ${jq('.codex-detail-scroll')}.scrollHeight >= ${jq('.codex-detail-scroll')}.clientHeight + 140`);
  const saving = Promise.withResolvers();
  const releaseSave = Promise.withResolvers();
  setDispatch(async (name, dispatch) => {
    if (name === 'saveEntity') {
      saving.resolve();
      await releaseSave.promise;
    }
    return dispatch();
  });
  let expectedDesc;
  let beforeScroll;
  try {
    await evaluate(`(() => {
      const desc = document.querySelector('.entry-description');
      desc.focus({ preventScroll: true });
      desc.value = desc.value + 'Unsaved draft note';
      desc.dispatchEvent(new Event('input'));
      const scroller = document.querySelector('.codex-detail-scroll');
      scroller.scrollTop = 140;
      scroller.dispatchEvent(new Event('scroll'));
    })()`);
    expectedDesc = await evaluate("document.querySelector('.entry-description').value");
    assert.ok(expectedDesc.endsWith('Unsaved draft note'));
    beforeScroll = await evaluate("document.querySelector('.codex-detail-scroll').scrollTop");
    assert.equal(beforeScroll, 140);

    for (const label of ['Mörkt', 'Ljust', 'System', 'Papper', 'Följ applikationstemat']) {
      await openAppViaMenu();
      await saving.promise;
      await click(label);
      await until(`${jq(readySettings)} && [...document.querySelectorAll('.settings-modal .settings-seg-btn')].find(b => b.textContent === ${JSON.stringify(label)})?.getAttribute('aria-pressed') === 'true'`);
      await closeModal();
      assert.equal(await evaluate("document.querySelector('.entry-description').value"), expectedDesc);
      assert.equal(await evaluate("document.querySelector('.codex-detail-scroll').scrollTop"), beforeScroll, label);
    }
  } finally {
    releaseSave.resolve();
    setDispatch(undefined);
  }

  // Open Natt över sjön in manuscript reader and verify all combinations + live System changes + scroll preservation.
  await click('Books');
  await clickAria('Natt över sjön');
  await until(`${jq('.story-panel button')}`);
  await click('Read chapter');
  await until(`${jq('.manuscript .prose')} && ${jq('.reader nav button[data-chapter]')}`);
  await evaluate("const s = document.querySelector('.reader-scroll'); s.scrollTop = 60; s.dispatchEvent(new Event('scroll'));");
  const readerScrollBefore = await evaluate("document.querySelector('.reader-scroll').scrollTop");

  const checkReaderColors = async (expectedBodyRgb, expectedPageRgb, expectedInkRgb) => {
    await until(`getComputedStyle(document.body).backgroundColor === ${JSON.stringify(expectedBodyRgb)} && getComputedStyle(document.querySelector('.manuscript')).backgroundColor === ${JSON.stringify(expectedPageRgb)} && getComputedStyle(document.querySelector('.manuscript')).color === ${JSON.stringify(expectedInkRgb)}`);
    assert.equal(await evaluate("document.querySelector('.reader-scroll').scrollTop"), readerScrollBefore);
  };

  // Dark + Paper
  await openAppViaMenu();
  await click('Mörkt');
  await click('Papper');
  await until("!document.body.classList.contains('light') && !document.body.classList.contains('manuscript-dark') && !document.querySelector('.settings-modal .codex-modal-actions button:disabled')");
  await closeModal();
  await checkReaderColors('rgb(25, 25, 25)', 'rgb(251, 250, 247)', 'rgb(28, 28, 28)');
  await shot('reader-dark-paper');

  // Dark + Follow application theme
  await openAppViaMenu();
  await click('Följ applikationstemat');
  await until("document.body.classList.contains('manuscript-dark') && !document.querySelector('.settings-modal .codex-modal-actions button:disabled')");
  await closeModal();
  await checkReaderColors('rgb(25, 25, 25)', 'rgb(35, 34, 33)', 'rgb(214, 210, 198)');
  await shot('reader-dark-follow');

  // Light + Follow application theme
  await openAppViaMenu();
  await click('Ljust');
  await until("document.body.classList.contains('light') && !document.body.classList.contains('manuscript-dark') && !document.querySelector('.settings-modal .codex-modal-actions button:disabled')");
  await closeModal();
  await checkReaderColors('rgb(239, 237, 232)', 'rgb(251, 250, 247)', 'rgb(28, 28, 28)');
  await shot('reader-light-follow');

  // Light + Paper
  await openAppViaMenu();
  await click('Papper');
  await until("document.body.classList.contains('light') && !document.body.classList.contains('manuscript-dark') && !document.querySelector('.settings-modal .codex-modal-actions button:disabled')");
  await closeModal();
  await checkReaderColors('rgb(239, 237, 232)', 'rgb(251, 250, 247)', 'rgb(28, 28, 28)');

  // System + Paper & System + Follow live updates inside reader
  await openAppViaMenu();
  await click('System');
  await until("[...document.querySelectorAll('.settings-modal .settings-seg-btn')].find(b => b.textContent === 'System')?.getAttribute('aria-pressed') === 'true'");
  await closeModal();
  const prevReaderTheme = nativeTheme.themeSource;
  try {
    nativeTheme.themeSource = 'dark';
    await checkReaderColors('rgb(25, 25, 25)', 'rgb(251, 250, 247)', 'rgb(28, 28, 28)');
    nativeTheme.themeSource = 'light';
    await checkReaderColors('rgb(239, 237, 232)', 'rgb(251, 250, 247)', 'rgb(28, 28, 28)');

    await openAppViaMenu();
    await click('Följ applikationstemat');
    await until("[...document.querySelectorAll('.settings-modal .settings-seg-btn')].find(b => b.textContent === 'Följ applikationstemat')?.getAttribute('aria-pressed') === 'true'");
    await closeModal();
    nativeTheme.themeSource = 'dark';
    await checkReaderColors('rgb(25, 25, 25)', 'rgb(35, 34, 33)', 'rgb(214, 210, 198)');
    nativeTheme.themeSource = 'light';
    await checkReaderColors('rgb(239, 237, 232)', 'rgb(251, 250, 247)', 'rgb(28, 28, 28)');
  } finally {
    nativeTheme.themeSource = prevReaderTheme;
  }
  await click('⇤ Back to Codex');
  await click('Characters');
  await until(`${jq('.entry-description')}?.value === ${JSON.stringify(expectedDesc)}`);

  assert.equal(await evaluate("document.querySelector('.codex-detail-scroll').scrollTop"), beforeScroll,
    'Returning to Characters restores the detail offset before opening Codex Settings');

  // Open Codex Settings from workspace with the description and scroll restored.
  await evaluate("document.getElementById('codex-settings-btn').focus(); document.getElementById('codex-settings-btn').click()");
  await until(jq('.settings-modal'));
  assert.equal(await evaluate(`${jq('.settings-modal')}.textContent.includes('Delete Codex')`), false);

  // Rename Codex in place while preserving Aria Stone's description and scroll.
  await evaluate(`(() => { const input = document.querySelector('.settings-modal input[type="text"]');
    input.value = 'Copper Coast Revised'; input.dispatchEvent(new Event('input')); })()`);
  await click('Save');
  await until(`${jq('.codex-book-title')}?.textContent === 'Copper Coast Revised'`);
  assert.equal(await evaluate("document.querySelector('.entry-description').value"), expectedDesc);
  assert.equal(await evaluate("document.querySelector('.codex-detail-scroll').scrollTop"), beforeScroll);

  // Add and configure custom cover inside active Codex workspace!
  const coverImage = path.join(profile, 'synthetic-cover.png');
  const encodedCover = await evaluate(`(async () => {
    const canvas = new OffscreenCanvas(440, 640);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#253948';
    ctx.fillRect(0, 0, 440, 640);
    ctx.fillStyle = '#c9a86a';
    ctx.beginPath();
    ctx.arc(220, 220, 80, 0, Math.PI * 2);
    ctx.fill();
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    return new Uint8Array(await blob.arrayBuffer()).toBase64();
  })()`);
  await writeFile(coverImage, Buffer.from(encodedCover, 'base64'));
  setPicker(async () => ({ canceled: false, filePaths: [coverImage] }));
  await click('Add cover image');
  await until(`${jq('.codex-settings-cover-preview .codex-cover-image')}?.naturalWidth > 0`);
  const iconBox = "[...document.querySelectorAll('.settings-modal .settings-check')].find(l => l.textContent === 'Show book icon').querySelector('input')";
  await evaluate(`(${iconBox}).click()`);
  await until(`(${iconBox})?.checked === true && !(${iconBox})?.disabled`);

  // Switch Codex language while preserving the description and scroll.
  await click('Svenska');
  await until("document.documentElement.lang === 'sv' && document.querySelector('#codex-tab-character')?.textContent === 'Karaktärer'");
  assert.equal(await evaluate("document.querySelector('.entry-description').value"), expectedDesc);
  assert.equal(await evaluate("document.querySelector('.codex-detail-scroll').scrollTop"), beforeScroll);
  await shot('codex-settings-sv');
  assert.ok(Menu.getApplicationMenu().items.some(item => item.label === 'Visa'));
  await closeModal();
  assert.equal(await evaluate("document.activeElement.id"), 'codex-settings-btn');

  // Verify Swedish date formatting in Timeline, then switch Codex back to English.
  await click('Tidslinje');
  await until(`${jq('.story-day h3')}?.textContent.includes('okt.')`);
  await evaluate("document.getElementById('codex-settings-btn').click()");
  await until(jq('.settings-modal'));
  await click('English');
  await until("document.documentElement.lang === 'en' && document.querySelector('#codex-tab-character')?.textContent === 'Characters'");
  await shot('codex-settings-en');

  // Revision conflict detection inside Codex Settings preserves draftName and supports Refresh.
  const { stories } = await run('shelf');
  const edited = stories.find(item => item.title === 'Copper Coast Revised');
  await evaluate(`(() => { const input = document.querySelector('.settings-modal input[type="text"]');
    input.value = 'Conflicted Rename'; input.dispatchEvent(new Event('input')); })()`);
  await run('changeCodex', edited.id, 'Copper Coast Updated Externally');
  await click('Save');
  await until(`${jq('.settings-modal .settings-feedback')}?.textContent.includes('changed during this operation')`);
  assert.equal(await evaluate("document.querySelector('.settings-modal input[type=\"text\"]').value"), 'Conflicted Rename');
  await click('Refresh');
  await until(`!${jq('.settings-modal .settings-feedback')} && !document.querySelector('.settings-modal .codex-modal-actions button:disabled')`);
  await closeModal();
  await run('changeCodex', edited.id, 'Copper Coast Revised');

  // Responsive check at narrow viewport size (440x720).
  await resize(440, 720);
  await until('window.innerWidth <= 460');
  assert.ok(await evaluate("document.getElementById('codex-settings-btn').getBoundingClientRect().width > 0"));
  assert.ok(await evaluate("document.getElementById('app-settings-btn').getBoundingClientRect().width > 0"));
  await openAppViaMenu();
  assert.equal(await evaluate("document.querySelector('.settings-modal').scrollWidth <= document.querySelector('.settings-modal').clientWidth + 1"), true);
  await closeModal();
  await resize(1060, 760);
  await until('window.innerWidth >= 1000');

  // Verify unsaved-edit safeguard when attempting Choose Codex Library from inside workspace.
  await click('Characters');
  await clickAria('New character');
  await evaluate(`(() => { const input = document.querySelector('.entry-name-input');
    input.value = 'Unsaved Char'; input.dispatchEvent(new Event('input')); })()`);
  await openAppViaMenu();
  await click('Välj Codex-bibliotek…');
  await until("document.querySelectorAll('.codex-modal').length === 2");
  await evaluate("document.querySelectorAll('.codex-modal')[1].querySelector('.btn-quiet').click()");
  await until("document.querySelectorAll('.codex-modal').length === 1");
  await closeModal();
  assert.equal(await evaluate("document.querySelector('.entry-name-input').value"), 'Unsaved Char');
  await click('Cancel');
  await until("document.querySelector('.codex-modal .btn-danger')");
  await evaluate("document.querySelector('.codex-modal .btn-danger').click()");
  await until("!document.querySelector('.codex-modal')");

  // Return to Bookshelf -> restores Swedish app language; verify Legacy Codex fallback and bookshelf menu separation.
  await click('⇤ Bookshelf');
  await until("document.documentElement.lang === 'sv'");
  await until(`${jq('.codex-tile[aria-label="Copper Coast Revised"]')}?.parentElement.classList.contains('has-custom-cover')`);
  await clickAria('Åtgärder för Copper Coast Revised');
  await until(jq('.pop-menu'));
  assert.deepEqual(
    await evaluate("[...document.querySelectorAll('.pop-menu button')].map(b => b.textContent)"),
    ['Kodexinställningar', 'Ta bort']
  );
  await press('Escape', 'Escape', 27);
  await until(`!${jq('.pop-menu')}`);

  await clickAria('Legacy Codex');
  await until("document.documentElement.lang === 'sv' && document.querySelector('#codex-tab-character')?.textContent === 'Karaktärer'");
  await openAppViaMenu();
  await click('English');
  await until("document.documentElement.lang === 'en' && document.querySelector('#codex-tab-character')?.textContent === 'Characters'");
  await click('Svenska');
  await until("document.documentElement.lang === 'sv' && document.querySelector('#codex-tab-character')?.textContent === 'Karaktärer'");
  await closeModal();
  await click('⇤ Bokhylla');
  await until(jq('.codex-tile[aria-label="Copper Coast Revised"]'));

  // Capture bookshelf in Swedish under Dark and Light, and persist explicit Dark + Paper across restart.
  await openAppViaMenu();
  await click('Ljust');
  await until("document.body.classList.contains('light') && !document.querySelector('.settings-modal .codex-modal-actions button:disabled')");
  await closeModal();
  await shot('bookshelf-light-sv');
  await openAppViaMenu();
  await click('Mörkt');
  await click('Papper');
  await until("!document.body.classList.contains('light') && !document.body.classList.contains('manuscript-dark') && !document.querySelector('.settings-modal .codex-modal-actions button:disabled')");
  await closeModal();
  await shot('bookshelf-dark-sv');

  // Check the portable metadata remains clean LF JSON with the expected languages.
  const { codex: libraryRoot } = await readSettings();
  const libRaw = await readFile(path.join(libraryRoot, 'library.json'));
  assert.ok(!libRaw.includes('\r'));
  assert.equal(JSON.parse(libRaw).version, 3);
  const byName = Object.fromEntries((await savedCodices(libraryRoot)).map(item => [item.name, item]));
  for (const { id } of Object.values(byName)) {
    assert.ok(!(await readFile(path.join(libraryRoot, 'codices', id, 'codex.json'))).includes('\r'));
  }
  assert.equal(byName['Copper Coast Revised'].language, 'en');
  assert.equal(byName['Svensk Kodex'].language, 'sv');
  assert.equal(byName['Legacy Codex'].language, undefined);
  assert.ok((await readdir(path.join(libraryRoot, 'codices', byName['Copper Coast Revised'].id, 'images'))).length >= 1);
}
