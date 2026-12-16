import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, protocol, session } from 'electron';
import { lstatSync, mkdirSync, realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonical, fail, samePath, separate } from './paths.js';
import { optimizeImage } from './image-import.js';
import { workspace } from './workspace.js';
import { issue } from './neo.js';

const homePage = 'codex://app/index.html';
const ui = fileURLToPath(new URL('../ui/', import.meta.url));
const exposed = new Set(['index.html', 'app.js', 'prose.js', 'cover.js', 'styles.css', 'neo-shelf.css',
  'workspace.js', 'workspace-story.js', 'workspace-timeline.js', 'timeline.js', 'story-date.js', 'story-date-fields.js', 'manuscript-references.js', 'occurrences.js', 'neo-workspace.css', 'entity-draft.js',
  'workspace-combobox.js', 'workspace-relationships.js', 'workspace-menu.js', 'workspace-modal.js',
  'relationship-map.js', 'relationship-map-layout.js', 'relationship-map.css', 'relationship-graph.js', 'relationship-geometry.js',
  'relationship-map-elements.js', 'relationship-overview-layout.js', 'relationship-overview-routing.js', 'workspace-relationship-overview.js',
  'relationship-overview-corridors.js',
  'timeline-membership.js', 'timeline-axis.js', 'workspace-custom-timelines.js', 'workspace-quick-entry.js', 'workspace-parallel-timeline.js',
  'parallel-timeline.css', 'workspace-character-age.js', 'documentation.css', 'document-chronology.js', 'markdown.js',
  'workspace-documents.js', 'markdown-it.js', 'locales/en.json', 'locales/sv.json']);
// The one third-party module served to the renderer: the pinned, self-contained markdown-it build.
const vendored = { 'markdown-it.js': fileURLToPath(new URL('../../node_modules/markdown-it/dist/browser/markdown-it.esm.min.mjs', import.meta.url)) };
const mime = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css',
  '.json': 'application/json', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };
const publicErrors = new Set(['conflict', 'missing', 'overlap', 'newer', 'invalidSource', 'timeout', 'nonempty',
  'bindingBlocked', 'bindingOccupied', 'settingsRecovery', 'hardLinksUnsupported', 'recordReference', 'bookMembership',
  'documentTooLarge', 'imageInvalid', 'imageAnimated', 'imageTooLarge', 'imageEncodedTooLarge', 'migrationRequired', 'migrationBlocked', 'migrationAssignment', 'migrationBoundary', 'migrationEntityBooks',
  'layoutBusy', 'layoutChanged', 'layoutConflict', 'layoutRecovery', 'layoutUnreadable', 'layoutWrite', 'migrationManuscriptBook', 'migrationRelationship', 'migrationChanged', 'migrationRecovery']);
const testing = !app.isPackaged && process.env.NEO_CODEX_DESKTOP_TEST === '1';
const icon = fileURLToPath(new URL('../assets/icon.png', import.meta.url));

app.commandLine.appendSwitch('disable-background-networking');

protocol.registerSchemesAsPrivileged([{
  scheme: 'codex', privileges: { standard: true, secure: true, supportFetchAPI: true }
}]);

function canonicalStartup(location) {
  try {
    lstatSync(location);
    return realpathSync(location);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    if (path.dirname(location) === location) throw error;
    return path.join(canonicalStartup(path.dirname(location)), path.basename(location));
  }
}

