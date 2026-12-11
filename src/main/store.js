import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { bookFolder } from './neo.js';
import { canonical, entry, fail, samePath, separate } from './paths.js';

const uuid = value => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(value);
const bindingUuid = value => uuid(value) ||
  /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(value);
const bindingNamespace = Buffer.from('033b309086d7446db4c5c6e2952f4868', 'hex');
const ordered = values => [...values].sort();
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');

function discoveredId(sourceId, folderId) {
  const hash = createHash('sha1').update(bindingNamespace)
    .update(JSON.stringify([sourceId, folderId])).digest();
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString('hex');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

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

export async function snapshot(root, parts, { guard } = {}) {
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
        current.nlink !== 1 || current.size > 4 * 1024 * 1024) throw fail('unsafe');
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

export async function replace(root, parts, expected, bytes, {
  platform = process.platform, rename = fs.rename, link = fs.link, unlink = fs.unlink,
  wait = delay, guard = async () => {}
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

function parse(raw) {
  let value;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
  } catch {
    throw fail('malformed');
  }
  if (Number.isInteger(value?.version) && value.version > 1) throw fail('newer');
  if (value?.version !== 1) throw fail('malformed');
  return value;
}

export function libraryBytes(data) {
  return json({ version: 1, id: data.id, sources: ordered(data.sources) });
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

function libraryData(raw) {
  const value = parse(raw);
  if (Object.keys(value).length !== 3 || !uuid(value.id) || !Array.isArray(value.sources) || !value.sources.every(uuid) ||
    new Set(value.sources).size !== value.sources.length) throw fail('malformed');
  return value;
}

function bindingData(raw, id, sources) {
  const value = parse(raw);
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

export async function openStore(location, exclusions, { create = true, link = fs.link } = {}) {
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
    if (names.includes('.gitattributes') && names.some(name => name.startsWith(temporaryPrefix('.gitattributes')))) {
      await read(['.gitattributes']);
      names = await fs.readdir(location);
    }
    if (names.some(name => !['.git', '.gitattributes', '.gitignore', '.DS_Store', 'Thumbs.db', 'Desktop.ini'].includes(name))) {
      throw fail('nonempty');
    }
    try {
      if (!names.includes('.gitattributes')) {
        await replace(root, ['.gitattributes'], null, Buffer.from('*.json text eol=lf\n'), { guard, link });
      }
      await replace(root, ['library.json'], null, libraryBytes({ id: randomUUID(), sources: [] }), { guard, link });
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
  async function load() {
    const metadata = await read(['library.json']);
    if (!metadata) throw fail('conflict');
    const data = libraryData(metadata);
    const groups = new Map();
    const problems = [];
    const names = await entry(root, ['books'], true).then(({ location }) => fs.readdir(location)).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return [];
    });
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
        const kind = ['malformed', 'newer', 'unsafe', 'changed'].includes(error.code) ? error.code
          : error.code === 'conflict' ? 'changed' : 'unreadable';
        problems.push({ file, kind });
      }
    }
    const bindings = [];
    for (const group of groups.values()) {
      if (group.length === 1) bindings.push(group[0]);
      else for (const { file } of group) problems.push({ file, kind: 'duplicate' });
    }
    return { metadata, data, bindings, problems };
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

  return {
    root, load,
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
