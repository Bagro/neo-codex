import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { bookFolder } from './neo.js';
import { canonical, entry, fail, samePath, separate } from './paths.js';

import { documentBytes, documentFields, readDocument } from './documents.js';
import { codexBytes, codexData, libraryBytes, libraryData, migrationOwnership, storyName } from './codices.js';
export { libraryBytes } from './codices.js';
import { ensureDirectory, replace, revision, sameBytes, sameEntry, snapshot, temporaryPrefix } from './portable-files.js';
export { replace, snapshot } from './portable-files.js';

import { layoutIgnore, layoutJournal, layoutMigration, layoutResidue } from './layout-migration.js';
import { inspectImage, storedBytes } from './image-format.js';
import { bindingUuid, collections, parseVersioned, readRecord, recordData, uuid, validateReferences } from './records.js';

const bindingNamespace = Buffer.from('033b309086d7446db4c5c6e2952f4868', 'hex');
const publicationIgnore = Buffer.from([...collections.concat('images')
  .map(directory => '/' + directory + '/.codex-publish-*.tmp'), ...layoutIgnore].join('\n') + '\n');
const codexParts = id => ['codices', id, 'codex.json'];
const ownedParts = (state, id, ...parts) => state.data.version === 3 ? ['codices', id, ...parts] : parts;
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');

const documentDirectory = id => ['codices', id, 'documents'];
const overviewParts = id => ['codices', id, 'relationship-layout.json'];
const coordinate = value => Number.isFinite(value) && Math.abs(value) <= 250_000;
const overviewPoint = point => point && coordinate(point.x) && coordinate(point.y);

function readOverviewLayout(raw) {
  if (!raw) return { revision: null, positions: {} };
  const { positions } = parseVersioned(raw);
  if (!positions || typeof positions !== 'object' || Array.isArray(positions) ||
    Object.entries(positions).some(([id, point]) => !uuid(id) || !overviewPoint(point))) throw fail('malformed');
  return { revision: revision(raw),
    positions: Object.fromEntries(Object.entries(positions).map(([id, { x, y }]) => [id, { x, y }])) };
}

function overviewBytes(positions) {
  const rows = Object.keys(positions).sort().map(id => {
    const { x, y } = positions[id];
    return '    ' + JSON.stringify(id) + ': ' + JSON.stringify({ x, y });
  });
  const map = rows.length ? '{\n' + rows.join(',\n') + '\n  }' : '{}';
  return Buffer.from('{\n  "version": 1,\n  "positions": ' + map + '\n}\n');
}

