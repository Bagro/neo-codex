import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { bookFolder } from './neo.js';
import { canonical, entry, fail, samePath, separate } from './paths.js';

import { coverData, emptyOwnership, libraryBytes, libraryData, migrationOwnership, storyName } from './codices.js';
export { libraryBytes } from './codices.js';

import { inspectImage, storedBytes } from './image-format.js';
import { bindingUuid, collections, parseVersioned, readRecord, recordData, uuid, validateReferences } from './records.js';

const bindingNamespace = Buffer.from('033b309086d7446db4c5c6e2952f4868', 'hex');
const publicationIgnore = Buffer.from(['', 'books', ...collections, 'images']
  .map(directory => (directory ? '/' + directory : '') + '/.codex-publish-*.tmp\n').join(''));
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');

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

const sameEntry = (a, b) => a.ino === b.ino && a.dev === b.dev;
const temporaryPrefix = name => '.codex-publish-' + createHash('sha256').update(name).digest('hex') + '-';

async function recoverPublication(root, parts, guard, info) {
  if (process.getuid && info.uid !== process.getuid()) throw fail('unsafe');
  const parentParts = parts.slice(0, -1);
  const parent = await entry(root, parentParts, true);
  const prefix = temporaryPrefix(parts.at(-1));
  const names = (await fs.readdir(parent.location)).filter(name =>
    name.startsWith(prefix) && name.endsWith('.tmp') && uuid(name.slice(prefix.length, -4)));
  for (const name of names) {
    const temporary = [...parentParts, name];
    const candidate = await entry(root, temporary).catch(() => null);
    if (!candidate || !sameEntry(info, candidate.info)) continue;
    await guard();
    const currentParent = await entry(root, parentParts, true);
    const target = await entry(root, parts);
    const temp = await entry(root, temporary).catch(() => null);
    if (sameEntry(info, target.info) && target.info.nlink === 1) return;
    if (!temp || !sameEntry(parent.info, currentParent.info) ||
      ![target.info, temp.info].every(item => sameEntry(info, item) && item.nlink === 2)) {
      throw fail('unsafe');
    }
    // Both names refer to this publication's inode and there are no other links.
    await fs.unlink(temp.location).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    const published = await entry(root, parts);
    if (!sameEntry(info, published.info) || published.info.nlink !== 1) throw fail('unsafe');
    return;
  }
  const published = await entry(root, parts);
  if (!sameEntry(info, published.info) || published.info.nlink !== 1) throw fail('unsafe');
}

