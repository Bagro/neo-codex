import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { codexBytes, libraryBytes, libraryData } from './codices.js';
import { inspectImage, storedBytes } from './image-format.js';
import { canonical, component, entry, fail, samePath, separate } from './paths.js';
import { ensureDirectory, fileRevision, replace, revision, sameEntry, snapshot } from './portable-files.js';
import { collections, parseVersioned, uuid } from './records.js';

export const layoutJournal = '.codex-layout-migration.json';
export const layoutIgnore = ['/.codex-publish-*.tmp', '/books/.codex-publish-*.tmp', '/' + layoutJournal, '/codices/*/.codex-publish-*.tmp',
  '/codices/*/*/.codex-publish-*.tmp'];
const obsolete = new Set([...collections, 'images']);
const inProgress = new Set();
const digest = value => revision(JSON.stringify(value));
const publication = /^\.codex-publish-[0-9a-f]{64}-[0-9a-f-]{36}\.tmp$/u;
const hex = /^[0-9a-f]{64}$/u;
const readFile = (root, name, guard) => snapshot(root, name.split('/'), { guard });

function problem(code, file) {
  return Object.assign(fail(code), { details: { file } });
}

// Inventory the portable library, including recovery files and user additions. Git
// administration is external to the data backup. A null hash denotes a directory.
async function inventory(root, { skip = new Set(), staging = false } = {}) {
  const files = new Map();
  async function visit(parts) {
    const { location } = await entry(root, parts, true);
    const folded = new Set();
    for (const name of (await fs.readdir(location)).sort()) {
      if (!parts.length && skip.has(name)) continue;
      const child = [...parts, name];
      const key = child.join('/');
      const portableName = name.normalize('NFC').toLowerCase();
      if (!component(name) || folded.has(portableName)) throw problem('layoutConflict', key);
      folded.add(portableName);
      try {
        const info = await fs.lstat(path.join(location, name));
        if (info.isDirectory()) {
          files.set(key, null);
          await visit(child);
        } else {
          const hash = await fileRevision(root, child);
          if (!hash) throw fail('migrationChanged');
          // An interrupted publication can leave its private, single-link staging file.
          if (!staging || !publication.test(name)) files.set(key, hash);
        }
      } catch (error) {
        if (error.details) throw error;
        throw problem(error.code === 'unsafe' ? 'unsafe' : 'layoutUnreadable', key);
      }
    }
  }
  await visit([]);
  return files;
}

const inventoryRevision = files => digest([...files].sort(([a], [b]) => a < b ? -1 : Number(a > b)));

function compareFiles(actual, expected, exact = true) {
  for (const [file, hash] of actual) {
    if (!expected.has(file) || expected.get(file) !== hash) throw problem('layoutConflict', file);
  }
  if (exact) for (const file of expected.keys()) {
    if (!actual.has(file)) throw problem('layoutConflict', file);
  }
}

function addDestination(destinations, file, item) {
  const parts = file.split('/');
  for (let i = 1; i < parts.length; i++) destinations.set(parts.slice(0, i).join('/'), null);
  if (destinations.has(file)) throw problem('layoutConflict', file);
  destinations.set(file, item);
}

function graph(state, catalog) {
  return {
    id: state.data.id,
    sources: [...state.data.sources].sort(),
    codices: state.data.codices,
    memberships: state.data.books,
    bindings: state.bindings.map(({ binding }) => binding),
    records: Object.fromEntries(collections.map(collection => [collection, catalog[collection]
      .map(({ record, owner }) => ({ record, owner })).sort((a, b) => a.record.id.localeCompare(b.record.id))]))
  };
}

