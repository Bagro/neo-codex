import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { canonical, entry, fail, samePath, separate } from './paths.js';
import * as neo from './neo.js';
import { openStore, replace, snapshot } from './store.js';

const settingsFile = ['settings.json'];
const languages = new Set(['en', 'sv']);
const themes = new Set(['paper', 'night', 'light']);

function limitSourceWait(promise) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(fail('timeout')), 8000);
  })]).finally(() => clearTimeout(timer));
}

export async function workspace(profile, documents) {
  const defaultSource = await canonical(path.join(documents, 'NEO Library'));
  const defaultCodex = path.join(documents, 'NEO Codex Library');
  let saved = await snapshot(profile, settingsFile);
  const loaded = saved ? JSON.parse(saved.toString('utf8')) : {};
  if (!loaded || typeof loaded !== 'object' || Array.isArray(loaded) ||
    (saved && loaded.version !== 1)) throw fail('malformed');
  let settings = { language: loaded.language, theme: loaded.theme, codex: loaded.codex, active: loaded.active,
    paths: Object.fromEntries(Object.entries(loaded.paths || {}).filter(([, value]) =>
      typeof value === 'string' && path.isAbsolute(value))) };
  if (settings.codex && !path.isAbsolute(settings.codex)) throw fail('malformed');
  let tail = Promise.resolve();
  let setupSource;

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
      active: null, hasCodex: false, books: [], shelves: [], warnings: [], relinkTargets: [] };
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
    if (found.length) {
      const bound = new Set(state.bindings.filter(item => item.binding.sourceId === active)
        .map(item => item.binding.folderId));
      const present = new Set(found.map(book => book.id));
      const hasMissing = [...bound].some(id => !present.has(id));
      await library.syncBindings(state, active, hasMissing ? found.filter(book => bound.has(book.id)) : found);
      state = await library.load();
    }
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
    result.relinkTargets = found.filter(book => !byFolder.has(book.id));
    return result;
  }

  async function validateSource(root) {
    const found = await limitSourceWait(neo.scan(root));
    if (!found.books.length && found.warnings.some(warning => !warning.id)) throw fail('invalidSource');
    return found;
  }

  async function prepareSource(location = defaultSource) {
    if (hasSavedLibrary()) throw fail('conflict');
    setupSource = undefined;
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

  async function inspectCodex(location) {
    const { codex, root } = await setupLocations(location);
    try {
      const library = await openStore(codex, () => [...exclusions(), root], { create: false });
      const state = await library.load();
      return state.data.sources.map(id => ({
        id, title: state.bindings.find(item => item.binding.sourceId === id && item.binding.lastKnownTitle)
          ?.binding.lastKnownTitle || ''
      }));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return [];
    }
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

  async function configure(location, existingId) {
    const { codex, root } = await setupLocations(location);
    const found = await validateSource(root);
    const library = await openStore(codex, () => [...exclusions(), root], { create: !existingId });
    const state = await library.load();
    if (!existingId && state.data.sources.length) throw fail('conflict');
    const result = await connect(library, state, root, found, existingId === 'new' ? undefined : existingId);
    setupSource = undefined;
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

  const operations = {
    preferences: () => ({ language: settings.language, theme: settings.theme }),
    shelf: () => shelf(),
    prepareSource, inspectCodex, configure,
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
    bind: async id => {
      const library = await store();
      const state = await library.load();
      const book = await readSource(neo.readBook, id);
      await library.syncBindings(state, settings.active, [book]);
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
    if (['book', 'chapter', 'cover'].includes(operation)) {
      return tail.then(() => operations[operation](...args));
    }
    const job = tail.then(() => operations[operation](...args));
    tail = job.catch(() => {});
    return job;
  };
}