export async function snapshot(root, parts, { guard, maxBytes = 4 * 1024 * 1024 } = {}) {
  try {
    let { location, info } = await entry(root, parts);
    if (guard && info.nlink === 2) {
      await recoverPublication(root, parts, guard, info);
      ({ location, info } = await entry(root, parts));
    }
    const file = await fs.open(location, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW || 0));
    try {
      const current = await file.stat();
      if (!current.isFile() || current.ino !== info.ino || current.dev !== info.dev ||
        current.nlink !== 1 || current.size > maxBytes) throw fail('unsafe');
      const data = Buffer.alloc(current.size + 1);
      let offset = 0;
      while (offset < data.length) {
        const { bytesRead } = await file.read(data, offset, data.length - offset, offset);
        if (!bytesRead) break;
        offset += bytesRead;
      }
      const after = await file.stat();
      if (offset !== current.size || after.nlink !== 1 || current.ctimeMs !== after.ctimeMs ||
        current.mtimeMs !== after.mtimeMs) throw fail('conflict');
      return data.subarray(0, offset);
    } finally {
      await file.close();
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

function sameBytes(a, b) {
  return a === null ? b === null : b !== null && a.equals(b);
}

const revision = raw => createHash('sha256').update(raw).digest('hex');
const diagnostic = error => ['recordReference', 'malformed', 'newer', 'unsafe', 'changed', 'recordConflict'].includes(error.code) ? error.code
  : error.code === 'conflict' ? 'changed' : 'unreadable';

export async function replace(root, parts, expected, bytes, {
  platform = process.platform, rename = fs.rename, link = fs.link, unlink = fs.unlink,
  wait = delay, guard = async () => {}, validate
} = {}) {
  const parentParts = parts.slice(0, -1);
  const target = path.join(root, ...parts);
  const tempParts = [...parentParts, temporaryPrefix(parts.at(-1)) + randomUUID() + '.tmp'];
  const temp = path.join(root, ...tempParts);
  let created = false;
  let published = false;
  let identity;
  let directory;
  async function checkParent() {
    const parent = await entry(root, parentParts, true);
    if (directory && (parent.info.ino !== directory.ino || parent.info.dev !== directory.dev)) {
      throw fail('conflict');
    }
    directory = parent.info;
  }
  async function checkWrite() {
    await guard();
    await checkParent();
  }
  try {
    await checkWrite();
    const fd = await fs.open(temp, 'wx', 0o600);
    created = true;
    try {
      identity = await fd.stat();
      await fd.writeFile(bytes);
      await fd.sync();
    } finally {
      await fd.close();
    }
    for (const delayMs of [50, 100, 200, null]) {
      await checkWrite();
      if (validate) await validate();
      if (!sameBytes(expected, await snapshot(root, parts, { guard }))) throw fail('conflict');
      await checkWrite();
      const staging = await entry(root, tempParts);
      if (!sameEntry(identity, staging.info) || staging.info.nlink !== 1) throw fail('unsafe');
      try {
        if (expected === null) {
          // Publish complete bytes without replacing a file created after the check.
          await link(temp, target);
          published = true;
        } else {
          await rename(temp, target);
          created = false;
        }
        return;
      } catch (error) {
        if (expected === null && error.code === 'EEXIST') throw fail('conflict');
        if (expected === null && ['ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EXDEV'].includes(error.code)) {
          throw fail('hardLinksUnsupported');
        }
        if (platform !== 'win32' || delayMs === null ||
          !['EACCES', 'EBUSY', 'EPERM'].includes(error.code)) throw error;
        await wait(delayMs);
      }
    }
  } finally {
    if (created) {
      await checkWrite().then(async () => {
        const staging = await entry(root, tempParts);
        if (!identity || !sameEntry(identity, staging.info) || staging.info.nlink !== (published ? 2 : 1)) return;
        if (published) {
          const target = await entry(root, parts);
          if (!sameEntry(identity, target.info) || target.info.nlink !== 2) return;
        }
        await unlink(temp);
      }).catch(() => {});
    }
  }
}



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

export async function openStore(location, exclusions, { create = true, link = fs.link, standalone = false, imageRename = fs.rename, imageUnlink = fs.unlink } = {}) {
  const root = await canonical(location);
  const guard = async () => {
    if (!samePath(root, await canonical(root))) throw fail('unsafe');
    for (const excluded of exclusions()) {
      separate(root, excluded);
      separate(root, await canonical(excluded));
    }
  };
  await guard();
  await checkAncestors(root);
  const read = parts => snapshot(root, parts, { guard });
  const raw = await read(['library.json']);
  if (!raw) {
    if (!create) throw fail('ENOENT');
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
        await replace(root, ['.gitattributes'], null, Buffer.from('*.json text eol=lf\n'), { guard, link });
      }
      if (!names.includes('.gitignore')) {
        await replace(root, ['.gitignore'], null, publicationIgnore, { guard, link });
      }
      await replace(root, ['library.json'], null, libraryBytes({ id: randomUUID(), sources: [], ...(standalone && emptyOwnership()) }), { guard, link });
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
  async function loadMetadata() {
    const metadata = await read(['library.json']);
    if (!metadata) throw fail('conflict');
    return { metadata, data: libraryData(metadata) };
  }

  async function load({ tolerateDirectoryError = false } = {}) {
    const { metadata, data } = await loadMetadata();
    const groups = new Map();
    const problems = [];
    const names = await directoryNames('books', tolerateDirectoryError ? problems : undefined);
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
    return { metadata, data, bindings, problems, names };
  }

  async function directoryNames(collection, problems) {
    try {
      const { location } = await entry(root, [collection], true);
      return await fs.readdir(location);
    } catch (error) {
      if (error.code !== 'ENOENT') {
        if (!problems) throw error;
        problems.push({ file: collection, kind: diagnostic(error) });
      }
      return [];
    }
  }

  async function loadRecords(state) {
    const problems = [];
    const catalog = { problems, ...Object.fromEntries(collections.map(collection => [collection, []])) };
    const entries = [];
    const usedIds = new Set([state.data.id, ...state.data.sources,
      ...Object.keys(state.data.codices || {}),
      ...state.names.filter(name => name.endsWith('.json')).map(name => name.slice(0, -5))]);
    const duplicates = new Set();
    for (const collection of collections) {
      if (collection === 'timelines' && state.data.version === 1) continue;
      const names = await directoryNames(collection, problems);
      for (const name of names.sort()) {
        if (!/\.json$/iu.test(name)) continue;
        const file = collection + '/' + name;
        const id = name.slice(0, -5);
        if (!uuid(id) || !name.endsWith('.json')) {
          problems.push({ file, kind: 'malformed' });
          continue;
        }
        entries.push({ collection, name, file, id });
        if (usedIds.has(id)) duplicates.add(id);
        usedIds.add(id);
      }
    }
    for (const { collection, name, file, id } of entries) {
      try {
        if (duplicates.has(id)) {
          problems.push({ file, kind: 'recordDuplicate' });
          continue;
        }
        const raw = await read([collection, name]);
        if (!raw) throw fail('changed');
        let owner;
        const resolveOwner = codexId => {
          owner = codexId === undefined ? state.data.legacy[id] : codexId;
          if (!uuid(owner) || !Object.hasOwn(state.data.codices, owner) ||
            (state.data.legacy[id] && state.data.legacy[id] !== owner)) throw fail('recordReference');
        };
        const record = readRecord(collection, raw, id, state.data.version === 2 ? resolveOwner : undefined);
        if (record.imageId && !owner) throw fail('recordReference');
        catalog[collection].push({ record, revision: revision(raw), raw, owner });
      } catch (error) {
        problems.push({ file, kind: diagnostic(error) });
      }
    }
    return { catalog, usedIds };
  }

  async function writable(state) {
    const current = await load();
    if (state.problems.length || current.problems.length) throw fail('bindingBlocked');
    if (!current.metadata.equals(state.metadata) || current.bindings.length !== state.bindings.length ||
      current.bindings.some((item, index) => !item.raw.equals(state.bindings[index].raw))) throw fail('conflict');
  }

  const bindingGuard = state => async () => {
    await guard();
    if (!(await read(['library.json']))?.equals(state.metadata)) throw fail('conflict');
  };

  function requireCodex(state, codexId) {
    if (!uuid(codexId) || !Object.hasOwn(state.data.codices || {}, codexId) ||
      state.data.codices[codexId].deleted) throw fail('conflict');
  }

  function scoped(state, catalog, codexId) {
    if (state.data.version === 1 && codexId === undefined) return catalog;
    requireCodex(state, codexId);
    return { problems: catalog.problems, ...Object.fromEntries(collections.map(collection =>
      [collection, catalog[collection].filter(item => item.owner === codexId)])) };
  }

  const activeBooks = (state, codexId) => state.bindings.filter(({ binding }) => {
    if (state.data.version === 1) return true;
    const membership = state.data.books[binding.id];
    return membership?.active && membership.owner === codexId;
  });

  async function updateMetadata(state, fields) {
    await replace(root, ['library.json'], state.metadata, libraryBytes({ ...state.data, ...fields }), { guard });
  }

  // A reference can resolve only within its own immutable Codex and record identity.
  const imageParts = (codexId, entityId, id) => ['images', `${codexId}.${entityId ?? 'cover'}.${id}.webp`];

  async function cleanupImage(parts, authorize) {
    try {
      await guard();
      const parent = await entry(root, ['images'], true).catch(error => {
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
      const current = await entry(root, ['images'], true);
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

  async function entityImageOwner(state, codexId, entityId) {
    if (!uuid(entityId)) throw fail('malformed');
    const names = await directoryNames('books', []);
    const { catalog } = await loadRecords({ ...state, names });
    const owner = catalog.entities.find(item => item.record.id === entityId && item.owner === codexId);
    if (!owner || owner.record.type === 'event') throw fail('recordReference');
    return owner;
  }

  async function imageOwner(libraryId, codexId, entityId) {
    const state = await loadMetadata();
    if (state.data.id !== libraryId) throw fail('conflict');
    requireCodex(state, codexId);
    if (entityId !== null) {
      const current = await entityImageOwner(state, codexId, entityId);
      return { state, ...current, parts: ['entities', entityId + '.json'], imageId: current.record.imageId };
    }
    const cover = state.data.codices[codexId].cover;
    return { state, cover, parts: ['library.json'], raw: state.metadata,
      revision: revision(state.metadata), imageId: cover?.imageId };
  }

  return {
    root, load, loadMetadata,
    async managedImage(libraryId, codexId, entityId, imageId) {
      const owner = await imageOwner(libraryId, codexId, entityId);
      if (!uuid(imageId) || owner.imageId !== imageId) throw fail('recordReference');
      const data = await snapshot(root, imageParts(codexId, entityId, imageId), { maxBytes: storedBytes });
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
      const checkWrite = bindingGuard(owner.state);
      // The cover's revision already covers all of library.json.
      const checkRecordScope = entityId === null ? guard : checkWrite;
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
          candidate = imageParts(codexId, entityId, nextId);
          await guard();
          await entry(root, [], true);
          await fs.mkdir(path.join(root, 'images'), { mode: 0o700 }).catch(error => {
            if (error.code !== 'EEXIST') throw error;
          });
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
          bytes = libraryBytes({ ...owner.state.data, codices: { ...owner.state.data.codices, [codexId]: codex } });
        }
        await replace(root, owner.parts, owner.raw, bytes, { guard: checkWrite, rename: imageRename });
        const cleanup = owner.imageId && owner.imageId !== nextId
          ? await cleanupImage(imageParts(codexId, entityId, owner.imageId), () => assertBytes(bytes))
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
      if (state.data.version !== 1) throw fail('migrationChanged');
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
      if (state.data.version !== 1) throw fail('migrationChanged');
      const { catalog } = await loadRecords(state);
      if (state.problems.length || catalog.problems.length) throw fail('migrationBlocked');
      if (plan?.revision !== migrationRevision(state, catalog)) throw fail('migrationChanged');
      const ownership = migrationOwnership(state, catalog, plan);
      const backup = ['library.before-codices.json'];
      const checkMetadata = async () => {
        const current = await loadMetadata();
        if (current.data.version !== 1 || !current.metadata.equals(state.metadata)) throw fail('migrationChanged');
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
        if (current.data.version !== 1 || current.problems.length || currentRecords.problems.length ||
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
      if (state.data.version !== 2) throw fail('migrationRequired');
      if (id !== null) requireCodex(state, id);
      if (expected !== undefined) {
        if (typeof expected !== 'string' || !/^[0-9a-f]{64}$/u.test(expected)) throw fail('malformed');
        if (revision(state.metadata) !== expected) throw fail('conflict');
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
      await updateMetadata(state, { codices, books });
      return codexId;
    },
    async membership(codexId, bindingId, active) {
      const state = await load();
      requireCodex(state, codexId);
      if (state.problems.length) throw fail('bindingBlocked');
      if (!state.bindings.some(({ binding }) => binding.id === bindingId)) throw fail('missing');
      const previous = state.data.books[bindingId];
      if (active ? previous?.active && previous.owner !== codexId : previous?.owner !== codexId) {
        throw fail('bookMembership');
      }
      await updateMetadata(state, { books: { ...state.data.books, [bindingId]: { owner: codexId, active } } });
    },
    async boundSource(libraryId, id, codexId) {
      if (!bindingUuid(id)) throw fail('malformed');
      const state = await loadMetadata();
      const { data } = state;
      if (data.id !== libraryId) throw fail('conflict');
      if (data.version === 2) {
        requireCodex(state, codexId);
        const membership = data.books[id];
        if (!membership?.active || membership.owner !== codexId) throw fail('missing');
      }
      const raw = await read(['books', id + '.json']);
      if (!raw) throw fail('ENOENT');
      return bindingData(raw, id, data.sources);
    },
    async records(codexId) {
      const state = await load({ tolerateDirectoryError: true });
      const { catalog: all } = await loadRecords(state);
      const catalog = scoped(state, all, codexId);
      return {
        libraryId: codexId ?? state.data.id,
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
      if (collection === 'timelines' && (state.data.version !== 2 || !codexId)) throw fail('recordReference');
      const { catalog: all, usedIds } = await loadRecords(state);
      const catalog = scoped(state, all, codexId);
      if (replacementFor && (usedIds.has(replacementFor) ||
        catalog.problems.some(problem => problem.file === 'entities'))) throw fail('conflict');
      const existing = catalog[collection].find(item => item.record.id === id);
      if (id !== null && existing?.revision !== expected) throw fail('conflict');
      const checkWrite = bindingGuard(state);
      let recordId = id;
      if (recordId === null) {
        do { recordId = randomUUID(); } while (usedIds.has(recordId) || recordId === replacementFor);
      }
      const parts = [collection, recordId + '.json'];
      if (fields === null) {
        await checkWrite();
        const parent = await entry(root, [collection], true);
        const original = await entry(root, parts);
        if (!sameBytes(existing.raw, await read(parts))) throw fail('conflict');
        const current = await entry(root, [collection], true);
        if (!sameEntry(parent.info, current.info)) throw fail('conflict');
        const target = await entry(root, parts);
        if (target.info.nlink !== 1 || !sameEntry(original.info, target.info) ||
          original.info.ctimeMs !== target.info.ctimeMs ||
          original.info.mtimeMs !== target.info.mtimeMs) throw fail('conflict');
        await fs.unlink(target.location);
        if (existing.record.imageId) {
          const cleanup = await cleanupImage(imageParts(codexId, recordId, existing.record.imageId), async () => {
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
        await checkWrite();
        await entry(root, [], true);
        await fs.mkdir(path.join(root, collection), { mode: 0o700 }).catch(error => {
          if (error.code !== 'EEXIST') throw error;
        });
        await replace(root, parts, existing?.raw ?? null, bytes, { guard: checkWrite, link });
        return result;
      }
      return recordId;
    },
    async addSource(state) {
      await writable(state);
      const id = randomUUID();
      await replace(root, ['library.json'], state.metadata,
        libraryBytes({ ...state.data, sources: [...state.data.sources, id] }), { guard });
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
      await guard();
      await entry(root, [], true);
      await fs.mkdir(path.join(root, 'books'), { mode: 0o700 }).catch(error => {
        if (error.code !== 'EEXIST') throw error;
      });
      for (const { previous, binding } of changes) {
        await replace(root, ['books', binding.id + '.json'], previous?.raw ?? null, bindingBytes(binding),
          { guard: bindingGuard(state) });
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