function unresolvedCount(state, catalog) {
  const books = new Set(state.bindings.map(({ binding }) => binding.id));
  const owned = Object.fromEntries(collections.map(collection => [collection,
    new Map(catalog[collection].map(({ record, owner }) => [record.id, owner]))]));
  let count = Object.keys(state.data.books).filter(id => !books.has(id)).length;
  function check(collection, ids, owner) {
    for (const id of ids) if (id && owned[collection].get(id) !== owner) count++;
  }
  for (const { record, owner } of catalog.entities) {
    count += record.bookIds.filter(id => !books.has(id)).length;
    check('categories', [record.categoryId], owner);
    check('manuscript', record.manuscriptIds || [], owner);
  }
  for (const { record, owner } of catalog.relationships) check('entities', record.entityIds, owner);
  for (const { record, owner } of catalog.timelines) {
    check('entities', [record.entityId], owner);
    for (const id of record.entryIds) if (owned.entities.get(id) !== owner && owned.manuscript.get(id) !== owner) count++;
  }
  for (const { record } of catalog.manuscript) if (!books.has(record.target.bookId)) count++;
  return count;
}

async function sourcePlan(root, files, inspect) {
  const { state, catalog } = await inspect();
  if (state.data.version !== 2) throw fail('migrationChanged');
  const problems = [...state.problems, ...catalog.problems];
  try {
    await readFile(root, '.gitignore');
  } catch (error) {
    problems.push({ file: '.gitignore', kind: error.code === 'unsafe' ? 'unsafe' : 'unreadable' });
  }
  const destinations = new Map();
  const moves = new Map();
  const imageReferences = new Set();
  let unresolved = unresolvedCount(state, catalog);
  let images = 0;
  const identities = new Set();
  for (const [id, file] of [[state.data.id, 'library.json'],
    ...state.data.sources.map(id => [id, 'library.json']),
    ...Object.keys(state.data.codices).map(id => [id, 'library.json']),
    ...state.bindings.map(({ binding, file }) => [binding.id, file])]) {
    if (identities.has(id)) problems.push({ file, kind: 'duplicate' });
    identities.add(id);
  }
  for (const [id, codex] of Object.entries(state.data.codices)) {
    const bytes = codexBytes(id, codex);
    addDestination(destinations, `codices/${id}/codex.json`, { bytes, hash: revision(bytes) });
    if (codex.cover) imageReferences.add(`images/${id}.cover.${codex.cover.imageId}.webp`);
  }
  for (const collection of collections) {
    for (const { record, owner, raw, parts } of catalog[collection]) {
      const file = parts.join('/');
      if (files.get(file) !== revision(raw)) throw fail('migrationChanged');
      const stored = JSON.parse(raw.toString('utf8').replace(/^\uFEFF/u, ''));
      const fields = collection === 'relationships' && stored.version === 1
        ? { version: 1, id: record.id, entityIds: record.entityIds, label: stored.label }
        : record;
      const normalized = Buffer.from(JSON.stringify({ ...fields, codexId: owner }, null, 2) + '\n');
      const item = normalized.equals(raw) ? { source: file, hash: revision(raw) }
        : { bytes: normalized, hash: revision(normalized) };
      const destination = `codices/${owner}/${file}`;
      addDestination(destinations, destination, item);
      moves.set(file, destination);
      if (record.imageId) imageReferences.add(`images/${owner}.${record.id}.${record.imageId}.webp`);
    }
  }
  const entityOwner = new Map(catalog.entities.map(({ record, owner }) => [record.id, owner]));
  for (const [file, hash] of files) {
    const [collection, name, ...nested] = file.split('/');
    if (!obsolete.has(collection) || !name || moves.has(file)) continue;
    if (collection === 'images' && !nested.length && hash && name.endsWith('.webp')) {
      const [owner, entity, id, ...extra] = name.slice(0, -5).split('.');
      if (uuid(owner) && Object.hasOwn(state.data.codices, owner) && uuid(id) && !extra.length &&
        (entity === 'cover' || (uuid(entity) && (!entityOwner.has(entity) || entityOwner.get(entity) === owner)))) {
        try {
          const image = await snapshot(root, ['images', name], { maxBytes: storedBytes });
          if (!image || revision(image) !== hash) throw fail('migrationChanged');
          inspectImage(image, { managed: true });
        } catch (error) {
          problems.push({ file, kind: error.code === 'migrationChanged' ? 'changed' : 'malformed' });
          continue;
        }
        const destination = `codices/${owner}/${file}`;
        addDestination(destinations, destination, { source: file, hash });
        moves.set(file, destination);
        imageReferences.delete(file);
        images++;
        continue;
      }
    }
    if (hash && !nested.length && (publication.test(name) || ['.DS_Store', 'Thumbs.db', 'Desktop.ini'].includes(name))) continue;
    if (!problems.some(item => item.file === file)) problems.push({ file, kind: 'recordReference' });
  }
  unresolved += imageReferences.size;
  const counts = Object.values(state.data.books);
  return {
    problems, destinations, moves, graph: graph(state, catalog),
    next: libraryBytes({ ...state.data, version: 3 }),
    summary: {
      codices: Object.keys(state.data.codices).length,
      deleted: Object.values(state.data.codices).filter(item => item.deleted).length,
      bindings: state.bindings.length,
      active: counts.filter(item => item.active).length,
      inactive: counts.filter(item => !item.active).length,
      records: Object.fromEntries(collections.map(collection => [collection, catalog[collection].length])),
      images, unresolved
    }
  };
}

