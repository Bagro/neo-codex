import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { canonical, entry, fail, samePath, separate } from './paths.js';
import * as neo from './neo.js';
import { openStore, replace, snapshot } from './store.js';
import { workspacePreferences } from './workspace-preferences.js';

const settingsFile = ['settings.json'];
const languages = new Set(['en', 'sv']);
const themes = new Set(['system', 'dark', 'light']);
const legacyThemes = new Set(['paper', 'night']);
const manuscriptAppearances = new Set(['follow', 'paper']);
const sourceId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const emptySettings = () => ({ paths: {}, theme: 'system', manuscriptAppearance: 'follow' });

function readSettings(raw) {
  let value;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
  } catch {
    throw fail('malformed');
  }
  if (Number.isInteger(value?.version) && value.version > 1) throw fail('newer');
  const absolute = location => typeof location === 'string' && path.isAbsolute(location);
  const paths = value?.paths === undefined ? {} : value.paths;
  if (value?.version !== 1 || (value.codex !== undefined && !absolute(value.codex)) ||
    (value.active !== undefined && (typeof value.active !== 'string' || !sourceId.test(value.active))) ||
    (value.language !== undefined && !languages.has(value.language)) ||
    (value.theme !== undefined && !themes.has(value.theme) && !legacyThemes.has(value.theme)) ||
    (value.manuscriptAppearance !== undefined && !manuscriptAppearances.has(value.manuscriptAppearance)) ||
    !paths || typeof paths !== 'object' || Array.isArray(paths) ||
    Object.entries(paths).some(([id, location]) => !sourceId.test(id) || !absolute(location))) {
    throw fail('malformed');
  }
  const { version, ...settings } = value;
  if (settings.theme === undefined && settings.manuscriptAppearance === undefined) {
    settings.theme = 'dark';
    settings.manuscriptAppearance = 'paper';
  } else if (settings.theme === 'paper' || settings.theme === 'night') {
    const legacy = settings.theme;
    settings.theme = 'dark';
    if (settings.manuscriptAppearance === undefined) {
      settings.manuscriptAppearance = legacy === 'paper' ? 'paper' : 'follow';
    }
  }
  return { ...settings, paths };
}

function limitSourceWait(promise) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(fail('timeout')), 8000);
  })]).finally(() => clearTimeout(timer));
}