function discoveredId(sourceId, folderId) {
  const hash = createHash('sha1').update(bindingNamespace)
    .update(JSON.stringify([sourceId, folderId])).digest();
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString('hex');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

const migrationRevision = (state, catalog) => createHash('sha256')
  .update(state.metadata).update(JSON.stringify([
    ...state.bindings.map(({ raw }) => revision(raw)),
    ...collections.flatMap(collection => catalog[collection].map(item => item.revision))
  ])).digest('hex');

const diagnostic = error => ['recordReference', 'malformed', 'newer', 'unsafe', 'changed', 'recordConflict'].includes(error.code) ? error.code
  : error.code === 'conflict' ? 'changed' : 'unreadable';

export function bindingBytes(data) {
  return json({
    version: 1,
    id: data.id,
    sourceId: data.sourceId,
    folderId: data.folderId,
    lastKnownTitle: data.lastKnownTitle
  });
}

function bindingData(raw, id, sources) {
  const value = parseVersioned(raw);
  if (Object.keys(value).length !== 5 || value.id !== id || !sources.includes(value.sourceId) ||
    !bookFolder(value.folderId) || typeof value.lastKnownTitle !== 'string') throw fail('malformed');
  return value;
}

async function checkAncestors(root) {
  // A custom, unmapped NEO root is still a source. Detect its on-disk markers
  // before making any changes inside it.
  for (let parent = path.dirname(root); parent !== path.dirname(parent); parent = path.dirname(parent)) {
    const markers = await Promise.all(['book.json', '_catalog.txt', 'library.json'].map(name =>
      fs.lstat(path.join(parent, name)).catch(error => {
        if (error.code !== 'ENOENT') throw error;
      })));
    if (markers.some(Boolean)) throw fail('overlap');
  }
}

export async function openStore(location, exclusions, { create = true, link = fs.link, legacy = false, backupDirectory, readOnly = false, layoutUnlink = fs.unlink, imageRename = fs.rename, imageUnlink = fs.unlink } = {}) {
  const root = await canonical(location);
  if (readOnly && !samePath(location, root)) throw fail('unsafe');
  const guard = async () => {
    if (!samePath(root, await canonical(root))) throw fail('unsafe');
    for (const excluded of exclusions()) {
      separate(root, excluded);
      separate(root, await canonical(excluded));
    }
  };
  await guard();
  await checkAncestors(root);
  const read = parts => snapshot(root, parts, { guard: readOnly ? undefined : guard });
  const raw = await read(['library.json']);
  if (!raw) {
    if (!create || readOnly) throw fail('ENOENT');
    // Only the chosen final folder may be created. Its parent must exist.
    const created = await fs.mkdir(root, { mode: 0o700 }).then(() => true).catch(error => {
      if (error.code !== 'EEXIST') throw error;
      return false;
    });
    const { location, info } = await entry(root, [], true);
    let names = await fs.readdir(location);
    for (const config of ['.gitattributes', '.gitignore']) {
      if (names.includes(config) && names.some(name => name.startsWith(temporaryPrefix(config)))) {
        await read([config]);
        names = await fs.readdir(location);
      }
    }
    if (names.some(name => !['.git', '.gitattributes', '.gitignore', '.DS_Store', 'Thumbs.db', 'Desktop.ini'].includes(name))) {
      throw fail('nonempty');
    }
    try {
      if (!names.includes('.gitattributes')) {
        await replace(root, ['.gitattributes'], null, Buffer.from('*.json text eol=lf\n*.md text eol=lf\n'), { guard, link });
      }
      if (!names.includes('.gitignore')) {
        await replace(root, ['.gitignore'], null, publicationIgnore, { guard, link });
      }
      await replace(root, ['library.json'], null, libraryBytes({ id: randomUUID(), sources: [], ...(!legacy && { version: 3, books: {} }) }), { guard, link });
    } catch (error) {
      if (created && error.code === 'hardLinksUnsupported') {
        // Only remove the directory this attempt created, and only if empty.
        await guard().then(() => entry(root, [], true)).then(current => {
          if (sameEntry(info, current.info)) return fs.rmdir(root);
        }).catch(() => {});
      }
      throw error;
    }
  } else {
    libraryData(raw);
  }
  const pendingLayout = () => fs.lstat(path.join(root, layoutJournal)).then(() => true, error => {
    if (error.code === 'ENOENT') return false;
    throw error;
  });

  async function loadMetadata(override) {
    const metadata = override ?? await read(['library.json']);
    if (!metadata) throw fail('conflict');
    const data = libraryData(metadata);
    const problems = [];
    const codexMetadata = {};
    const migrationPending = !override && await pendingLayout();
    let layoutMixed = false;
    if (data.version === 3) {
      data.codices = {};
      data.legacy = {};
      for (const id of (await directoryNames(['codices'], problems)).sort()) {
        if (!uuid(id)) {
          try {
            if (!await layoutResidue(root, ['codices'], id)) {
              problems.push({ file: 'codices/' + id, kind: 'malformed' });
            }
          } catch (error) {
            problems.push({ file: 'codices/' + id, kind: diagnostic(error) });
          }
          continue;
        }
        const parts = codexParts(id);
        try {
          const bytes = await read(parts);
          if (!bytes) throw fail('missing');
          data.codices[id] = codexData(bytes, id);
          codexMetadata[id] = bytes;
        } catch (error) {
          problems.push({ file: parts.join('/'), kind: diagnostic(error) });
        }
      }
      for (const [id, { owner }] of Object.entries(data.books)) {
        if (!Object.hasOwn(data.codices, owner)) problems.push({ file: 'books/' + id + '.json', kind: 'recordReference' });
      }
      if (!override && !migrationPending) {
        const legacyDirectories = new Set([...collections, 'images']);
        for (const name of (await fs.readdir(root)).sort()) {
          if (!legacyDirectories.has(name.toLowerCase())) continue;
          const previousProblems = problems.length;
          const names = await directoryNames([name], problems);
          let mixed = name !== name.toLowerCase();
          for (const file of names) {
            try {
              if (!await layoutResidue(root, [name], file, true)) mixed = true;
            } catch (error) {
              problems.push({ file: name + '/' + file, kind: diagnostic(error) });
            }
          }
          if (mixed) {
            problems.push({ file: name, kind: 'recordLayout' });
          }
          layoutMixed ||= problems.length > previousProblems;
        }
      }
    }
    return { metadata, data, problems, codexMetadata, migrationPending, layoutMixed };
  }

  async function load({ tolerateDirectoryError = false, metadataOverride } = {}) {
    const state = await loadMetadata(metadataOverride);
    const { data, problems } = state;
    const groups = new Map();
    const names = await directoryNames(['books'], tolerateDirectoryError ? problems : undefined);
    for (const name of names.sort()) {
      if (!/\.json$/iu.test(name)) continue;
      const file = 'books/' + name;
      const id = name.slice(0, -5);
      try {
        if (!name.endsWith('.json') || !bindingUuid(id)) throw fail('malformed');
        const raw = await read(['books', name]);
        if (!raw) throw fail('changed');
        const binding = bindingData(raw, id, data.sources);
        const key = JSON.stringify([binding.sourceId, binding.folderId]);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push({ binding, raw, file });
      } catch (error) {
        problems.push({ file, kind: diagnostic(error) });
      }
    }
    const bindings = [];
    for (const group of groups.values()) {
      if (group.length === 1) bindings.push(group[0]);
      else for (const { file } of group) problems.push({ file, kind: 'duplicate' });
    }
    return { ...state, bindings, names };
  }

  async function directoryNames(parts, problems) {
    try {
      const { location } = await entry(root, parts, true);
      return await fs.readdir(location);
    } catch (error) {
      if (error.code !== 'ENOENT') {
        if (!problems) throw error;
        problems.push({ file: parts.join('/'), kind: diagnostic(error) });
      }
      return [];
    }
  }

  async function loadRecords(state, onlyOwner) {
    const problems = [];
    const catalog = { problems, ...Object.fromEntries(collections.map(collection => [collection, []])) };
    const entries = [];
    const usedIds = new Set([state.data.id, ...state.data.sources,
      ...Object.keys(state.data.codices || {}),
      ...state.names.filter(name => name.endsWith('.json')).map(name => name.slice(0, -5))]);
    const duplicates = new Set();
    const owners = state.data.version === 3 ? Object.keys(state.data.codices) : [undefined];
    for (const physicalOwner of owners) {
      for (const collection of collections) {
        if (collection === 'timelines' && state.data.version === 1) continue;
        const parent = ownedParts(state, physicalOwner, collection);
        const names = await directoryNames(parent, problems);
        for (const name of names.sort()) {
          if (!/\.json$/iu.test(name)) continue;
          const parts = [...parent, name];
          const file = parts.join('/');
          const id = name.slice(0, -5);
          if (!uuid(id) || !name.endsWith('.json')) {
            problems.push({ file, kind: 'malformed' });
            continue;
          }
          entries.push({ collection, parts, file, id, physicalOwner });
          if (usedIds.has(id)) duplicates.add(id);
          usedIds.add(id);
        }
      }
    }
    for (const { collection, parts, file, id, physicalOwner } of entries) {
      if (physicalOwner && onlyOwner && physicalOwner !== onlyOwner) continue;
      try {
        if (duplicates.has(id)) {
          problems.push({ file, kind: 'recordDuplicate' });
          continue;
        }
        const raw = await read(parts);
        if (!raw) throw fail('changed');
        let owner;
        const resolveOwner = codexId => {
          owner = codexId === undefined ? state.data.legacy[id] : codexId;
          if ((physicalOwner && physicalOwner !== owner) || !uuid(owner) || !Object.hasOwn(state.data.codices, owner) ||
            (state.data.legacy[id] && state.data.legacy[id] !== owner)) throw fail('recordReference');
        };
        const record = readRecord(collection, raw, id, state.data.version >= 2 ? resolveOwner : undefined);
        if (record.imageId && !owner) throw fail('recordReference');
        catalog[collection].push({ record, revision: revision(raw), raw, owner, parts });
      } catch (error) {
        problems.push({ file, kind: diagnostic(error) });
      }
    }
    return { catalog, usedIds };
  }

  async function checkWritable(state) {
    if (state.layoutMixed) throw fail('migrationRequired');
    if (readOnly || state.migrationPending || await pendingLayout() || (!legacy && state.data.version !== 3)) {
      throw fail('migrationRequired');
    }
  }

  async function writable(state) {
    await checkWritable(state);
    const current = await load();
    if (state.problems.length || current.problems.length) throw fail('bindingBlocked');
    if (!current.metadata.equals(state.metadata) || current.bindings.length !== state.bindings.length ||
      current.bindings.some((item, index) => !item.raw.equals(state.bindings[index].raw))) throw fail('conflict');
  }

  const bindingGuard = (state, codexId) => async () => {
    await guard();
    await checkWritable(state);
    if (!(await read(['library.json']))?.equals(state.metadata)) throw fail('conflict');
    if (codexId && state.data.version === 3 &&
      !(await read(codexParts(codexId)))?.equals(state.codexMetadata[codexId])) throw fail('conflict');
  };

  function requireCodex(state, codexId) {
    if (!uuid(codexId) || !Object.hasOwn(state.data.codices || {}, codexId) ||
      state.data.codices[codexId].deleted) throw fail('conflict');
  }

  function scoped(state, catalog, codexId) {
    if (state.data.version === 1 && codexId === undefined) return catalog;
    requireCodex(state, codexId);
    const problems = state.data.version === 3 ? catalog.problems.filter(problem =>
      problem.file.startsWith('codices/' + codexId + '/')) : catalog.problems;
    return { problems, ...Object.fromEntries(collections.map(collection =>
      [collection, catalog[collection].filter(item => item.owner === codexId)])) };
  }

  const activeBooks = (state, codexId) => state.bindings.filter(({ binding }) => {
    if (state.data.version === 1) return true;
    const membership = state.data.books[binding.id];
    return membership?.active && membership.owner === codexId;
  });

  async function updateMetadata(state, fields, codexId) {
    await replace(root, ['library.json'], state.metadata, libraryBytes({ ...state.data, ...fields }),
      { guard: bindingGuard(state, codexId) });
  }

  // A reference can resolve only within its own immutable Codex and record identity.
  const imageParts = (state, codexId, entityId, id) =>
    ownedParts(state, codexId, 'images', `${codexId}.${entityId ?? 'cover'}.${id}.webp`);

  async function cleanupImage(parts, authorize) {
    try {
      await guard();
      const parent = await entry(root, parts.slice(0, -1), true).catch(error => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (!parent) return;
      const original = await entry(root, parts).catch(error => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (!original) return;
      // Recheck the relevant record immediately before unlinking. An unresolved
      // owner, a changed revision, or a link outside the managed entry stops cleanup.
      await authorize();
      await guard();
      const current = await entry(root, parts.slice(0, -1), true);
      const target = await entry(root, parts);
      if (!sameEntry(parent.info, current.info) || !sameEntry(original.info, target.info) ||
        target.info.nlink !== 1 || original.info.ctimeMs !== target.info.ctimeMs) throw fail('conflict');
      await imageUnlink(target.location).catch(error => {
        if (error.code !== 'ENOENT') throw error;
      });
    } catch {
      return parts.join('/');
    }
  }

  async function removeFile(parts, expected, checkWrite) {
    await checkWrite();
    const parent = await entry(root, parts.slice(0, -1), true);
    const original = await entry(root, parts);
    if (!sameBytes(expected, await read(parts))) throw fail('conflict');
    await checkWrite();
    const current = await entry(root, parts.slice(0, -1), true);
    if (!sameEntry(parent.info, current.info)) throw fail('conflict');
    const target = await entry(root, parts);
    if (target.info.nlink !== 1 || !sameEntry(original.info, target.info) ||
      original.info.ctimeMs !== target.info.ctimeMs ||
      original.info.mtimeMs !== target.info.mtimeMs) throw fail('conflict');
    await fs.unlink(target.location);
  }

  // Documents live only in the schema 3 layout and stay outside the record catalog,
  // so an unreadable document never blocks other records.
  async function documentScope(libraryId, codexId) {
    const state = await load({ tolerateDirectoryError: true });
    if (state.data.id !== libraryId) throw fail('conflict');
    if (state.data.version !== 3 || state.migrationPending || state.layoutMixed) throw fail('migrationRequired');
    requireCodex(state, codexId);
    return state;
  }

  async function entityImageOwner(state, codexId, entityId) {
    if (!uuid(entityId)) throw fail('malformed');
    const names = await directoryNames(['books'], []);
    const { catalog } = await loadRecords({ ...state, names }, codexId);
    const owner = catalog.entities.find(item => item.record.id === entityId && item.owner === codexId);
    if (!owner || owner.record.type === 'event') throw fail('recordReference');
    return owner;
  }

  async function imageOwner(libraryId, codexId, entityId) {
    const state = await loadMetadata();
    if (state.data.id !== libraryId) throw fail('conflict');
    if (state.migrationPending) throw fail('migrationRequired');
    requireCodex(state, codexId);
    if (entityId !== null) {
      const current = await entityImageOwner(state, codexId, entityId);
      return { state, ...current, imageId: current.record.imageId };
    }
    const cover = state.data.codices[codexId].cover;
    const raw = state.codexMetadata[codexId] ?? state.metadata;
    return { state, cover, parts: state.data.version === 3 ? codexParts(codexId) : ['library.json'],
      raw, revision: revision(raw), imageId: cover?.imageId };
  }

  async function inspectLayout(metadataOverride) {
    const state = await load({ tolerateDirectoryError: true, metadataOverride });
    const { catalog } = await loadRecords(state);
    return { state, catalog };
  }

  const layout = layoutMigration(root, { guard, link, unlink: layoutUnlink, backupDirectory, read, inspect: inspectLayout,
    checkBackup: checkAncestors,
    inspectBackup: async backup => (await openStore(backup, () => [], { create: false, readOnly: true })).inspectLayout() });

  return {
    root, load, loadMetadata, inspectLayout,
    layoutPreview: layout.preview,
    migrateLayout: plan => {
      if (readOnly) throw fail('migrationRequired');
      return layout.migrate(plan);
    },
    async managedImage(libraryId, codexId, entityId, imageId) {
      const owner = await imageOwner(libraryId, codexId, entityId);
      if (!uuid(imageId) || owner.imageId !== imageId) throw fail('recordReference');
      const data = await snapshot(root, imageParts(owner.state, codexId, entityId, imageId), { maxBytes: storedBytes });
      if (!data) throw fail('missing');
      inspectImage(data, { managed: true });
      const current = await imageOwner(libraryId, codexId, entityId);
      if (current.imageId !== imageId) throw fail('conflict');
      return data;
    },
    async changeImage(libraryId, codexId, entityId, expected, action, optimize) {
      if (!['import', 'remove', 'name', 'icon'].includes(action) ||
        (entityId !== null && ['name', 'icon'].includes(action))) throw fail('malformed');
      const owner = await imageOwner(libraryId, codexId, entityId);
      if (owner.revision !== expected) throw fail('conflict');
      if (action !== 'import' && !owner.imageId) throw fail('missing');
      const checkWrite = bindingGuard(owner.state, codexId);
      await checkWrite();
      const checkRecordScope = entityId === null && owner.state.data.version === 3
        ? bindingGuard(owner.state) : entityId === null ? guard : checkWrite;
      const assertBytes = async expectedBytes => {
        await checkRecordScope();
        if (!sameBytes(expectedBytes, await read(owner.parts))) throw fail('conflict');
      };
      let nextId = owner.imageId;
      let candidate;
      let published = false;
      let bytes;
      try {
        if (action === 'import') {
          const image = await optimize(root);
          if (!image) return;
          inspectImage(image, { managed: true });
          await assertBytes(owner.raw);
          nextId = randomUUID();
          candidate = imageParts(owner.state, codexId, entityId, nextId);
          await ensureDirectory(root, candidate.slice(0, -1), checkWrite);
          await replace(root, candidate, null, image, { guard: checkWrite, link });
          published = true;
          if (!(await read(candidate))?.equals(image)) throw fail('conflict');
        } else if (action === 'remove') {
          nextId = undefined;
        }
        let record;
        let cover;
        if (entityId !== null) {
          const { id, version, ...fields } = owner.record;
          delete fields.imageId;
          if (nextId) fields.imageId = nextId;
          record = recordData('entities', fields, id);
          bytes = json(owner.state.data.legacy[id] ? record : { ...record, codexId });
        } else {
          const codex = { ...owner.state.data.codices[codexId] };
          delete codex.cover;
          if (nextId) {
            const { showName = true, showIcon = false } = owner.cover || {};
            codex.cover = { imageId: nextId, showName: action === 'name' ? !showName : showName,
              showIcon: action === 'icon' ? !showIcon : showIcon };
          }
          cover = codex.cover;
          bytes = owner.state.data.version === 3 ? codexBytes(codexId, codex)
            : libraryBytes({ ...owner.state.data, codices: { ...owner.state.data.codices, [codexId]: codex } });
        }
        await replace(root, owner.parts, owner.raw, bytes, { guard: checkWrite, rename: imageRename });
        const cleanup = owner.imageId && owner.imageId !== nextId
          ? await cleanupImage(imageParts(owner.state, codexId, entityId, owner.imageId), () => assertBytes(bytes))
          : undefined;
        return {
          ...(record ? { record: { ...record, revision: revision(bytes) } } : { cover, revision: revision(bytes) }),
          cleanup
        };
      } catch (error) {
        if (published) {
          const cleanup = await cleanupImage(candidate, async () => {
            const latest = await imageOwner(libraryId, codexId, entityId);
            if (latest.imageId === nextId) throw fail('conflict');
          });
          if (cleanup) error.details = { cleanup };
        }
        throw error;
      }
    },
    async migration() {
      const state = await load({ tolerateDirectoryError: true });
      if (state.data.version !== 1 || state.migrationPending) throw fail('migrationChanged');
      const { catalog } = await loadRecords(state);
      return {
        revision: migrationRevision(state, catalog),
        books: state.bindings.map(({ binding }) => binding),
        problems: [...state.problems, ...catalog.problems],
        ...Object.fromEntries(collections.map(collection =>
          [collection, catalog[collection].map(({ record }) => record)]))
      };
    },
    async migrate(plan) {
      const state = await load({ tolerateDirectoryError: true });
      if (readOnly || state.data.version !== 1 || state.migrationPending) throw fail('migrationChanged');
      const { catalog } = await loadRecords(state);
      if (state.problems.length || catalog.problems.length) throw fail('migrationBlocked');
      if (plan?.revision !== migrationRevision(state, catalog)) throw fail('migrationChanged');
      const ownership = migrationOwnership(state, catalog, plan);
      const backup = ['library.before-codices.json'];
      const checkMetadata = async () => {
        const current = await loadMetadata();
        if (current.data.version !== 1 || current.migrationPending || !current.metadata.equals(state.metadata)) throw fail('migrationChanged');
      };
      try {
        await checkMetadata();
        const previous = await read(backup);
        if (!sameBytes(previous, state.metadata)) {
          let archive;
          if (previous) {
            const prior = libraryData(previous);
            if (prior.version !== 1 || prior.id !== state.data.id) throw fail('migrationRecovery');
            archive = ['library.before-codices.' + revision(previous) + '.json'];
            const saved = await read(archive);
            if (saved && !saved.equals(previous)) throw fail('migrationRecovery');
            if (!saved) await replace(root, archive, null, previous, { guard, link, validate: checkMetadata });
          }
          await replace(root, backup, previous, state.metadata, { guard, link, validate: async () => {
            await checkMetadata();
            if (archive && !(await read(archive))?.equals(previous)) throw fail('migrationRecovery');
          } });
        }
      } catch (error) {
        if (error.code === 'migrationChanged' || error.code === 'hardLinksUnsupported') throw error;
        if (error.code === 'conflict') throw fail('migrationChanged');
        throw fail('migrationRecovery');
      }
      const checkPlan = async () => {
        const current = await load({ tolerateDirectoryError: true });
        const { catalog: currentRecords } = await loadRecords(current);
        if (current.data.version !== 1 || current.migrationPending || current.problems.length || currentRecords.problems.length ||
          migrationRevision(current, currentRecords) !== plan.revision) throw fail('migrationChanged');
        if (!(await read(backup))?.equals(state.metadata)) throw fail('migrationRecovery');
      };
      await replace(root, ['library.json'], state.metadata, libraryBytes({ ...state.data, ...ownership }),
        { guard, validate: checkPlan }).catch(error => {
        if (error.code === 'conflict') throw fail('migrationChanged');
        throw error;
      });
    },
    async changeCodex(id, name, options = {}) {
      if (options === null || typeof options !== 'object' || Array.isArray(options)) throw fail('malformed');
      const { language, expected } = options;
      const state = await load({ tolerateDirectoryError: true });
      await checkWritable(state);
      if (state.data.version < 2) throw fail('migrationRequired');
      if (id !== null) requireCodex(state, id);
      if (expected !== undefined) {
        if (typeof expected !== 'string' || !/^[0-9a-f]{64}$/u.test(expected)) throw fail('malformed');
        if (revision(state.codexMetadata[id] ?? state.metadata) !== expected) throw fail('conflict');
      }
      if (name !== undefined && name !== null && !storyName(name)) throw fail('malformed');
      if ((name === null || name === undefined) && id === null) throw fail('malformed');
      if (language !== undefined && !['en', 'sv'].includes(language)) throw fail('malformed');
      if (name === null && language !== undefined) throw fail('malformed');
      const codexId = id ?? randomUUID();
      const previous = state.data.codices[codexId];
      const nextCodex = name === null
        ? { ...previous, deleted: true }
        : {
          ...previous,
          name: name !== undefined ? name.trim() : previous.name,
          ...(language !== undefined ? { language } : {})
        };
      const codices = { ...state.data.codices, [codexId]: nextCodex };
      const books = Object.fromEntries(Object.entries(state.data.books).map(([id, item]) =>
        [id, name === null && item.owner === codexId ? { ...item, active: false } : item]));
      if (state.data.version === 3) {
        let current = state;
        if (name === null && Object.values(state.data.books).some(item => item.owner === id && item.active)) {
          // Release books first. Retrying after a partial deletion can complete the tombstone.
          await updateMetadata(state, { books }, id);
          current = await loadMetadata();
          if (!sameBytes(state.codexMetadata[codexId], current.codexMetadata[codexId]) ||
            !current.metadata.equals(libraryBytes({ ...state.data, books }))) throw fail('conflict');
        }
        const checkWrite = bindingGuard(current, id);
        if (id === null) await ensureDirectory(root, ['codices', codexId], checkWrite);
        await replace(root, codexParts(codexId), state.codexMetadata[codexId] ?? null,
          codexBytes(codexId, nextCodex), { guard: checkWrite, link });
      } else {
        await updateMetadata(state, { codices, books });
      }
      return codexId;
    },
    async membership(codexId, bindingId, active) {
      const state = await load();
      await checkWritable(state);
      requireCodex(state, codexId);
      if (state.problems.length) throw fail('bindingBlocked');
      if (!state.bindings.some(({ binding }) => binding.id === bindingId)) throw fail('missing');
      const previous = state.data.books[bindingId];
      if (active ? previous?.active && previous.owner !== codexId : previous?.owner !== codexId) {
        throw fail('bookMembership');
      }
      await updateMetadata(state, { books: { ...state.data.books, [bindingId]: { owner: codexId, active } } }, codexId);
    },
    async boundSource(libraryId, id, codexId) {
      if (!bindingUuid(id)) throw fail('malformed');
      const state = await loadMetadata();
      const { data } = state;
      if (data.id !== libraryId) throw fail('conflict');
      if (state.migrationPending) throw fail('migrationRequired');
      if (data.version >= 2) {
        requireCodex(state, codexId);
        const membership = data.books[id];
        if (!membership?.active || membership.owner !== codexId) throw fail('missing');
      }
      const raw = await read(['books', id + '.json']);
      if (!raw) throw fail('ENOENT');
      return bindingData(raw, id, data.sources);
    },
    async relationshipLayout(libraryId, codexId) {
      const state = await loadMetadata();
      if (state.data.id !== libraryId) throw fail('conflict');
      if (state.data.version !== 3 || state.migrationPending || state.layoutMixed) throw fail('migrationRequired');
      requireCodex(state, codexId);
      return readOverviewLayout(await read(overviewParts(codexId)));
    },
    async changeRelationshipLayout(libraryId, codexId, expected, move) {
      const state = await load({ tolerateDirectoryError: true });
      if (state.data.id !== libraryId) throw fail('conflict');
      await checkWritable(state);
      if (state.data.version !== 3) throw fail('migrationRequired');
      requireCodex(state, codexId);
      const parts = overviewParts(codexId);
      const raw = await read(parts);
      const { revision: previous, positions } = readOverviewLayout(raw);
      if (expected !== previous) throw fail('conflict');
      const checkWrite = bindingGuard(state, codexId);
      let validate;
      if (move === null) {
        if (!Object.keys(positions).length) return { revision: previous, positions };
        for (const id of Object.keys(positions)) delete positions[id];
      } else {
        if (!uuid(move?.id) || !overviewPoint(move)) throw fail('malformed');
        const { catalog } = await loadRecords(state, codexId);
        const entity = catalog.entities.find(item => item.record.id === move.id && item.owner === codexId);
        if (!entity) throw fail('recordReference');
        validate = async () => {
          if (!sameBytes(entity.raw, await read(entity.parts))) throw fail('conflict');
        };
        positions[move.id] = { x: Math.round(move.x * 10) / 10, y: Math.round(move.y * 10) / 10 };
      }
      const bytes = overviewBytes(positions);
      if (!sameBytes(raw, bytes)) await replace(root, parts, raw, bytes, { guard: checkWrite, validate, link });
      return readOverviewLayout(bytes);
    },
    async records(codexId) {
      const state = await load({ tolerateDirectoryError: true });
      const { catalog: all } = await loadRecords(state, codexId);
      if (state.migrationPending) throw fail('migrationRequired');
      const catalog = scoped(state, all, codexId);
      const relationshipLayout = state.data.version === 3 && codexId
        ? await read(overviewParts(codexId)).then(readOverviewLayout).catch(error => ({ error: diagnostic(error) }))
        : undefined;
      return {
        libraryId: codexId ?? state.data.id,
        ...(codexId ? { codexLibraryId: state.data.id } : {}),
        ...(relationshipLayout ? { relationshipLayout } : {}),
        books: activeBooks(state, codexId).map(({ binding }) => binding),
        problems: [...state.problems, ...catalog.problems],
        ...Object.fromEntries(collections.map(collection => [collection,
          catalog[collection].map(({ record, revision }) => ({ ...record, revision }))]))
      };
    },
    async changeRecord(libraryId, collection, id, expected, fields, { receipt = false, replacementFor = null, codexId } = {}) {
      if (!collections.includes(collection) ||
        (replacementFor !== null && (collection !== 'entities' || id !== null || !uuid(replacementFor))) ||
        (id === null ? expected !== null || fields === null
          : !uuid(id) || typeof expected !== 'string' || !/^[0-9a-f]{64}$/u.test(expected))) {
        throw fail('malformed');
      }
      const state = await load({ tolerateDirectoryError: true });
      if (state.data.id !== libraryId) throw fail('conflict');
      await checkWritable(state);
      if (collection === 'timelines' && (state.data.version < 2 || !codexId)) throw fail('recordReference');
      const { catalog: all, usedIds } = await loadRecords(state, codexId);
      const catalog = scoped(state, all, codexId);
      if (replacementFor && (usedIds.has(replacementFor) ||
        catalog.problems.some(problem => problem.file === ownedParts(state, codexId, 'entities').join('/')))) throw fail('conflict');
      const existing = catalog[collection].find(item => item.record.id === id);
      if (id !== null && existing?.revision !== expected) throw fail('conflict');
      const checkWrite = bindingGuard(state, codexId);
      let recordId = id;
      if (recordId === null) {
        do { recordId = randomUUID(); } while (usedIds.has(recordId) || recordId === replacementFor);
      }
      const parts = ownedParts(state, codexId, collection, recordId + '.json');
      if (fields === null) {
        await removeFile(parts, existing.raw, checkWrite);
        if (existing.record.imageId) {
          const cleanup = await cleanupImage(imageParts(state, codexId, recordId, existing.record.imageId), async () => {
            await checkWrite();
            if (await read(parts)) throw fail('conflict');
          });
          if (cleanup) return { id: recordId, cleanup };
        }
      } else {
        if (fields && Object.hasOwn(fields, 'imageId')) throw fail('recordReference');
        const record = recordData(collection, existing?.record.imageId
          ? { ...fields, imageId: existing.record.imageId } : fields, recordId);
        const books = new Set(activeBooks(state, codexId).map(({ binding }) => binding.id));
        const activeCatalog = codexId ? { ...catalog, manuscript: catalog.manuscript.filter(({ record }) =>
          books.has(record.target.bookId)) } : catalog;
        validateReferences(collection, record, existing?.record, activeCatalog, books);
        if (codexId && collection === 'manuscript' && !books.has(record.target.bookId)) throw fail('recordReference');
        const bytes = json(codexId && !state.data.legacy[recordId] ? { ...record, codexId } : record);
        const result = receipt ? { ...record, revision: revision(bytes) } : recordId;
        if (sameBytes(existing?.raw ?? null, bytes)) return result;
        await ensureDirectory(root, parts.slice(0, -1), checkWrite);
        await replace(root, parts, existing?.raw ?? null, bytes, { guard: checkWrite, link });
        return result;
      }
      return recordId;
    },
    async documents(libraryId, codexId) {
      await documentScope(libraryId, codexId);
      const problems = [];
      const documents = [];
      const parent = documentDirectory(codexId);
      for (const name of (await directoryNames(parent, problems)).sort()) {
        if (!/\.md$/iu.test(name)) continue;
        const parts = [...parent, name];
        const file = parts.join('/');
        try {
          const id = name.slice(0, -3);
          if (!uuid(id) || !name.endsWith('.md')) throw fail('malformed');
          const raw = await read(parts);
          if (!raw) throw fail('changed');
          documents.push({ ...readDocument(raw, id, codexId), revision: revision(raw) });
        } catch (error) {
          problems.push({ file, kind: diagnostic(error) });
        }
      }
      return { documents, problems };
    },
    async changeDocument(libraryId, codexId, id, expected, fields, carried) {
      if (id === null ? expected !== null || fields === null
        : !uuid(id) || typeof expected !== 'string' || !/^[0-9a-f]{64}$/u.test(expected)) throw fail('malformed');
      const state = await documentScope(libraryId, codexId);
      await checkWritable(state);
      const documentId = id ?? randomUUID();
      const parts = [...documentDirectory(codexId), documentId + '.md'];
      let raw = null;
      let previous;
      if (id !== null) {
        const present = (await directoryNames(documentDirectory(codexId))).includes(id + '.md');
        raw = present ? await read(parts) : null;
        if (!raw || revision(raw) !== expected) throw fail('conflict');
        previous = readDocument(raw, id, codexId);
      }
      const checkWrite = bindingGuard(state, codexId);
      if (fields === null) {
        await removeFile(parts, raw, checkWrite);
        return { id };
      }
      const next = documentFields(fields);
      // Only new references are checked. Saved ones survive while their target is unavailable,
      // also when a new file takes them over from a conflicted or removed original.
      if (id === null && carried !== undefined) previous = documentFields({ title: '', body: '', ...carried });
      const books = new Set(activeBooks(state, codexId).map(({ binding }) => binding.id));
      const added = (values, before) => values.filter(value => !before.includes(value));
      if (added(next.bookIds, previous?.bookIds ?? []).some(value => !books.has(value))) throw fail('recordReference');
      const before = previous?.chronology ?? [];
      const events = added(next.chronology.filter(item => item.kind === 'event').map(item => item.eventId),
        before.filter(item => item.kind === 'event').map(item => item.eventId));
      const timelines = added(next.chronology.flatMap(item => item.timelineIds ?? []),
        before.flatMap(item => item.timelineIds ?? []));
      if (events.length || timelines.length) {
        const catalog = scoped(state, (await loadRecords(state, codexId)).catalog, codexId);
        if (events.some(value => !catalog.entities.some(({ record }) => record.id === value && record.type === 'event')) ||
          timelines.some(value => !catalog.timelines.some(({ record }) => record.id === value))) {
          throw fail('recordReference');
        }
      }
      const bytes = documentBytes(documentId, codexId, next);
      const result = { id: documentId, ...next, revision: revision(bytes) };
      // An unchanged document keeps its bytes, including hand-written line endings.
      if (previous && id !== null) {
        const { id: _id, ...saved } = previous;
        if (documentBytes(documentId, codexId, saved).equals(bytes)) return { ...result, revision: revision(raw) };
      }
      await ensureDirectory(root, documentDirectory(codexId), checkWrite);
      await replace(root, parts, raw, bytes, { guard: checkWrite, link });
      return result;
    },
    async addSource(state) {
      await writable(state);
      const id = randomUUID();
      await replace(root, ['library.json'], state.metadata,
        libraryBytes({ ...state.data, sources: [...state.data.sources, id] }), { guard: bindingGuard(state) });
      return id;
    },
    async syncBindings(state, sourceId, books, { discover = true } = {}) {
      const known = new Map(state.bindings.filter(item => item.binding.sourceId === sourceId)
        .map(item => [item.binding.folderId, item]));
      const ids = new Set(state.bindings.map(item => item.binding.id));
      const changes = [];
      const occupied = [];
      for (const book of books) {
        const previous = known.get(book.id);
        const binding = previous
          ? { ...previous.binding, lastKnownTitle: book.title || previous.binding.lastKnownTitle }
          : { id: discoveredId(sourceId, book.id), sourceId, folderId: book.id, lastKnownTitle: book.title };
        if (!previous && ids.has(binding.id)) {
          occupied.push({ file: 'books/' + binding.id + '.json', folderId: book.id, kind: 'occupied' });
          continue;
        }
        if (!previous && !discover) continue;
        ids.add(binding.id);
        if (previous?.binding.lastKnownTitle !== binding.lastKnownTitle) changes.push({ previous, binding });
      }
      if (!changes.length) return occupied;
      if (!state.data.sources.includes(sourceId)) throw fail('conflict');
      await writable(state);
      const checkWrite = bindingGuard(state);
      await ensureDirectory(root, ['books'], checkWrite);
      for (const { previous, binding } of changes) {
        await replace(root, ['books', binding.id + '.json'], previous?.raw ?? null, bindingBytes(binding),
          { guard: checkWrite });
      }
      return occupied;
    },
    async relink(state, bindingId, folderId, title) {
      await writable(state);
      const item = state.bindings.find(item => item.binding.id === bindingId);
      if (!item || !bookFolder(folderId) || state.bindings.some(({ binding }) =>
        binding.sourceId === item.binding.sourceId && binding.folderId === folderId)) throw fail('conflict');
      const binding = { ...item.binding, folderId, lastKnownTitle: title || item.binding.lastKnownTitle };
      await replace(root, ['books', binding.id + '.json'], item.raw, bindingBytes(binding),
        { guard: bindingGuard(state) });
    }
  };
}
