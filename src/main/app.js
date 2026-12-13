import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session } from 'electron';
import { lstatSync, mkdirSync, realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { samePath, separate } from './paths.js';
import { workspace } from './workspace.js';
import { issue } from './neo.js';

const homePage = 'codex://app/index.html';
const ui = fileURLToPath(new URL('../ui/', import.meta.url));
const exposed = new Set(['index.html', 'app.js', 'prose.js', 'cover.js', 'styles.css', 'neo-shelf.css',
  'workspace.js', 'workspace-story.js', 'workspace-timeline.js', 'timeline.js', 'story-date.js', 'story-date-fields.js', 'manuscript-references.js', 'occurrences.js', 'neo-workspace.css', 'entity-draft.js',
  'workspace-combobox.js', 'workspace-relationships.js', 'workspace-menu.js', 'workspace-modal.js',
  'relationship-map.js', 'relationship-map-layout.js', 'relationship-map.css', 'relationship-graph.js', 'relationship-geometry.js',
  'relationship-map-elements.js', 'relationship-overview-layout.js', 'workspace-relationship-overview.js',
  'timeline-membership.js', 'timeline-axis.js', 'workspace-custom-timelines.js', 'workspace-parallel-timeline.js',
  'parallel-timeline.css', 'locales/en.json', 'locales/sv.json']);
const mime = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css',
  '.json': 'application/json', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };
const publicErrors = new Set(['conflict', 'missing', 'overlap', 'newer', 'invalidSource', 'timeout', 'nonempty',
  'bindingBlocked', 'bindingOccupied', 'settingsRecovery', 'hardLinksUnsupported', 'recordReference', 'bookMembership',
  'migrationRequired', 'migrationBlocked', 'migrationAssignment', 'migrationBoundary', 'migrationEntityBooks',
  'migrationManuscriptBook', 'migrationRelationship', 'migrationChanged', 'migrationRecovery']);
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
    const data = await readFile(path.join(ui, name)).catch(error => {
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
  let language = Object.hasOwn(catalogs, preferences.language) ? preferences.language
    : Object.hasOwn(catalogs, systemLanguage) ? systemLanguage : 'en';
  let theme = preferences.theme || 'paper';
  let window;

  const label = key => catalogs[language][key];
  const command = (name, value) => window?.webContents.send('codex:menu', name, value);
  function setMenu() {
    const template = [
      { label: label('fileMenu'), submenu: [
        { label: label('libraries'), accelerator: 'CmdOrCtrl+,', click: () => command('libraries') },
        { label: label('chooseSource'), click: () => command('chooseSource') },
        { type: 'separator' }, { role: process.platform === 'darwin' ? 'close' : 'quit',
          label: label(process.platform === 'darwin' ? 'closeWindow' : 'quit') }
      ] },
      { label: label('viewMenu'), submenu: [
        { label: label('shelf'), click: () => command('home') },
        { label: label('refresh'), accelerator: 'CmdOrCtrl+R', click: () => command('shelf') },
        { type: 'separator' },
        { label: label('theme'), submenu: ['paper', 'night', 'light'].map(value => ({
          label: label(value), type: 'radio', checked: theme === value, click: () => command('theme', value)
        })) },
        { label: label('language'), submenu: [['en', 'English'], ['sv', 'Svenska']].map(([value, name]) => ({
          label: name, type: 'radio', checked: language === value, click: () => command('language', value)
        })) },
        { role: 'togglefullscreen', label: label('fullScreen') }
      ] }
    ];
    if (process.platform === 'darwin') template.unshift({ role: 'appMenu', label: 'NEO Codex' });
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  }
  setMenu();

  function show() {
    window = new BrowserWindow({
      width: 1060, height: 760, minWidth: 400, minHeight: 470, show: false,
      title: 'NEO Codex',
      ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset' } : {}),
      backgroundColor: theme === 'light' ? '#efede8' : '#191919',
      icon,
      webPreferences: {
        preload: fileURLToPath(new URL('./preload.cjs', import.meta.url)),
        sandbox: true, nodeIntegration: false, contextIsolation: true, spellcheck: false
      }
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
  function handle(name, handler) {
    ipcMain.handle('codex:' + name, async (event, ...args) => {
      if (event.sender !== window?.webContents || event.senderFrame !== window.webContents.mainFrame ||
        event.senderFrame.url !== homePage) return { error: 'unsafe' };
      try {
        const dispatch = () => handler(...args);
        return { value: await (testDispatch ? testDispatch(name, dispatch) : dispatch()) };
      } catch (error) {
        if (testing) console.error(`Desktop IPC codex:${name} failed`, error);
        const code = publicErrors.has(error.code) ? error.code : issue(error);
        return { error: code, ...(name === 'migrate' && error.details ? { details: error.details } : {}) };
      }
    });
  }
  let pickDirectory = options => dialog.showOpenDialog(window, options);
  let confirmReset = options => dialog.showMessageBox(window, options);
  const choose = async (title, defaultPath) => {
    const result = await pickDirectory({ title: label(title), defaultPath, properties: ['openDirectory'] });
    return result.canceled ? undefined : result.filePaths[0];
  };
  for (const name of ['shelf', 'relink', 'records', 'changeRecord', 'saveEntity', 'boundBook', 'boundChapter',
    'setupDefault', 'openStory', 'closeStory', 'storyBooks', 'availableBooks', 'closeBookPicker', 'storyCover', 'addBook',
    'removeBook', 'changeCodex', 'migration', 'migrate']) {
    handle(name, (...args) => run(name, ...args));
  }
  const workspaceWrites = new Set();
  handle('saveWorkspace', async (...args) => {
    const write = run('saveWorkspace', ...args);
    workspaceWrites.add(write);
    try {
      await write;
    } finally {
      workspaceWrites.delete(write);
    }
  });
  app.on('will-quit', event => {
    if (!workspaceWrites.size) return;
    event.preventDefault();
    void Promise.allSettled(workspaceWrites).then(() => app.quit());
  });
  handle('resetSettings', async () => {
    if (!(await run('shelf')).recovery?.canReset) return;
    const { response } = await confirmReset({
      type: 'warning', message: label('resetSettings'), detail: label('resetSettingsDetail'),
      buttons: [label('cancel'), label('resetSettings')], defaultId: 0, cancelId: 0
    });
    if (response === 1) return run('resetSettings');
  });
  for (const name of ['language', 'theme']) {
    handle(name, async value => {
      await run(name, value);
      if (name === 'language') language = value;
      else {
        theme = value;
        window.setBackgroundColor(theme === 'light' ? '#efede8' : '#191919');
      }
      setMenu();
    });
  }
  handle('chooseCodex', async () => {
    const location = await choose('chooseCodex', await run('setupLocation'));
    if (location) return run('chooseCodex', location);
  });
  handle('chooseSource', async existingId => {
    const location = await choose('chooseSource', documents);
    if (location) return run('selectSource', location, existingId);
  });
  show();

  if (testing) {
    const { smoke } = await import('../../test/desktop-smoke.js');
    await smoke(window, () => window.loadURL(homePage), run,
      picker => { pickDirectory = picker; }, confirm => { confirmReset = confirm; },
      dispatch => { testDispatch = dispatch; });
    console.log(`Electron ${process.versions.electron}`);
    app.exit(0);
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
