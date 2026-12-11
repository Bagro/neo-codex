import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { bookFolder } from './neo.js';
import { canonical, entry, fail, samePath, separate } from './paths.js';

const uuid = value => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(value);
const ordered = values => [...values].sort();
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');

export async function snapshot(root, parts) {
  try {
    const { location, info } = await entry(root, parts);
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
      if (offset !== current.size || current.ctimeMs !== after.ctimeMs ||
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
  platform = process.platform, rename = fs.rename, wait = delay, guard = async () => {}
} = {}) {
  const parentParts = parts.slice(0, -1);
  const target = path.join(root, ...parts);
  const temp = path.join(path.dirname(target), '.codex-' + randomUUID() + '.tmp');
  let created = false;
  let directory;
  async function checkParent() {
    await guard();
    const parent = await entry(root, parentParts, true);
    if (directory && (parent.info.ino !== directory.ino || parent.info.dev !== directory.dev)) {
      throw fail('conflict');
    }
    directory = parent.info;
  }
  try {
    await checkParent();
    const fd = await fs.open(temp, 'wx', 0o600);
    created = true;
    try {
      await fd.writeFile(bytes);
      await fd.sync();
    } finally {
      await fd.close();
    }
    for (const delayMs of [50, 100, 200, null]) {
      await checkParent();
      if (!sameBytes(expected, await snapshot(root, parts))) throw fail('conflict');
      await checkParent();
      try {
        await rename(temp, target);
        created = false;
        return;
      } catch (error) {
        if (platform !== 'win32' || delayMs === null ||
          !['EACCES', 'EBUSY', 'EPERM'].includes(error.code)) throw error;
        await wait(delayMs);
      }
    }
  } finally {
    if (created) {
      await checkParent().then(() => fs.unlink(temp)).catch(() => {});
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

export async function openStore(location, exclusions, { create = true } = {}) {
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
  const raw = await snapshot(root, ['library.json']);
  if (!raw) {
    if (!create) throw fail('ENOENT');
    // Only the chosen final folder may be created. Its parent must exist.
    await fs.mkdir(root, { mode: 0o700 }).catch(error => {
      if (error.code !== 'EEXIST') throw error;
    });
    const { location } = await entry(root, [], true);
    const names = await fs.readdir(location);
    if (names.some(name => !['.git', '.gitattributes', '.gitignore', '.DS_Store', 'Thumbs.db', 'Desktop.ini'].includes(name))) {
      throw fail('nonempty');
    }
    await replace(root, ['library.json'], null, libraryBytes({ id: randomUUID(), sources: [] }), { guard });
  } else {
    libraryData(raw);
  }
  return {
    root,
    async load() {
      const metadata = await snapshot(root, ['library.json']);
      if (!metadata) throw fail('conflict');
      const data = libraryData(metadata);
      const bindings = [];
      const names = await entry(root, ['books'], true).then(({ location }) => fs.readdir(location)).catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return [];
      });
      const keys = new Map();
      for (const name of names.sort()) {
        const id = name.slice(0, -5);
        if (!name.endsWith('.json') || !uuid(id)) continue;
        const raw = await snapshot(root, ['books', name]);
        if (!raw) throw fail('conflict');
        const binding = bindingData(raw, id, data.sources);
        if (!keys.has(binding.sourceId)) keys.set(binding.sourceId, new Set());
        const folders = keys.get(binding.sourceId);
        if (folders.has(binding.folderId)) throw fail('conflict');
        folders.add(binding.folderId);
        bindings.push({ binding, raw });
      }
      return { metadata, data, bindings };
    },
    async addSource(state) {
      const id = randomUUID();
      await replace(root, ['library.json'], state.metadata,
        libraryBytes({ ...state.data, sources: [...state.data.sources, id] }), { guard });
      return id;
    },
    async syncBindings(state, sourceId, books) {
      const known = new Map(state.bindings.filter(item => item.binding.sourceId === sourceId)
        .map(item => [item.binding.folderId, item]));
      if (books.length === 0) return;
      await guard();
      await entry(root, [], true);
      await fs.mkdir(path.join(root, 'books'), { mode: 0o700 }).catch(error => {
        if (error.code !== 'EEXIST') throw error;
      });
      for (const book of books) {
        const previous = known.get(book.id);
        const binding = previous
          ? { ...previous.binding, lastKnownTitle: book.title || previous.binding.lastKnownTitle }
          : { id: randomUUID(), sourceId, folderId: book.id, lastKnownTitle: book.title };
        const before = previous?.raw ?? null;
        const after = bindingBytes(binding);
        if (previous?.binding.lastKnownTitle === binding.lastKnownTitle) continue;
        await replace(root, ['books', binding.id + '.json'], before, after, {
          guard: async () => {
            await guard();
            if (!(await snapshot(root, ['library.json']))?.equals(state.metadata)) throw fail('conflict');
          }
        });
      }
    },
    async relink(state, bindingId, folderId, title) {
      const item = state.bindings.find(item => item.binding.id === bindingId);
      if (!item || !bookFolder(folderId) || state.bindings.some(({ binding }) =>
        binding.sourceId === item.binding.sourceId && binding.folderId === folderId)) throw fail('conflict');
      const binding = { ...item.binding, folderId, lastKnownTitle: title || item.binding.lastKnownTitle };
      await replace(root, ['books', binding.id + '.json'], item.raw, bindingBytes(binding), { guard });
    }
  };
}
