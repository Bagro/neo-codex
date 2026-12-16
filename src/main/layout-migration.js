import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { codexBytes, libraryBytes, libraryData } from './codices.js';
import { inspectImage, storedBytes } from './image-format.js';
import { canonical, component, entry, fail, samePath, separate } from './paths.js';
import { ensureDirectory, fileRevision, replace, revision, sameBytes, sameEntry, snapshot } from './portable-files.js';
import { collections, parseVersioned, uuid } from './records.js';

export const layoutJournal = '.codex-layout-migration.json';
export const layoutIgnore = ['/.codex-publish-*.tmp', '/books/.codex-publish-*.tmp', '/' + layoutJournal, '/codices/*/.codex-publish-*.tmp',
  '/codices/*/*/.codex-publish-*.tmp'];
const obsolete = new Set([...collections, 'images']);
const inProgress = new Set();
const digest = value => revision(JSON.stringify(value));
const publication = /^\.codex-publish-[0-9a-f]{64}-[0-9a-f-]{36}\.tmp$/u;
const hex = /^[0-9a-f]{64}$/u;
const metadataNames = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);
const isMetadata = name => metadataNames.has(name.toLowerCase());
const backupPrefix = 'neo-codex-layout-backup-';
const receiptExtension = '.verified.json';
const cleanupDelays = [50, 100, 200, null];
const sharingError = error => ['EBUSY', 'EACCES', 'EPERM'].includes(error.code);
const readFile = (root, name, guard) => snapshot(root, name.split('/'), { guard });

export async function layoutResidue(root, parts, name, staging = false) {
  if (!isMetadata(name) && !(staging && publication.test(name))) return false;
  try {
    const { info } = await entry(root, [...parts, name]);
    if (info.nlink !== 1) throw fail('unsafe');
    return true;
  } catch (error) {
    if (error.code !== 'ENOENT' || !isMetadata(name)) throw error;
    return true;
  }
}

function problem(code, file) {
  return Object.assign(fail(code), { details: { file } });
}

// Inventory the portable library, including recovery files and user additions. Git
// administration is external to the data backup. A null hash denotes a directory.
async function inventory(root, { skip = new Set(), staging = false, includeMetadata = false, metadata } = {}) {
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
          if (!includeMetadata && isMetadata(name)) {
            await layoutResidue(root, parts, name);
            metadata?.add(key);
            continue;
          }
          const hash = await fileRevision(root, child);
          if (!hash) throw fail('migrationChanged');
          // An interrupted publication can leave its private, single-link staging file.
          if (!staging || !publication.test(name)) files.set(key, hash);
        }
      } catch (error) {
        if (error.code === 'ENOENT' && isMetadata(name) && !includeMetadata) continue;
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

async function sourcePlan(root, files, inspect, format) {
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
  const normalized = new Map();
  let normalizedRecords = 0;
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
      const { codexId, ...stored } = JSON.parse(raw.toString('utf8').replace(/^\uFEFF/u, ''));
      let bytes = raw;
      if (format === 1) {
        // Recreate destinations from journals written before authored values were preserved.
        const fields = collection === 'relationships' && stored.version === 1
          ? { version: 1, id: record.id, entityIds: record.entityIds, label: stored.label }
          : record;
        const changed = Object.keys(stored).filter(key => !isDeepStrictEqual(stored[key], fields[key]));
        if (changed.length) normalizedRecords++;
        for (const key of changed) normalized.set(key, (normalized.get(key) ?? 0) + 1);
        bytes = Buffer.from(JSON.stringify({ ...fields, codexId: owner }, null, 2) + '\n');
      } else if (codexId === undefined) {
        const brace = raw.indexOf(0x7b) + 1;
        bytes = Buffer.concat([raw.subarray(0, brace), Buffer.from('"codexId":"' + owner + '",'), raw.subarray(brace)]);
      }
      const item = bytes === raw ? { source: file, hash: revision(raw) } : { bytes, hash: revision(bytes) };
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
    if (hash && !nested.length && (publication.test(name) || isMetadata(name))) continue;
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
      images, unresolved, normalizedRecords, normalizedFields: Object.fromEntries(normalized)
    }
  };
}

