import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';

export function fail(code) {
  return Object.assign(new Error(code), { code });
}

export function samePath(a, b) {
  return process.platform === 'linux' ? a === b : a.toLowerCase() === b.toLowerCase();
}

export function within(root, item) {
  const relative = path.relative(root, item);
  if (process.platform !== 'linux' && item.toLowerCase().startsWith(root.toLowerCase() + path.sep)) {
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

export async function canonical(location) {
  if (typeof location !== 'string' || !path.isAbsolute(location)) throw fail('unsafe');
  const absolute = path.resolve(location);
  const info = await lstat(absolute).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (info) return realpath(absolute);
  return path.join(await canonical(path.dirname(absolute)), path.basename(absolute));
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