function profilePaths() {
  const documents = testing ? process.env.NEO_CODEX_TEST_DOCUMENTS : app.getPath('documents');
  const appData = testing ? process.env.NEO_CODEX_TEST_PROFILE : path.join(app.getPath('appData'), 'neo-codex');
  const profile = path.join(canonicalStartup(path.dirname(appData)), path.basename(appData));
  const protect = directory => {
    if (!samePath(canonicalStartup(directory), directory)) throw new Error('Invalid runtime directory');
    try {
      if (lstatSync(directory).isSymbolicLink()) throw new Error('Linked runtime directory');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    for (const name of ['book.json', 'library.json', '_catalog.txt']) {
      try {
        lstatSync(path.join(directory, name));
        throw new Error('A library overlaps the runtime directory');
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
  };
  protect(profile);
  const localLibraries = ['NEO Library', 'NEO Codex Library']
    .map(name => canonicalStartup(path.join(documents, name)));
  for (const root of localLibraries) separate(profile, root);
  mkdirSync(profile, { recursive: true, mode: 0o700 });
  const sessionData = path.join(profile, 'runtime');
  const logPath = path.join(profile, 'logs');
  for (const directory of [sessionData, logPath]) {
    protect(directory);
    mkdirSync(directory, { recursive: true, mode: 0o700 });
  }
  app.setPath('userData', profile);
  app.setPath('sessionData', sessionData);
  app.setAppLogsPath(logPath);
  return { profile, documents };
}

async function start() {
  const { profile, documents } = profilePaths();
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  await app.whenReady();
  if (!app.isPackaged) app.dock?.setIcon(icon);
  protocol.handle('codex', async request => {
    const url = new URL(request.url);
    const name = url.pathname.slice(1);
    const font = /^fonts\/[a-z0-9-]+\.(woff2|ttf)$/.test(name);
    if (url.host !== 'app' || (!exposed.has(name) && !font)) return new Response(null, { status: 404 });
    const data = await readFile(Object.hasOwn(vendored, name) ? vendored[name] : path.join(ui, name)).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (!data) return new Response(null, { status: 404 });
    return new Response(data, { headers: { 'Content-Type': mime[path.extname(name)] } });
  });
  const webSession = session.defaultSession;
  webSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  webSession.setPermissionCheckHandler(() => false);
  webSession.on('will-download', event => event.preventDefault());
  webSession.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !details.url.startsWith('codex://app/') && !details.url.startsWith('data:image/') });
  });

  const run = await workspace(profile, documents, { standalone: true });
  const catalogs = Object.fromEntries(await Promise.all(['en', 'sv'].map(async language =>
    [language, JSON.parse(await readFile(path.join(ui, 'locales', language + '.json'), 'utf8'))])));
  const systemLanguage = app.getLocale().split('-')[0];
  const preferences = await run('preferences');
  let appLanguage = Object.hasOwn(catalogs, preferences.language) ? preferences.language
    : Object.hasOwn(catalogs, systemLanguage) ? systemLanguage : 'en';
  let activeLanguage = appLanguage;
  let openCodexId;
  let openCodexLanguage;
  let theme = preferences.theme || 'system';
  let manuscriptAppearance = preferences.manuscriptAppearance || 'follow';
  let window;

  const applyThemeSource = value => {
    nativeTheme.themeSource = value === 'system' ? 'system' : value === 'light' ? 'light' : 'dark';
  };
  const resolveTheme = () => theme === 'system'
    ? (nativeTheme.shouldUseDarkColors ? 'dark' : 'light')
    : theme;
  const appearanceMeta = () => ({ theme, resolvedTheme: resolveTheme(), manuscriptAppearance });
  applyThemeSource(theme);

  const label = key => catalogs[activeLanguage][key];
  const labelApp = key => catalogs[appLanguage][key];
  const command = (name, value) => window?.webContents.send('codex:menu', name, value);
  function setMenu() {
    const editItems = [
      { role: 'undo', label: label('undo') },
      { role: 'redo', label: label('redo') },
      { type: 'separator' },
      { role: 'cut', label: label('cut') },
      { role: 'copy', label: label('copy') },
      { role: 'paste', label: label('paste') },
      { role: 'selectAll', label: label('selectAll') }
    ];
    const template = [
      { label: label('fileMenu'), submenu: [
        { role: process.platform === 'darwin' ? 'close' : 'quit',
          label: label(process.platform === 'darwin' ? 'closeWindow' : 'quit') }
      ] },
      { label: label('editMenu'), submenu: process.platform === 'darwin' ? editItems : [
        ...editItems,
        { type: 'separator' },
        { label: label('settings'), accelerator: 'CmdOrCtrl+,', click: () => command('settings') }
      ] },
      { label: label('viewMenu'), submenu: [
        { label: label('shelf'), click: () => command('home') },
        { label: label('refresh'), accelerator: 'CmdOrCtrl+R', click: () => command('shelf') },
        { type: 'separator' },
        { role: 'togglefullscreen', label: label('fullScreen') }
      ] }
    ];
    if (process.platform === 'darwin') {
      template.unshift({
        label: 'NEO Codex',
        submenu: [
          { role: 'about', label: label('aboutApp') },
          { type: 'separator' },
          { label: label('settings'), accelerator: 'CmdOrCtrl+,', click: () => command('settings') },
          { type: 'separator' },
          { role: 'services' },
          { type: 'separator' },
          { role: 'hide', label: label('hideApp') },
          { role: 'hideOthers', label: label('hideOthers') },
          { role: 'unhide', label: label('showAll') },
          { type: 'separator' },
          { role: 'quit', label: label('quitApp') }
        ]
      });
    }
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  }
  setMenu();

  const pendingWrites = new Set();
  let rendererReady;
  let closeRequest;
  let nextCloseId = 0;
  let allowClose = false;

  async function finishClose(request) {
    request.accepted = true;
    await Promise.allSettled(pendingWrites);
    if (closeRequest !== request || !window) return;
    allowClose = true;
    if (request.quit) app.quit();
    else window.close();
  }

  function requestClose(quit = false) {
    if (closeRequest) {
      closeRequest.quit ||= quit;
      return;
    }
    const request = closeRequest = { id: ++nextCloseId, quit, accepted: false };
    if (rendererReady && !window.webContents.isCrashed()) window.webContents.send('codex:prepareClose', request.id);
    else void finishClose(request);
  }

  app.on('before-quit', event => {
    if (!window || allowClose) return;
    event.preventDefault();
    requestClose(true);
  });

  function show() {
    window = new BrowserWindow({
      width: 1060, height: 760, minWidth: 400, minHeight: 470, show: false,
      title: 'NEO Codex',
      ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset' } : {}),
      backgroundColor: resolveTheme() === 'light' ? '#efede8' : '#191919',
      icon,
      webPreferences: {
        preload: fileURLToPath(new URL('./preload.cjs', import.meta.url)),
        sandbox: true, nodeIntegration: false, contextIsolation: true, spellcheck: false
      }
    });
    const onNativeThemeUpdated = () => {
      if (theme !== 'system' || !window || window.isDestroyed()) return;
      const resolved = resolveTheme();
      window.setBackgroundColor(resolved === 'light' ? '#efede8' : '#191919');
      window.webContents.send('codex:appearance', appearanceMeta());
    };
    nativeTheme.on('updated', onNativeThemeUpdated);
    window.on('close', event => {
      if (allowClose) return;
      event.preventDefault();
      requestClose();
    });
    window.once('closed', () => {
      nativeTheme.off('updated', onNativeThemeUpdated);
      window = undefined;
      rendererReady = false;
      closeRequest = undefined;
      allowClose = false;
    });
    window.webContents.on('render-process-gone', () => {
      rendererReady = false;
      if (closeRequest && !closeRequest.accepted) void finishClose(closeRequest);
    });
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    window.webContents.on('will-attach-webview', event => event.preventDefault());
    if (!testing) {
      window.once('ready-to-show', () => window.show());
      window.loadURL(homePage);
    }
  }
  let testDispatch;
  function handle(name, handler, writes = false) {
    ipcMain.handle('codex:' + name, async (event, ...args) => {
      if (event.sender !== window?.webContents || event.senderFrame !== window.webContents.mainFrame ||
        event.senderFrame.url !== homePage) return { error: 'unsafe' };
      try {
        if (writes && closeRequest?.accepted) return { error: 'unsafe' };
        const dispatch = () => handler(...args);
        const job = Promise.resolve(testDispatch ? testDispatch(name, dispatch, args) : dispatch());
        if (writes) pendingWrites.add(job);
        try {
          return { value: await job };
        } finally {
          if (writes) pendingWrites.delete(job);
        }
      } catch (error) {
        if (testing) console.error(`Desktop IPC codex:${name} failed`, error);
        const code = publicErrors.has(error.code) ? error.code : issue(error);
        return { error: code, ...(['migrate', 'migrateLayout', 'changeImage'].includes(name) && error.details ? { details: error.details } : {}) };
      }
    });
  }
  handle('closeReady', () => { rendererReady = true; });
  handle('finishClose', (id, accepted) => {
    if (closeRequest?.id !== id || closeRequest.accepted || typeof accepted !== 'boolean') return;
    if (accepted) void finishClose(closeRequest);
    else closeRequest = undefined;
  });
  let pickDirectory = options => dialog.showOpenDialog(window, options);
  let confirmReset = options => dialog.showMessageBox(window, options);
  const choose = async (title, defaultPath, appScoped = false) => {
    const result = await pickDirectory({ title: (appScoped ? labelApp : label)(title), defaultPath, properties: ['openDirectory'] });
    return result.canceled ? undefined : result.filePaths[0];
  };
  const withMeta = value => value ? { ...value, appLanguage, resolvedTheme: resolveTheme(), manuscriptAppearance } : value;
  handle('shelf', async () => withMeta(await run('shelf')));
  handle('openStory', async storyId => {
    const result = await run('openStory', storyId);
    openCodexId = storyId;
    openCodexLanguage = result.codex.language;
    activeLanguage = openCodexLanguage || appLanguage;
    setMenu();
    return result;
  });
  handle('closeStory', async () => {
    await run('closeStory');
    openCodexId = undefined;
    openCodexLanguage = undefined;
    activeLanguage = appLanguage;
    setMenu();
  });
  for (const name of ['records', 'documents', 'boundBook', 'boundChapter',
    'storyBooks', 'availableBooks', 'closeBookPicker', 'storyCover', 'migration', 'layoutPreview', 'relationshipLayout']) {
    handle(name, (...args) => run(name, ...args));
  }
  for (const name of ['setupDefault', 'migrate', 'migrateLayout', 'activate']) {
    handle(name, async (...args) => withMeta(await run(name, ...args)), true);
  }
  handle('changeCodex', async (id, name, options) => {
    const result = await run('changeCodex', id, name, options);
    if (id !== null && id === openCodexId) {
      if (name === null) {
        openCodexId = undefined;
        openCodexLanguage = undefined;
        activeLanguage = appLanguage;
        setMenu();
      } else if (options?.language !== undefined) {
        openCodexLanguage = options.language;
        activeLanguage = openCodexLanguage;
        setMenu();
      }
    }
    return result;
  }, true);
  for (const name of ['relink', 'changeDocument', 'changeRecord', 'saveEntity', 'addBook', 'removeBook', 'saveWorkspace', 'changeRelationshipLayout']) {
    handle(name, (...args) => run(name, ...args), true);
  }
  handle('managedImage', async (libraryId, codexId, entityId, imageId) => {
    const data = await run('managedImage', libraryId, codexId, entityId, imageId);
    return 'data:image/webp;base64,' + data.toString('base64');
  });
  handle('changeImage', (libraryId, codexId, entityId, revision, action) =>
    run('changeImage', libraryId, codexId, entityId, revision, action, async root => {
      const result = await pickDirectory({
        title: label(entityId === null ? 'chooseCover' : 'chooseImage'), properties: ['openFile'],
        filters: [{ name: label('imageFormats'), extensions: ['jpg', 'jpeg', 'png', 'webp'] },
          { name: label('allFiles'), extensions: ['*'] }]
      });
      const location = !result.canceled && result.filePaths[0];
      if (!location) return;
      separate(root, await canonical(location));
      return optimizeImage(location);
    }), true);
  handle('resetSettings', async () => {
    if (!(await run('shelf')).recovery?.canReset) return;
    const { response } = await confirmReset({
      type: 'warning', message: labelApp('resetSettings'), detail: labelApp('resetSettingsDetail'),
      buttons: [labelApp('cancel'), labelApp('resetSettings')], defaultId: 0, cancelId: 0
    });
    if (response === 1) {
      const result = await run('resetSettings');
      appLanguage = Object.hasOwn(catalogs, systemLanguage) ? systemLanguage : 'en';
      theme = 'system';
      manuscriptAppearance = 'follow';
      applyThemeSource(theme);
      openCodexId = undefined;
      openCodexLanguage = undefined;
      activeLanguage = appLanguage;
      window.setBackgroundColor(resolveTheme() === 'light' ? '#efede8' : '#191919');
      setMenu();
      return withMeta(result);
    }
  }, true);
  handle('language', async value => {
    await run('language', value);
    appLanguage = value;
    if (!openCodexId || !openCodexLanguage) activeLanguage = appLanguage;
    setMenu();
    return appLanguage;
  }, true);
  handle('theme', async value => {
    await run('theme', value);
    theme = value;
    applyThemeSource(theme);
    const resolved = resolveTheme();
    window.setBackgroundColor(resolved === 'light' ? '#efede8' : '#191919');
    return appearanceMeta();
  }, true);
  handle('manuscriptAppearance', async value => {
    await run('manuscriptAppearance', value);
    manuscriptAppearance = value;
    return appearanceMeta();
  }, true);
  handle('chooseCodex', async () => {
    const location = await choose('chooseCodex', await run('setupLocation'), true);
    if (location) {
      const result = await run('chooseCodex', location);
      openCodexId = undefined;
      openCodexLanguage = undefined;
      activeLanguage = appLanguage;
      setMenu();
      return withMeta(result);
    }
  }, true);
  handle('chooseSource', async existingId => {
    const location = await choose('chooseSource', documents, true);
    if (location) return withMeta(await run('selectSource', location, existingId));
  }, true);
  show();

  if (testing) {
    const { smoke } = await import('../../test/desktop-smoke.js');
    const keepAlive = event => event.preventDefault();
    app.on('will-quit', keepAlive);
    await smoke(window, () => window.loadURL(homePage), run,
      picker => { pickDirectory = picker; }, confirm => { confirmReset = confirm; },
      dispatch => { testDispatch = dispatch; });
    console.log(`Electron ${process.versions.electron}`);
    app.removeListener('will-quit', keepAlive);
    if (!window) app.quit();
    else {
      await Promise.allSettled(pendingWrites);
      app.exit(0);
    }
  }
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) show(); });
}

app.on('second-instance', () => {
  const window = BrowserWindow.getAllWindows()[0];
  if (window?.isMinimized()) window.restore();
  window?.focus();
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
start().catch(error => {
  console.error(error);
  app.exit(1);
});