export async function workspace(profile, documents, { standalone = false } = {}) {
  const standardSource = path.join(documents, 'NEO Library');
  const defaultSource = await canonical(standardSource).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return standardSource;
  });
  const defaultCodex = path.join(documents, 'NEO Codex Library');
  let saved;
  let settings = emptySettings();
  let recovery;
  try {
    saved = await snapshot(profile, settingsFile, { guard: async () => {} });
    if (saved) settings = readSettings(saved);
  } catch (error) {
    recovery = {
      file: path.join(profile, settingsFile[0]),
      kind: ['malformed', 'newer'].includes(error.code) ? error.code : 'unreadable',
      canReset: !!saved && error.code === 'malformed'
    };
  }
  let tail = Promise.resolve();
  let setupSource;
  let setupCodex;
  let currentCodex;
  let pickerBooks;

  const exclusions = () => [profile, standardSource, defaultSource, ...Object.values(settings.paths)];
  const codexLocation = () => settings.codex || defaultCodex;
  const hasSavedLibrary = () => settings.codex || (!standalone && (settings.active && source(settings.active)));
  const storeOptions = { legacy: !standalone, backupDirectory: profile };
  const store = () => openStore(codexLocation(), exclusions, { ...storeOptions, create: false });
  const source = id => Object.hasOwn(settings.paths, id) ? settings.paths[id] : undefined;

  async function save(next) {
    if (isDeepStrictEqual(next, settings)) return;
    const bytes = Buffer.from(JSON.stringify({ version: 1, ...next }, null, 2) + '\n');
    await replace(profile, settingsFile, saved, bytes);
    saved = bytes;
    settings = next;
  }

  async function checkedSource(location, codex) {
    const root = await canonical(location);
    separate(root, profile);
    if (codex) separate(root, codex);
    await entry(root, [], true);
    return root;
  }

  async function overview() {
    const result = { language: settings.language, theme: settings.theme || 'system',
      manuscriptAppearance: settings.manuscriptAppearance || 'follow', recovery,
      hasCodex: Boolean(settings.codex), codexLocation: settings.codex, layoutBackupFolder: profile,
      stories: [], bindingProblems: [] };
    if (recovery) return result;
    if (!settings.codex) {
      result.suggestedCodex = await suggestedLibrary();
      return result;
    }
    const library = await store();
    const state = await library.load({ tolerateDirectoryError: true });
    result.bindingProblems = state.problems;
    result.needsMigration = state.data.version === 1 ? 'legacy'
      : state.data.version === 2 || state.migrationPending || state.layoutMixed ? 'layout' : undefined;
    result.sources = state.data.sources.map(id => {
      const location = source(id);
      const titles = state.bindings
        .filter(({ binding }) => binding.sourceId === id)
        .map(({ binding }) => binding.lastKnownTitle);
      const sampleTitles = [...new Set(titles.filter(Boolean))].sort((a, b) => a.localeCompare(b)).slice(0, 3);
      return {
        id,
        mapped: Boolean(location),
        location,
        folderName: location ? path.basename(location) : undefined,
        bookCount: titles.length,
        sampleTitles
      };
    });
    result.active = settings.active;
    const counts = new Map();
    for (const { binding } of state.bindings) {
      const membership = state.data.books?.[binding.id];
      if (membership?.active) counts.set(membership.owner, (counts.get(membership.owner) || 0) + 1);
    }
    result.libraryId = state.data.id;
    result.stories = Object.entries(state.data.codices || {}).filter(([, item]) => !item.deleted)
      .map(([id, { name, language, cover }]) => ({ id, title: name, bookCount: counts.get(id) || 0,
        revision: createHash('sha256').update(state.codexMetadata[id] ?? state.metadata).digest('hex'),
        ...(language ? { language } : {}),
        ...(cover ? { cover } : {}) }));
    return result;
  }

  async function suggestedLibrary() {
    if (await entry(defaultSource, [], true).then(() => true, () => false)) {
      return path.join(path.dirname(defaultSource), 'NEO Codex Library');
    }
    return defaultCodex;
  }

  async function scope({ bindings = false } = {}) {
    const selection = currentCodex;
    if (!selection) throw fail('conflict');
    const library = await store();
    const state = bindings ? await library.load({ tolerateDirectoryError: true }) : await library.loadMetadata();
    const codex = state.data.codices?.[selection.id];
    if (state.migrationPending || state.layoutMixed || state.data.version !== 3) throw fail('migrationRequired');
    if (selection !== currentCodex || state.data.id !== selection.libraryId ||
      !codex || codex.deleted) throw fail('conflict');
    return { library, state, id: selection.id, selection };
  }

  async function activeScan(library, state) {
    const active = state.data.sources.includes(settings.active) ? settings.active : undefined;
    const location = active && source(active);
    if (!location) return { configured: false, books: [], shelves: [], warnings: [] };
    try {
      return { configured: true, ...await limitSourceWait(checkedSource(location, library.root).then(neo.scan)) };
    } catch (error) {
      return { configured: true, books: [], shelves: [],
        warnings: [{ kind: error.code === 'timeout' ? 'timeout' : neo.issue(error) }] };
    }
  }

  async function storyBooks(picker = false) {
    const { library, state, id } = await scope({ bindings: true });
    const scan = await activeScan(library, state);
    const byFolder = new Map(state.bindings.filter(({ binding }) => binding.sourceId === settings.active)
      .map(({ binding }) => [binding.folderId, binding]));
    const memberships = state.data.books;
    const owned = binding => memberships[binding?.id]?.active && memberships[binding.id].owner === id;
    const online = new Set(scan.books.map(book => book.id));
    const books = scan.books.flatMap(book => {
      const binding = byFolder.get(book.id);
      if (!picker && !owned(binding)) return [];
      const membership = memberships[binding?.id];
      return [{ ...book, bindingId: binding?.id, online: true, member: Boolean(owned(binding)),
        otherCodex: membership?.active && membership.owner !== id ? state.data.codices[membership.owner]?.name : undefined }];
    });
    if (!picker) books.push(...state.bindings.filter(({ binding }) => owned(binding) &&
      (binding.sourceId !== settings.active || !online.has(binding.folderId))).map(({ binding }) =>
      ({ id: binding.folderId, bindingId: binding.id, title: binding.lastKnownTitle, online: false })));
    const visible = new Set(books.filter(book => book.online).map(book => book.id));
    const shelves = scan.shelves.map(shelf => ({ ...shelf, bookIds: shelf.bookIds.filter(id => visible.has(id)) }))
      .filter(shelf => shelf.bookIds.length);
    const warnings = picker ? scan.warnings : scan.warnings.filter(item => !item.id ||
      state.bindings.some(({ binding }) => owned(binding) && binding.sourceId === settings.active &&
        binding.folderId === item.id));
    if (!picker && !state.problems.length) {
      const renamed = scan.books.filter(book => {
        const binding = byFolder.get(book.id);
        return owned(binding) && book.title && book.title !== binding.lastKnownTitle;
      });
      if (renamed.length) {
        try {
          await library.syncBindings(state, settings.active, renamed, { discover: false });
        } catch (error) {
          if (!['conflict', 'bindingBlocked', 'hardLinksUnsupported'].includes(error.code)) throw error;
          warnings.push({ kind: error.code });
        }
      }
    }
    return { ...scan, shelves, books, warnings, active: settings.active, bindingProblems: state.problems,
      relinkable: picker ? state.bindings.filter(({ binding }) => owned(binding) &&
        binding.sourceId === settings.active && !online.has(binding.folderId)).map(({ binding }) =>
        ({ bindingId: binding.id, title: binding.lastKnownTitle })) : [],
      relinkTargets: !picker || state.problems.length ? [] : scan.books.filter(book => !byFolder.has(book.id))
        .map(({ id, title }) => ({ id, title })) };
  }

  async function scopedBound(method, codexId, bindingId, ...args) {
    const { library, state, id, selection } = await scope({ bindings: true });
    if (codexId !== id) throw fail('conflict');
    if (!state.bindings.some(({ binding }) => binding.id === bindingId)) throw fail('missing');
    const binding = await library.boundSource(state.data.id, bindingId, id);
    if (selection !== currentCodex) throw fail('conflict');
    if (binding.sourceId !== settings.active) throw fail('missing');
    return readSource(method, binding.folderId, ...args);
  }

  async function shelf(initialScan) {
    const result = { language: settings.language, theme: settings.theme || 'system',
      manuscriptAppearance: settings.manuscriptAppearance || 'follow', sources: [],
      active: null, hasCodex: false, books: [], shelves: [], warnings: [], bindingProblems: [],
      relinkTargets: [], recovery };
    if (recovery) return result;
    const suggestSource = async () => {
      if (await entry(defaultSource, [], true).then(() => true, () => false)) {
        result.defaultSource = defaultSource;
      }
    };
    if (!hasSavedLibrary()) {
      await suggestSource();
      return result;
    }
    const library = await store();
    result.hasCodex = true;
    let state = await library.load();
    result.bindingProblems = state.problems;
    result.sources = state.data.sources.map(id => ({
      id, mapped: !!source(id),
      title: state.bindings.find(item => item.binding.sourceId === id && item.binding.lastKnownTitle)
        ?.binding.lastKnownTitle || ''
    }));
    const active = state.data.sources.includes(settings.active) ? settings.active : state.data.sources[0];
    result.active = active || null;
    if (active && source(active) && settings.active !== active) await save({ ...settings, active });
    if (!active) {
      await suggestSource();
      return result;
    }
    let found = [];
    if (source(active)) {
      try {
        const scan = initialScan || await limitSourceWait(
          checkedSource(source(active), library.root).then(neo.scan));
        found = scan.books;
        result.shelves = scan.shelves;
        result.warnings = scan.warnings;
      } catch (error) {
        result.warnings.push({ kind: error.code === 'timeout' ? 'timeout' : neo.issue(error) });
      }
    }
    let occupied = [];
    if (found.length && !state.problems.length) {
      const bound = new Set(state.bindings.filter(item => item.binding.sourceId === active)
        .map(item => item.binding.folderId));
      const present = new Set(found.map(book => book.id));
      const hasMissing = [...bound].some(id => !present.has(id));
      try {
        occupied = await library.syncBindings(state, active, found, { discover: !hasMissing });
      } catch (error) {
        if (!['conflict', 'bindingBlocked', 'hardLinksUnsupported'].includes(error.code)) throw error;
        result.warnings.push({ kind: error.code });
      }
      state = await library.load();
    }
    result.bindingProblems = [...state.problems, ...occupied];
    const bindings = state.bindings.filter(item => item.binding.sourceId === active).map(item => item.binding);
    const byFolder = new Map(bindings.map(binding => [binding.folderId, binding]));
    const online = new Set(found.map(book => book.id));
    result.books = found.map(book => {
      const binding = byFolder.get(book.id);
      return { ...book, title: book.title || binding?.lastKnownTitle, bindingId: binding?.id, online: true };
    });
    result.books.push(...bindings.filter(binding => !online.has(binding.folderId)).map(binding => ({
      id: binding.folderId, bindingId: binding.id, title: binding.lastKnownTitle, online: false
    })));
    result.relinkTargets = state.problems.length ? [] : found.filter(book => !byFolder.has(book.id));
    const occupiedIds = new Set(occupied.map(problem => problem.folderId));
    for (const book of result.books) {
      book.canBind = book.online && !book.bindingId && !state.problems.length && !occupiedIds.has(book.id);
    }
    return result;
  }

  async function validateSource(root) {
    const found = await limitSourceWait(neo.scan(root));
    if (!found.books.length && found.warnings.some(warning => !warning.id)) throw fail('invalidSource');
    return found;
  }

  async function prepareSource(location = defaultSource) {
    if (hasSavedLibrary()) throw fail('conflict');
    setupSource = setupCodex = undefined;
    const root = await checkedSource(location);
    await validateSource(root);
    setupSource = root;
    return { source: root, codex: path.join(path.dirname(root), 'NEO Codex Library') };
  }

  async function setupLocations(location) {
    if (!setupSource || hasSavedLibrary()) throw fail('conflict');
    const codex = await canonical(location);
    return { codex, root: await checkedSource(setupSource, codex) };
  }

  const suggestedCodex = () => setupSource && path.join(path.dirname(setupSource), 'NEO Codex Library');

  async function inspectCodex(location = suggestedCodex()) {
    const { codex, root } = await setupLocations(location);
    let sources = [];
    try {
      const library = await openStore(codex, () => [...exclusions(), root], { create: false });
      const state = await library.load();
      sources = state.data.sources.map(id => ({
        id, title: state.bindings.find(item => item.binding.sourceId === id && item.binding.lastKnownTitle)
          ?.binding.lastKnownTitle || ''
      }));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    setupCodex = codex;
    return { location: codex, sources };
  }

  async function connect(library, state, root, found, existingId) {
    const mapped = state.data.sources.find(id => source(id) && samePath(source(id), root));
    if (existingId && (!state.data.sources.includes(existingId) || (mapped && mapped !== existingId))) {
      throw fail('conflict');
    }
    const id = existingId || mapped || await library.addSource(state);
    await save({ ...settings, codex: library.root, active: id, paths: { ...settings.paths, [id]: root } });
    return standalone ? overview() : shelf(found);
  }

  async function configure(existingId) {
    if (!setupCodex || (existingId !== undefined && existingId !== 'new' &&
      (typeof existingId !== 'string' || !sourceId.test(existingId)))) throw fail('conflict');
    const { codex, root } = await setupLocations(setupCodex);
    if (codex !== setupCodex) throw fail('unsafe');
    const found = await validateSource(root);
    const library = await openStore(codex, () => [...exclusions(), root], { ...storeOptions, create: !existingId });
    const state = await library.load();
    if (!existingId && state.data.sources.length) throw fail('conflict');
    const result = await connect(library, state, root, found, existingId === 'new' ? undefined : existingId);
    setupSource = setupCodex = undefined;
    return result;
  }

  async function selectSource(location = defaultSource, existingId) {
    if (!hasSavedLibrary()) throw fail('conflict');
    const root = await checkedSource(location, await canonical(codexLocation()));
    const found = await validateSource(root);
    const library = await store();
    return connect(library, await library.load(), root, found, existingId);
  }

  async function readSource(method, ...args) {
    const location = source(settings.active);
    if (!location) throw fail('missing');
    return limitSourceWait(canonical(codexLocation())
      .then(codex => checkedSource(location, codex))
      .then(root => method(root, ...args)));
  }

  async function readBound(method, libraryId, id, ...args) {
    const library = await store();
    const binding = await library.boundSource(libraryId, id);
    const location = source(binding.sourceId);
    if (!location) throw fail('missing');
    return limitSourceWait(checkedSource(location, library.root)
      .then(root => method(root, binding.folderId, ...args)));
  }

  const operations = {
    preferences: () => ({
      language: settings.language,
      theme: settings.theme,
      manuscriptAppearance: settings.manuscriptAppearance
    }),
    shelf: () => standalone ? overview() : shelf(),
    openStory: async storyId => {
      const state = await (await store()).load({ tolerateDirectoryError: true });
      if (state.migrationPending || state.layoutMixed || (standalone && state.data.version !== 3)) throw fail('migrationRequired');
      if (typeof storyId !== 'string' || !Object.hasOwn(state.data.codices || {}, storyId) ||
        state.data.codices[storyId].deleted) throw fail('conflict');
      pickerBooks = undefined;
      const libraryId = state.data.id;
      const codex = state.data.codices[storyId];
      currentCodex = { id: storyId, libraryId };
      return {
        libraryId,
        preferences: workspacePreferences(settings.workspaces?.[libraryId]?.[storyId]),
        codex: {
          id: storyId,
          title: codex.name,
          ...(codex.language ? { language: codex.language } : {}),
          ...(codex.cover ? { cover: codex.cover } : {})
        },
        revision: createHash('sha256').update(state.codexMetadata[storyId] ?? state.metadata).digest('hex')
      };
    },
    saveWorkspace: async (libraryId, storyId, preferences) => {
      if (!currentCodex || libraryId !== currentCodex.libraryId || storyId !== currentCodex.id) return;
      const workspaces = { ...settings.workspaces };
      workspaces[libraryId] = { ...workspaces[libraryId], [storyId]: workspacePreferences(preferences) };
      await save({ ...settings, workspaces });
    },
    closeStory: () => { currentCodex = undefined; pickerBooks = undefined; },
    closeBookPicker: () => { pickerBooks = undefined; },
    storyBooks: () => { pickerBooks = undefined; return storyBooks(); },
    availableBooks: async () => {
      const result = await storyBooks(true);
      pickerBooks = new Set(result.books.map(book => book.id));
      return result;
    },
    storyCover: async (folderId, bindingId) => {
      if (bindingId === undefined) {
        const choices = pickerBooks;
        if (!choices?.has(folderId)) throw fail('conflict');
        const { selection } = await scope();
        if (selection !== currentCodex || choices !== pickerBooks) throw fail('conflict');
        return readSource(neo.readCover, folderId);
      }
      return scopedBound(neo.readCover, currentCodex?.id, bindingId);
    },
    addBook: async folderId => {
      const { library, state, id } = await scope({ bindings: true });
      if (!pickerBooks?.has(folderId)) throw fail('conflict');
      const book = await readSource(neo.readBook, folderId);
      const bound = state.bindings.find(({ binding }) =>
        binding.sourceId === settings.active && binding.folderId === folderId);
      if (!bound && (await library.syncBindings(state, settings.active, [book])).length) throw fail('bindingOccupied');
      const fresh = bound || (await library.load()).bindings.find(({ binding }) =>
        binding.sourceId === settings.active && binding.folderId === folderId);
      if (!fresh) throw fail('missing');
      await library.membership(id, fresh.binding.id, true);
      return storyBooks(true);
    },
    removeBook: async bindingId => {
      const { library, id } = await scope();
      await library.membership(id, bindingId, false);
      return storyBooks();
    },
    managedImage: async (libraryId, codexId, entityId, imageId) => {
      if (!standalone || (currentCodex ? (currentCodex.id !== codexId || currentCodex.libraryId !== libraryId)
        : entityId !== null)) throw fail('conflict');
      return (await store()).managedImage(libraryId, codexId, entityId, imageId);
    },
    changeImage: async (libraryId, codexId, entityId, expected, action, optimize) => {
      if (!standalone || (currentCodex ? (currentCodex.id !== codexId || currentCodex.libraryId !== libraryId)
        : entityId !== null)) throw fail('conflict');
      return (await store()).changeImage(libraryId, codexId, entityId, expected, action, optimize);
    },
    changeCodex: async (id, name, options) => {
      const codexId = await (await store()).changeCodex(id, name, options);
      if (name === null && currentCodex?.id === id) operations.closeStory();
      return codexId;
    },
    migration: async () => (await store()).migration(),
    migrate: async plan => { await (await store()).migrate(plan); return overview(); },
    layoutPreview: async () => (await store()).layoutPreview(),
    migrateLayout: async plan => {
      const layoutBackup = await (await store()).migrateLayout(plan);
      return { ...(await overview()), layoutBackup };
    },
    setupLocation: suggestedLibrary,
    setupDefault: async () => operations.chooseCodex(await suggestedLibrary()),
    prepareSource, inspectCodex, configure, suggestedCodex, suggestedSource: () => defaultSource,
    resetSettings: async () => {
      if (!recovery?.canReset) throw fail('conflict');
      const backup = ['settings-backup-' + randomUUID() + '.json'];
      await replace(profile, backup, null, saved);
      const next = emptySettings();
      const bytes = Buffer.from(JSON.stringify({ version: 1, ...next }, null, 2) + '\n');
      await replace(profile, settingsFile, saved, bytes);
      saved = bytes;
      settings = next;
      recovery = undefined;
      operations.closeStory();
      return { ...(await operations.shelf()), settingsBackup: path.join(profile, backup[0]) };
    },
    chooseCodex: async location => {
      const library = await openStore(location, exclusions, storeOptions);
      const state = await library.load({ tolerateDirectoryError: true });
      const active = state.data.sources.includes(settings.active) ? settings.active
        : standalone ? state.data.sources.find(id => source(id)) : undefined;
      await save({ ...settings, codex: library.root, active });
      operations.closeStory();
      return operations.shelf();
    },
    selectSource: async (...args) => {
      pickerBooks = undefined;
      return selectSource(...args);
    },
    activate: async id => {
      if (!(await (await store()).load()).data.sources.includes(id)) throw fail('missing');
      await save({ ...settings, active: id });
      return standalone ? overview() : shelf();
    },
    language: async language => {
      if (!languages.has(language)) throw fail('malformed');
      await save({ ...settings, language });
    },
    theme: async theme => {
      if (!themes.has(theme)) throw fail('malformed');
      await save({ ...settings, theme });
    },
    manuscriptAppearance: async manuscriptAppearance => {
      if (!manuscriptAppearances.has(manuscriptAppearance)) throw fail('malformed');
      await save({ ...settings, manuscriptAppearance });
    },
    book: id => readSource(neo.readBook, id),
    chapter: (id, chapter) => readSource(neo.readChapter, id, chapter),
    cover: id => readSource(neo.readCover, id),
    records: async () => {
      const { library, id } = standalone ? await scope() : { library: await store() };
      const catalog = await library.records(id);
      catalog.books = catalog.books.map(binding => ({ ...binding,
        mapped: !!source(binding.sourceId) && (!standalone || binding.sourceId === settings.active) }));
      return catalog;
    },
    relationshipLayout: async (libraryId, codexId) => {
      const { library, state, id } = await scope();
      if (id !== codexId || state.data.id !== libraryId) throw fail('conflict');
      return library.relationshipLayout(libraryId, id);
    },
    changeRelationshipLayout: async (libraryId, codexId, expected, move) => {
      const { library, state, id } = await scope();
      if (id !== codexId || state.data.id !== libraryId) throw fail('conflict');
      return library.changeRelationshipLayout(libraryId, id, expected, move);
    },
    documents: async libraryId => {
      const { library, state, id } = await scope();
      if (id !== libraryId) throw fail('conflict');
      return library.documents(state.data.id, id);
    },
    changeDocument: async (libraryId, documentId, expected, fields, carried) => {
      const { library, state, id } = await scope();
      if (id !== libraryId) throw fail('conflict');
      return library.changeDocument(state.data.id, id, documentId, expected, fields, carried);
    },
    changeRecord: async (libraryId, collection, recordId, expected, fields) => {
      if (!standalone) return (await store()).changeRecord(libraryId, collection, recordId, expected, fields);
      const { library, state, id } = await scope();
      if (id !== libraryId) throw fail('conflict');
      return library.changeRecord(state.data.id, collection, recordId, expected, fields, { codexId: id });
    },
    saveEntity: async (libraryId, recordId, expected, fields, replacementFor) => {
      if (!standalone) return (await store()).changeRecord(libraryId, 'entities', recordId, expected, fields,
        { receipt: true, replacementFor });
      const { library, state, id } = await scope();
      if (id !== libraryId) throw fail('conflict');
      return library.changeRecord(state.data.id, 'entities', recordId, expected, fields,
        { codexId: id, receipt: true, replacementFor });
    },
    boundBook: (...args) => (standalone ? scopedBound : readBound)(neo.readBook, ...args),
    boundChapter: (...args) => (standalone ? scopedBound : readBound)(neo.readChapter, ...args),
    bind: async id => {
      const library = await store();
      const state = await library.load();
      const book = await readSource(neo.readBook, id);
      if (state.problems.length) throw fail('bindingBlocked');
      if ((await library.syncBindings(state, settings.active, [book])).length) throw fail('bindingOccupied');
      return shelf();
    },
    relink: async (bindingId, folderId) => {
      const library = await store();
      const state = await library.load();
      const binding = state.bindings.find(item => item.binding.id === bindingId)?.binding;
      if (binding?.sourceId !== settings.active) throw fail('conflict');
      if (standalone) {
        if (!pickerBooks?.has(folderId)) throw fail('conflict');
        const { id } = await scope();
        const membership = state.data.books[bindingId];
        if (!membership?.active || membership.owner !== id) throw fail('recordReference');
      }
      const book = await readSource(neo.readBook, folderId);
      if (standalone) {
        const scan = await activeScan(library, state);
        if (scan.books.some(book => book.id === binding.folderId)) throw fail('conflict');
      }
      await library.relink(state, bindingId, folderId, book.title);
      return standalone ? storyBooks(true) : shelf();
    }
  };

  return (operation, ...args) => {
    const execute = () => {
      if (recovery && !['preferences', 'shelf', 'resetSettings'].includes(operation)) throw fail('settingsRecovery');
      return operations[operation](...args);
    };
    if (['book', 'chapter', 'cover', 'boundBook', 'boundChapter', 'storyCover'].includes(operation)) {
      return tail.then(execute);
    }
    const job = tail.then(execute);
    tail = job.catch(() => {});
    return job;
  };
}
