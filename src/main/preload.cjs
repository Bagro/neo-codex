const { contextBridge, ipcRenderer } = require('electron');

const operations = [
  'shelf', 'chooseCodex', 'chooseSource', 'activate', 'language', 'theme', 'manuscriptAppearance', 'relink', 'resetSettings',
  'records', 'documents', 'changeDocument', 'changeRecord', 'saveEntity', 'boundBook', 'boundChapter', 'setupDefault', 'saveWorkspace', 'relationshipLayout', 'changeRelationshipLayout',
  'openStory', 'closeStory', 'storyBooks', 'availableBooks', 'closeBookPicker', 'storyCover', 'addBook',
  'removeBook', 'changeCodex', 'migration', 'migrate', 'layoutPreview', 'migrateLayout', 'managedImage', 'changeImage'
];
contextBridge.exposeInMainWorld('codex', {
  ...Object.fromEntries(operations.map(name => [name, (...args) => ipcRenderer.invoke('codex:' + name, ...args)])),
  onMenu: handler => { ipcRenderer.on('codex:menu', (_event, name, value) => handler(name, value)); },
  onAppearance: handler => { ipcRenderer.on('codex:appearance', (_event, value) => handler(value)); },
  onCloseRequest: handler => {
    ipcRenderer.on('codex:prepareClose', async (_event, id) => {
      const accepted = await Promise.resolve().then(handler).catch(() => false);
      await ipcRenderer.invoke('codex:finishClose', id, accepted === true);
    });
    return ipcRenderer.invoke('codex:closeReady');
  }
});
