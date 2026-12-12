const { contextBridge, ipcRenderer } = require('electron');

const operations = [
  'shelf', 'chooseCodex', 'chooseSource', 'language', 'theme', 'relink', 'resetSettings',
  'records', 'changeRecord', 'saveEntity', 'boundBook', 'boundChapter', 'setupDefault', 'saveWorkspace',
  'openStory', 'closeStory', 'storyBooks', 'availableBooks', 'closeBookPicker', 'storyCover', 'addBook',
  'removeBook', 'changeCodex', 'migration', 'migrate'
];
contextBridge.exposeInMainWorld('codex', {
  ...Object.fromEntries(operations.map(name => [name, (...args) => ipcRenderer.invoke('codex:' + name, ...args)])),
  onMenu: handler => { ipcRenderer.on('codex:menu', (_event, name, value) => handler(name, value)); }
});