function readJournal(raw, libraryId) {
  const value = parseVersioned(raw);
  if (Object.keys(value).length !== 4 || value.libraryId !== libraryId ||
    (typeof value.revision !== 'string' || !hex.test(value.revision)) || !uuid(value.backupId)) throw fail('layoutRecovery');
  return value;
}

async function fileExists(root, name) {
  return fs.lstat(path.join(root, name)).then(() => true, error => {
    if (error.code === 'ENOENT') return false;
    throw error;
  });
}

async function removeVerified(root, file, hash, guard, unlink) {
  const parts = file.split('/');
  const original = await entry(root, parts).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!original) return;
  const originalHash = await fileRevision(root, parts);
  const parent = await entry(root, parts.slice(0, -1), true);
  await guard();
  const currentParent = await entry(root, parts.slice(0, -1), true);
  const target = await entry(root, parts);
  if (originalHash !== hash || !sameEntry(parent.info, currentParent.info) ||
    !sameEntry(original.info, target.info) || target.info.nlink !== 1 ||
    original.info.ctimeMs !== target.info.ctimeMs || original.info.mtimeMs !== target.info.mtimeMs) {
    throw problem('layoutConflict', file);
  }
  await unlink(target.location);
}

export function layoutMigration(root, { guard, link, unlink, backupDirectory, checkBackup, inspect, inspectBackup, read }) {
  const backupBase = backupDirectory;
  const backupName = id => 'neo-codex-layout-backup-' + id;
  const sourceFiles = () => inventory(root, { skip: new Set(['.git', layoutJournal, 'codices']), staging: true });

  async function context() {
    if (!backupBase || !path.isAbsolute(backupBase) || !samePath(backupBase, await canonical(backupBase))) {
      throw fail('layoutRecovery');
    }
    const metadata = await read(['library.json']);
    const { id, version } = libraryData(metadata);
    const raw = await read([layoutJournal]);
    const journal = raw && readJournal(raw, id);
    if (version !== 2 && !(version === 3 && journal)) throw fail('migrationChanged');
    const committed = version === 3;
    for (const name of await fs.readdir(root)) {
      const lower = name.toLowerCase();
      if ((!journal && lower === 'codices') ||
        (['codices', layoutJournal, '.gitignore', '.gitattributes'].includes(lower) && name !== lower)) {
        throw problem('layoutConflict', name);
      }
    }
    const files = committed ? null : await sourceFiles();
    const fingerprint = committed ? journal.revision : inventoryRevision(files);
    if (journal && journal.revision !== fingerprint) throw fail('layoutChanged');
    if (!committed && files.get('library.json') !== revision(metadata)) throw fail('layoutChanged');
    const backup = journal && path.join(backupBase, backupName(journal.backupId));
    if (backup) {
      separate(root, backup);
      await checkBackup(backup);
    }
    return { metadata, id, journal, raw, files, fingerprint, backup, committed };
  }

  async function outputFiles(check, plan, exact) {
    const expected = new Map([...plan.destinations].map(([file, item]) => [file, item?.hash ?? null]));
    const actual = new Map();
    if (await fileExists(root, 'codices')) {
      const directory = await entry(root, ['codices'], true);
      actual.set('codices', null);
      for (const [file, hash] of await inventory(directory.location, { staging: true })) {
        actual.set('codices/' + file, hash);
      }
    }
    await check();
    compareFiles(actual, expected, exact);
  }

  async function backupPlan(backup, fingerprint) {
    const files = await inventory(backup, { staging: true });
    if (inventoryRevision(files) !== fingerprint) throw problem('layoutRecovery', backup);
    const plan = await sourcePlan(backup, files, () => inspectBackup(backup));
    if (plan.problems.length) throw problem('layoutRecovery', backup);
    return { ...plan, files };
  }

  async function preview() {
    try {
      const current = await context();
      const plan = current.committed ? await backupPlan(current.backup, current.fingerprint)
        : await sourcePlan(root, current.files, inspect);
      if (current.journal && !plan.problems.length) {
        for (const [file, item] of plan.destinations) if (item) await read(file.split('/'));
        await outputFiles(guard, plan, current.committed);
      }
      return { revision: current.fingerprint, resuming: Boolean(current.journal), committed: current.committed,
        backup: current.backup ?? backupBase, ...plan.summary, problems: plan.problems };
    } catch (error) {
      if (!error.details?.file) throw error;
      return { problems: [{ file: error.details.file,
        kind: error.code === 'layoutConflict' ? 'duplicate' : error.code === 'unsafe' ? 'unsafe' : 'unreadable' }] };
    }
  }

  async function copyOnce(target, file, bytes, check) {
    const parts = file.split('/');
    const existing = await readFile(target, file, check);
    if (existing) {
      if (!existing.equals(bytes)) throw problem('layoutConflict', file);
      return;
    }
    await ensureDirectory(target, parts.slice(0, -1), check);
    await replace(target, parts, null, bytes, { guard: check, link });
  }

  async function migrate(plan) {
    if (plan?.confirmed !== true || typeof plan.revision !== 'string' || !hex.test(plan.revision)) throw fail('malformed');
    if (inProgress.has(root)) throw fail('layoutBusy');
    inProgress.add(root);
    try {
      const current = await context();
      if (plan.revision !== current.fingerprint) throw fail('layoutChanged');
      let { raw, backup } = current;
      let backupState;
      if (!current.committed) {
        const before = await sourcePlan(root, current.files, inspect);
        if (before.problems.length) throw fail('migrationBlocked');
        if (inventoryRevision(await sourceFiles()) !== current.fingerprint) throw fail('layoutChanged');
        if (!raw) {
          if (await fileExists(root, 'codices')) throw problem('layoutConflict', 'codices');
          const backupId = randomUUID();
          raw = Buffer.from(JSON.stringify({ version: 1, libraryId: current.id, revision: current.fingerprint, backupId }) + '\n');
          backup = path.join(backupBase, backupName(backupId));
          separate(root, backup);
          await checkBackup(backup);
          await replace(root, [layoutJournal], null, raw, { guard, link, validate: async () => {
            if (!(await read(['library.json']))?.equals(current.metadata) || await fileExists(root, 'codices')) {
              throw fail('layoutChanged');
            }
          } });
        }
      }
      const rootIdentity = (await entry(root, [], true)).info;
      const checkJournal = async () => {
        await guard();
        if (!sameEntry(rootIdentity, (await entry(root, [], true)).info)) throw fail('layoutChanged');
        if (!(await read([layoutJournal]))?.equals(raw)) throw fail('layoutChanged');
      };
      const checkSource = async () => {
        await checkJournal();
        if (!(await read(['library.json']))?.equals(current.metadata)) throw fail('layoutChanged');
      };
      if (!samePath(backupBase, await canonical(backupBase))) throw fail('unsafe');
      await entry(backupBase, [], true);
      if (!current.committed) {
        await checkSource();
        await ensureDirectory(backupBase, [path.basename(backup)], checkSource);
        for (const [file, hash] of current.files) {
          if (hash === null) {
            await ensureDirectory(backup, file.split('/'), checkSource);
            continue;
          }
          const parts = file.split('/');
          const saved = await fileRevision(backup, parts, { guard: checkSource });
          if (saved !== null) {
            if (saved !== hash) throw problem('layoutConflict', file);
            continue;
          }
          await ensureDirectory(backup, parts.slice(0, -1), checkSource);
          await replace(backup, parts, null, null, { guard: checkSource, link, write: async copyTo => {
            if (await fileRevision(root, parts, { copyTo }) !== hash) throw problem('layoutChanged', file);
          } });
        }
        backupState = await backupPlan(backup, current.fingerprint);
        for (const [file, item] of backupState.destinations) {
          if (!item) continue;
          const bytes = item.bytes ?? await readFile(backup, item.source);
          if (!bytes || revision(bytes) !== item.hash) throw problem('layoutRecovery', file);
          await copyOnce(root, file, bytes, checkSource);
        }
        await replace(root, ['library.json'], current.metadata, backupState.next, {
          guard: checkSource,
          validate: async () => {
            if (inventoryRevision(await sourceFiles()) !== current.fingerprint ||
              inventoryRevision(await inventory(backup, { staging: true })) !== current.fingerprint) throw fail('layoutChanged');
            await outputFiles(checkSource, backupState, true);
            const { state, catalog } = await inspect(backupState.next);
            if (state.problems.length || catalog.problems.length || !isDeepStrictEqual(graph(state, catalog), backupState.graph)) {
              throw fail('layoutRecovery');
            }
          }
        });
      }
      backupState ??= await backupPlan(backup, current.fingerprint);
      const checkCommitted = async () => {
        await checkJournal();
        if (!(await read(['library.json']))?.equals(backupState.next)) throw fail('layoutChanged');
      };
      await outputFiles(checkCommitted, backupState, true);
      const { state, catalog } = await inspect(backupState.next);
      if (state.problems.length || catalog.problems.length || !isDeepStrictEqual(graph(state, catalog), backupState.graph)) {
        throw fail('layoutRecovery');
      }
      // Preserve the author's Git rules and install the new ones before releasing the journal.
      const savedIgnore = await readFile(backup, '.gitignore');
      const text = savedIgnore?.toString('utf8').replace(/\r\n/gu, '\n') ?? '';
      const add = layoutIgnore.filter(rule => !text.split('\n').includes(rule));
      const nextIgnore = add.length ? Buffer.concat([savedIgnore ?? Buffer.alloc(0),
        Buffer.from((text && !text.endsWith('\n') ? '\n' : '') + add.join('\n') + '\n')]) : savedIgnore;
      const ignore = await read(['.gitignore']);
      if (!(ignore?.equals(nextIgnore ?? Buffer.alloc(0)))) {
        if (ignore === null ? savedIgnore !== null : !savedIgnore?.equals(ignore)) throw problem('layoutConflict', '.gitignore');
        await replace(root, ['.gitignore'], ignore, nextIgnore, { guard: checkCommitted, link });
      }
      const checkLegacy = async () => {
        for (const [file, hash] of await sourceFiles()) {
          if (obsolete.has(file.split('/')[0]) && backupState.files.get(file) !== hash) {
            throw problem('layoutConflict', file);
          }
        }
      };
      await checkLegacy();
      for (const [file, destination] of backupState.moves) {
        const originalHash = backupState.files.get(file);
        await removeVerified(root, file, originalHash, async () => {
          await checkCommitted();
          const saved = await readFile(backup, file);
          const copied = await readFile(root, destination);
          if (!saved || revision(saved) !== originalHash || !copied ||
            revision(copied) !== backupState.destinations.get(destination).hash) throw problem('layoutRecovery', file);
        }, unlink);
      }
      for (const directory of obsolete) {
        if (!await fileExists(root, directory)) continue;
        const original = await entry(root, [directory], true);
        await checkCommitted();
        const current = await entry(root, [directory], true);
        if (!sameEntry(original.info, current.info)) throw problem('layoutConflict', directory);
        await fs.rmdir(current.location).catch(error => {
          if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error;
        });
      }
      await checkLegacy();
      await removeVerified(root, layoutJournal, revision(raw), checkCommitted, unlink);
      return backup;
    } catch (error) {
      if (error.code === 'conflict') throw fail('layoutChanged');
      if (['EACCES', 'EPERM', 'EROFS', 'ENOSPC'].includes(error.code)) {
        throw problem('layoutWrite', error.dest || error.path || root);
      }
      throw error;
    } finally {
      inProgress.delete(root);
    }
  }

  return { preview, migrate };
}
