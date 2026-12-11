const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('codex', Object.fromEntries([
  'shelf', 'chooseCodex', 'chooseSource', 'defaultSource', 'activate', 'language',
  'book', 'chapter', 'cover', 'relink', 'bind'
].map(name => [name, (...args) => ipcRenderer.invoke('codex:' + name, ...args)])));
