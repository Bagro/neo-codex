import { app, BrowserWindow, dialog, ipcMain, protocol, session } from 'electron';
import { lstatSync, mkdirSync, realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { separate } from './paths.js';
import { workspace } from './workspace.js';
import { issue } from './neo.js';

const homePage = 'codex://app/index.html';
const ui = fileURLToPath(new URL('../ui/', import.meta.url));
const exposed = new Set(['index.html', 'app.js', 'prose.js', 'cover.js', 'styles.css',
  'locales/en.json', 'locales/sv.json']);
const mime = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css',
  '.json': 'application/json' };
const publicErrors = new Set(['conflict', 'overlap', 'newer', 'invalidSource', 'timeout', 'nonempty']);
const testing = !app.isPackaged && process.env.NEO_CODEX_DESKTOP_TEST === '1';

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
    if (canonicalStartup(directory) !== directory) throw new Error('Invalid runtime directory');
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
  protocol.handle('codex', async request => {
    const url = new URL(request.url);
    const name = url.pathname.slice(1);
    if (url.host !== 'app' || !exposed.has(name)) return new Response(null, { status: 404 });
    return new Response(await readFile(path.join(ui, name)), {
      headers: { 'Content-Type': mime[path.extname(name)] + '; charset=utf-8' }
    });
  });
  const webSession = session.defaultSession;
  webSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  webSession.setPermissionCheckHandler(() => false);
  webSession.on('will-download', event => event.preventDefault());
  webSession.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !details.url.startsWith('codex://app/') && !details.url.startsWith('data:image/') });
  });

  // Preserve a usable window and localized error when machine settings cannot be read.
  const available = await workspace(profile, documents).then(run => ({ run }), error => ({ error }));
  let window;
  function show() {
    window = new BrowserWindow({
      width: 1060, height: 760, minWidth: 400, minHeight: 470, show: false,
      backgroundColor: '#f5f2eb', autoHideMenuBar: true,
      icon: fileURLToPath(new URL('../assets/icon.png', import.meta.url)),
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
  function handle(name, handler) {
    ipcMain.handle('codex:' + name, async (event, ...args) => {
      if (event.sender !== window?.webContents || event.senderFrame !== window.webContents.mainFrame ||
        event.senderFrame.url !== homePage) return { error: 'unsafe' };
      try {
        if (available.error) throw available.error;
        return { value: await handler(...args) };
      } catch (error) {
        if (testing) console.error(`Desktop IPC codex:${name} failed`, error);
        return { error: publicErrors.has(error.code) ? error.code : issue(error) };
      }
    });
  }
  const run = (...args) => available.run(...args);
  const choose = async () => {
    const result = await dialog.showOpenDialog(window, { properties: ['openDirectory'] });
    return result.filePaths[0];
  };
  for (const name of ['shelf', 'activate', 'language', 'book', 'chapter', 'cover', 'relink', 'bind']) {
    handle(name, (...args) => run(name, ...args));
  }
  handle('chooseCodex', async () => {
    const location = await choose();
    if (location) return run('chooseCodex', location);
  });
  handle('chooseSource', async existingId => {
    const location = await choose();
    if (location) return run('selectSource', location, existingId);
  });
  handle('defaultSource', () => run('selectSource'));
  show();

  if (testing) {
    const { smoke } = await import('../../test/desktop-smoke.js');
    await smoke(window, () => window.loadURL(homePage), run);
    console.log(`Desktop checks passed (Electron ${process.versions.electron})`);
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
