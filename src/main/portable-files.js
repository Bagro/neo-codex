import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { component, entry, fail } from './paths.js';
import { uuid } from './records.js';

export const sameEntry = (a, b) => a.ino === b.ino && a.dev === b.dev;
export const temporaryPrefix = name => '.codex-publish-' + createHash('sha256').update(name).digest('hex') + '-';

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

async function readVerified(root, parts, guard, maxBytes, consume) {
  try {
    let { location, info } = await entry(root, parts);
    if (guard && info.nlink === 2) {
      await recoverPublication(root, parts, guard, info);
      ({ location, info } = await entry(root, parts));
    }
    const file = await fs.open(location, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW || 0));
    try {
      const current = await file.stat();
      if (!current.isFile() || !sameEntry(info, current) || current.nlink !== 1 || current.size > maxBytes) {
        throw fail('unsafe');
      }
      const result = await consume(file, current.size);
      const after = await file.stat();
      if (current.size !== after.size || after.nlink !== 1 || current.ctimeMs !== after.ctimeMs ||
        current.mtimeMs !== after.mtimeMs) throw fail('conflict');
      return result;
    } finally {
      await file.close();
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

export function snapshot(root, parts, { guard, maxBytes = 4 * 1024 * 1024 } = {}) {
  return readVerified(root, parts, guard, maxBytes, async (file, size) => {
    const data = Buffer.alloc(size);
    let offset = 0;
    while (offset < size) {
      const { bytesRead } = await file.read(data, offset, size - offset, offset);
      if (!bytesRead) throw fail('conflict');
      offset += bytesRead;
    }
    return data;
  });
}

// Backups also include user files outside the app's managed collections.
export function fileRevision(root, parts, { guard, copyTo } = {}) {
  return readVerified(root, parts, guard, Infinity, async (file, size) => {
    const digest = createHash('sha256');
    const buffer = Buffer.alloc(Math.min(size, 64 * 1024));
    let offset = 0;
    while (offset < size) {
      const { bytesRead } = await file.read(buffer, 0, Math.min(buffer.length, size - offset), offset);
      if (!bytesRead) throw fail('conflict');
      const bytes = buffer.subarray(0, bytesRead);
      digest.update(bytes);
      if (copyTo) await copyTo.writeFile(bytes);
      offset += bytesRead;
    }
    return digest.digest('hex');
  });
}

export function sameBytes(a, b) {
  return a === null ? b === null : b !== null && a.equals(b);
}

export const revision = raw => createHash('sha256').update(raw).digest('hex');
export async function replace(root, parts, expected, bytes, {
  platform = process.platform, rename = fs.rename, link = fs.link, unlink = fs.unlink,
  wait = delay, guard = async () => {}, validate, write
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
      if (write) await write(fd);
      else await fd.writeFile(bytes);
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

export async function ensureDirectory(root, parts, guard) {
  if (!parts.every(component)) throw fail('unsafe');
  for (let length = 1; length <= parts.length; length++) {
    await guard();
    const parent = await entry(root, parts.slice(0, length - 1), true);
    await fs.mkdir(path.join(parent.location, parts[length - 1]), { mode: 0o700 }).catch(error => {
      if (error.code !== 'EEXIST') throw error;
    });
    await entry(root, parts.slice(0, length), true);
  }
}
