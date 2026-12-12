import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { canonical, entry, fail, samePath, separate } from './paths.js';
import * as neo from './neo.js';
import { openStore, replace, snapshot } from './store.js';

const settingsFile = ['settings.json'];
const languages = new Set(['en', 'sv']);
const themes = new Set(['paper', 'night', 'light']);
const sourceId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const emptySettings = () => ({ paths: {} });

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
    (value.theme !== undefined && !themes.has(value.theme)) ||
    !paths || typeof paths !== 'object' || Array.isArray(paths) ||
    Object.entries(paths).some(([id, location]) => !sourceId.test(id) || !absolute(location))) {
    throw fail('malformed');
  }
  const { version, ...settings } = value;
  return { ...settings, paths };
}

function limitSourceWait(promise) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(fail('timeout')), 8000);
  })]).finally(() => clearTimeout(timer));
}

export async function workspace(profile, documents) {
  const defaultSource = await canonical(path.join(documents, 'NEO Library'));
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

  const exclusions = () => [profile, defaultSource, ...Object.values(settings.paths)];
  const codexLocation = () => settings.codex || defaultCodex;
  const hasSavedLibrary = () => settings.codex || (settings.active && source(settings.active));
  const store = () => openStore(codexLocation(), exclusions, { create: false });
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

  async function shelf(initialScan) {
    const result = { language: settings.language, theme: settings.theme || 'paper', sources: [],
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
    return shelf(found);
  }

  async function configure(existingId) {
    if (!setupCodex || (existingId !== undefined && existingId !== 'new' &&
      (typeof existingId !== 'string' || !sourceId.test(existingId)))) throw fail('conflict');
    const { codex, root } = await setupLocations(setupCodex);
    if (codex !== setupCodex) throw fail('unsafe');
    const found = await validateSource(root);
    const library = await openStore(codex, () => [...exclusions(), root], { create: !existingId });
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
    if (!source(settings.active)) throw fail('missing');
    return limitSourceWait(canonical(codexLocation())
      .then(codex => checkedSource(source(settings.active), codex))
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
    preferences: () => ({ language: settings.language, theme: settings.theme }),
    shelf: () => shelf(),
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
      return { ...(await shelf()), settingsBackup: path.join(profile, backup[0]) };
    },
    chooseCodex: async location => {
      const library = await openStore(location, exclusions);
      const state = await library.load();
      const active = state.data.sources.includes(settings.active) ? settings.active : undefined;
      await save({ ...settings, codex: library.root, active });
      return shelf();
    },
    selectSource,
    activate: async id => {
      if (!(await (await store()).load()).data.sources.includes(id)) throw fail('missing');
      await save({ ...settings, active: id });
      return shelf();
    },
    language: async language => {
      if (!languages.has(language)) throw fail('malformed');
      await save({ ...settings, language });
    },
    theme: async theme => {
      if (!themes.has(theme)) throw fail('malformed');
      await save({ ...settings, theme });
    },
    book: id => readSource(neo.readBook, id),
    chapter: (id, chapter) => readSource(neo.readChapter, id, chapter),
    cover: id => readSource(neo.readCover, id),
    records: async () => {
      const catalog = await (await store()).records();
      catalog.books = catalog.books.map(binding => ({ ...binding, mapped: !!source(binding.sourceId) }));
      return catalog;
    },
    changeRecord: async (libraryId, collection, id, expected, fields) =>
      (await store()).changeRecord(libraryId, collection, id, expected, fields),
    saveEntity: async (libraryId, id, expected, fields, replacementFor) =>
      (await store()).changeRecord(libraryId, 'entities', id, expected, fields, { receipt: true, replacementFor }),
    boundBook: (...args) => readBound(neo.readBook, ...args),
    boundChapter: (...args) => readBound(neo.readChapter, ...args),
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
      const book = await readSource(neo.readBook, folderId);
      await library.relink(state, bindingId, folderId, book.title);
      return shelf();
    }
  };

  return (operation, ...args) => {
    const execute = () => {
      if (recovery && !['preferences', 'shelf', 'resetSettings'].includes(operation)) throw fail('settingsRecovery');
      return operations[operation](...args);
    };
    if (['book', 'chapter', 'cover', 'boundBook', 'boundChapter'].includes(operation)) {
      return tail.then(execute);
    }
    const job = tail.then(execute);
    tail = job.catch(() => {});
    return job;
  };
}
