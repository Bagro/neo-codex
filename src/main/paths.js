import { lstat, readlink, realpath } from 'node:fs/promises';
import path from 'node:path';

export function fail(code) {
  return Object.assign(new Error(code), { code });
}

function pathKey(location) {
  if (process.platform === 'darwin') return location.normalize('NFC').toLowerCase();
  return process.platform === 'win32' ? location.toLowerCase() : location;
}

export function samePath(a, b) {
  return pathKey(a) === pathKey(b);
}

export function within(root, item) {
  const relative = path.relative(root, item);
  if (samePath(root, item) || pathKey(item).startsWith(pathKey(root) + path.sep)) {
    return true;
  }
  return !relative || (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative));
}

export function separate(a, b) {
  if (within(a, b) || within(b, a)) throw fail('overlap');
}

export function component(name) {
  return typeof name === 'string' && name.length <= 240 &&
    !/[<>:"/\\|?*\x00-\x1f]/u.test(name) && !/[. ]$/u.test(name) && name.length > 0 &&
    !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:[.]|$)/iu.test(name);
}

export async function canonical(location, links = 0) {
  if (typeof location !== 'string' || !path.isAbsolute(location)) throw fail('unsafe');
  const absolute = path.resolve(location);
  const info = await lstat(absolute).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (info) {
    try {
      return await realpath(absolute);
    } catch (error) {
      if (error.code !== 'ENOENT' || !info.isSymbolicLink() || links >= 40) throw error;
      const target = await readlink(absolute);
      return canonical(path.resolve(path.dirname(absolute), target), links + 1);
    }
  }
  return path.join(await canonical(path.dirname(absolute), links), path.basename(absolute));
}

// Validate each directory entry individually, including the root after a move.
export async function entry(root, parts, directory = false) {
  const base = await lstat(root);
  if (!base.isDirectory() || base.isSymbolicLink() || !samePath(await realpath(root), root)) {
    throw fail('unsafe');
  }
  let location = root;
  let info = base;
  for (const [index, part] of parts.entries()) {
    if (!component(part)) throw fail('unsafe');
    location = path.join(location, part);
    info = await lstat(location);
    const needsDirectory = directory || index < parts.length - 1;
    if (info.isSymbolicLink() || (needsDirectory ? !info.isDirectory() : !info.isFile()) ||
      !samePath(await realpath(location), location)) throw fail('unsafe');
  }
  return { location, info };
}