function readJournal(raw, libraryId) {
  const value = parseVersioned(raw, 2);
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

async function retryCleanup(file, action) {
  for (const ms of cleanupDelays) {
    try {
      return await action();
    } catch (error) {
      if (!sharingError(error)) throw error;
      if (ms === null) throw problem('layoutWrite', file);
      await delay(ms);
    }
  }
}

export function layoutMigration(root, { guard, link, unlink, backupDirectory, checkBackup, inspect, inspectBackup, read }) {
  const backupBase = backupDirectory;
  const backupName = id => backupPrefix + id;
  const receiptName = id => backupName(id) + receiptExtension;
  const sourceFiles = (format, metadata) => inventory(root, { skip: new Set(['.git', layoutJournal, 'codices']),
    staging: true, includeMetadata: format === 1, metadata });

  async function context() {
    await guard();
    if (!backupBase || !path.isAbsolute(backupBase) || !samePath(backupBase, await canonical(backupBase))) {
      throw fail('layoutRecovery');
    }
    const metadata = await read(['library.json']);
    const { id, version } = libraryData(metadata);
    let raw;
    let journal;
    try {
      raw = await read([layoutJournal]);
      journal = raw && readJournal(raw, id);
    } catch (error) {
      throw problem(error.code === 'unsafe' ? 'unsafe' : 'layoutRecovery', layoutJournal);
    }
    if (version !== 2 && version !== 3) throw fail('migrationChanged');
    const committed = version === 3;
    for (const name of await fs.readdir(root)) {
      const lower = name.toLowerCase();
      if ((!committed && !journal && lower === 'codices') ||
        ((['codices', layoutJournal, '.gitignore', '.gitattributes'].includes(lower) || obsolete.has(lower)) && name !== lower)) {
        throw problem('layoutConflict', name);
      }
    }
    if (committed && !journal) {
      const backupState = await findRecoveryBackup(id, metadata);
      return { metadata, id, raw, committed, ...backupState,
        fingerprint: digest([backupState.journal.backupId, backupState.journal.revision]) };
    }
    const format = journal?.version ?? 2;
    const metadataFiles = new Set();
    const files = committed ? null : await sourceFiles(format, metadataFiles);
    const fingerprint = committed ? journal.revision : inventoryRevision(files);
    if (journal && journal.revision !== fingerprint) throw fail('layoutChanged');
    if (!committed && files.get('library.json') !== revision(metadata)) throw fail('layoutChanged');
    const backup = journal && path.join(backupBase, backupName(journal.backupId));
    if (backup) {
      separate(root, backup);
      await checkBackup(backup);
    }
    return { metadata, id, journal, raw, files, fingerprint, backup, committed, format, metadataFiles };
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

  async function backupPlan(backup, journal) {
    const files = await inventory(backup, { staging: true, includeMetadata: journal.version === 1 }).catch(error => {
      if (error.details) throw error;
      throw problem('layoutRecovery', backup);
    });
    if (inventoryRevision(files) !== journal.revision) throw problem('layoutRecovery', backup);
    const plan = await sourcePlan(backup, files, () => inspectBackup(backup), journal.version);
    if (plan.problems.length) throw problem('layoutRecovery', backup);
    return { ...plan, files };
  }

  async function verifyOutput(check, plan, exact) {
    for (const [file, item] of plan.destinations) if (item) await read(file.split('/'));
    await outputFiles(check, plan, exact);
    if (!exact) return;
    const { state, catalog } = await inspect(plan.next);
    if (state.problems.length || catalog.problems.length || !isDeepStrictEqual(graph(state, catalog), plan.graph)) {
      throw fail('layoutRecovery');
    }
  }

  async function checkLegacy(plan, finished = false) {
    for (const [file, hash] of await sourceFiles(2)) {
      if (obsolete.has(file.split('/')[0]) &&
        (plan.files.get(file) !== hash || (finished && plan.moves.has(file)))) {
        throw problem('layoutConflict', file);
      }
    }
  }

  async function findRecoveryBackup(id, metadata) {
    const matches = [];
    const failures = [];
    for (const name of await fs.readdir(backupBase)) {
      if (!name.startsWith(backupPrefix) || !name.endsWith(receiptExtension)) continue;
      const backupId = name.slice(backupPrefix.length, -receiptExtension.length);
      if (!uuid(backupId)) continue;
      const backup = path.join(backupBase, backupName(backupId));
      let identified = false;
      try {
        const receipt = await readFile(backupBase, name);
        const journal = readJournal(receipt, id);
        if (journal.backupId !== backupId) continue;
        identified = true;
        separate(root, backup);
        await checkBackup(backup);
        const plan = await backupPlan(backup, journal);
        if (!plan.next.equals(metadata)) continue;
        await verifyOutput(guard, plan, true);
        await checkLegacy(plan);
        matches.push({ backup, journal, format: journal.version, receipt });
      } catch (error) {
        if (identified) failures.push(error);
      }
    }
    if (!matches.length && failures.length === 1 && failures[0].details?.file) throw failures[0];
    if (matches.length !== 1) throw problem('layoutRecovery', backupBase);
    return matches[0];
  }

  async function preview() {
    try {
      const current = await context();
      const plan = current.committed ? await backupPlan(current.backup, current.journal)
        : await sourcePlan(root, current.files, inspect, current.format);
      if (current.journal && !plan.problems.length) {
        await verifyOutput(guard, plan, current.committed);
        if (current.committed) await checkLegacy(plan);
      }
      const verified = current.committed || Boolean(current.journal &&
        (await readFile(backupBase, receiptName(current.journal.backupId)))?.equals(current.raw) &&
        await backupPlan(current.backup, current.journal));
      return { revision: current.fingerprint, resuming: Boolean(current.journal), committed: current.committed,
        backup: current.backup ?? backupBase, verified, ...plan.summary, problems: plan.problems };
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

  async function copyMetadata(backup, files, checkSource) {
    for (const file of files) {
      const parts = file.split('/');
      const saved = await entry(backup, parts).catch(error => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (saved) {
        if (saved.info.nlink !== 1) throw problem('unsafe', file);
        continue;
      }
      try {
        await ensureDirectory(backup, parts.slice(0, -1), checkSource);
        await replace(backup, parts, null, null, { guard: checkSource, link, write: async copyTo => {
          try {
            if (await fileRevision(root, parts, { copyTo })) return;
          } catch (error) {
            if (error.code !== 'conflict' &&
              !(sharingError(error) && error.path === path.join(root, ...parts))) throw error;
          }
          throw fail('layoutMetadataChanged');
        } });
      } catch (error) {
        if (error.code !== 'layoutMetadataChanged') throw error;
      }
    }
  }

  async function migrate(plan) {
    if (plan?.confirmed !== true || typeof plan.revision !== 'string' || !hex.test(plan.revision)) throw fail('malformed');
    if (inProgress.has(root)) throw fail('layoutBusy');
    inProgress.add(root);
    try {
      const current = await context();
      if (plan.revision !== current.fingerprint) throw fail('layoutChanged');
      let { raw, backup, journal } = current;
      let backupState;
      if (!current.committed) {
        const before = await sourcePlan(root, current.files, inspect, current.format);
        if (before.problems.length) throw fail('migrationBlocked');
        if (inventoryRevision(await sourceFiles(current.format)) !== current.fingerprint) throw fail('layoutChanged');
        if (!raw) {
          if (await fileExists(root, 'codices')) throw problem('layoutConflict', 'codices');
          const backupId = randomUUID();
          journal = { version: current.format, libraryId: current.id, revision: current.fingerprint, backupId };
          raw = Buffer.from(JSON.stringify(journal) + '\n');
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
        if (!sameBytes(raw, await read([layoutJournal]))) throw fail('layoutChanged');
        if (current.receipt && !sameBytes(current.receipt, await readFile(backupBase, receiptName(journal.backupId)))) {
          throw fail('layoutChanged');
        }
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
        backupState = await backupPlan(backup, journal);
        await copyMetadata(backup, current.metadataFiles, checkSource);
        await copyOnce(backupBase, receiptName(journal.backupId), raw, checkSource);
        await verifyOutput(checkSource, backupState, false);
        for (const [file, item] of backupState.destinations) {
          if (!item) continue;
          const bytes = item.bytes ?? await readFile(backup, item.source);
          if (!bytes || revision(bytes) !== item.hash) throw problem('layoutRecovery', file);
          await copyOnce(root, file, bytes, checkSource);
        }
        await sourceFiles(current.format, current.metadataFiles);
        await copyMetadata(backup, current.metadataFiles, checkSource);
        await replace(root, ['library.json'], current.metadata, backupState.next, {
          guard: checkSource,
          validate: async () => {
            if (inventoryRevision(await sourceFiles(current.format)) !== current.fingerprint) throw fail('layoutChanged');
            await backupPlan(backup, journal);
            await verifyOutput(checkSource, backupState, true);
          }
        });
      }
      backupState ??= await backupPlan(backup, journal);
      const checkCommitted = async () => {
        await checkJournal();
        if (!(await read(['library.json']))?.equals(backupState.next)) throw fail('layoutChanged');
      };
      await verifyOutput(checkCommitted, backupState, true);
      await checkLegacy(backupState);
      if (!raw) {
        await replace(root, [layoutJournal], null, current.receipt, { guard, link, validate: checkCommitted });
        raw = current.receipt;
      } else {
        await copyOnce(backupBase, receiptName(journal.backupId), raw, checkCommitted);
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
      for (const [file, destination] of backupState.moves) {
        const originalHash = backupState.files.get(file);
        await retryCleanup(file, () => removeVerified(root, file, originalHash, async () => {
          await checkCommitted();
          const saved = await readFile(backup, file);
          const copied = await readFile(root, destination);
          if (!saved || revision(saved) !== originalHash || !copied ||
            revision(copied) !== backupState.destinations.get(destination).hash) throw problem('layoutRecovery', file);
        }, unlink));
      }
      for (const directory of obsolete) {
        if (!await fileExists(root, directory)) continue;
        const original = await entry(root, [directory], true);
        await retryCleanup(directory, async () => {
          await checkCommitted();
          const current = await entry(root, [directory], true);
          if (!sameEntry(original.info, current.info)) throw problem('layoutConflict', directory);
          if (!(await fs.readdir(current.location)).length) await fs.rmdir(current.location);
        }).catch(error => {
          if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error;
        });
      }
      await checkLegacy(backupState, true);
      await verifyOutput(checkCommitted, backupState, true);
      if (raw) await retryCleanup(layoutJournal,
        () => removeVerified(root, layoutJournal, revision(raw), checkCommitted, unlink));
      return backup;
    } catch (error) {
      if (error.code === 'conflict') throw fail('layoutChanged');
      if (['EACCES', 'EPERM', 'EBUSY', 'EROFS', 'ENOSPC', 'ENAMETOOLONG'].includes(error.code)) {
        throw problem('layoutWrite', error.dest || error.path || root);
      }
      throw error;
    } finally {
      inProgress.delete(root);
    }
  }

  return { preview, migrate };
}
