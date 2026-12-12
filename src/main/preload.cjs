const { contextBridge, ipcRenderer } = require('electron');

const operations = [
  'shelf', 'chooseCodex', 'chooseSource', 'activate', 'language', 'theme',
  'prepareSource', 'pickSetupSource', 'inspectCodex', 'pickSetupCodex', 'configure', 'selectSource',
  'book', 'chapter', 'cover', 'relink', 'bind', 'resetSettings',
  'records', 'changeRecord', 'saveEntity', 'boundBook', 'boundChapter'
];
contextBridge.exposeInMainWorld('codex', {
  ...Object.fromEntries(operations.map(name => [name, (...args) => ipcRenderer.invoke('codex:' + name, ...args)])),
  onMenu: handler => { ipcRenderer.on('codex:menu', (_event, name, value) => handler(name, value)); }
});
