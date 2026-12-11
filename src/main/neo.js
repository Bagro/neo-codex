import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { lstat, open, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { component, entry, fail, within } from './paths.js';

const exec = promisify(execFile);
const megabyte = 1024 * 1024;
const pageKinds = new Set(['cover', 'copyright', 'dedication', 'epigraph', 'prologue', 'part',
  'epilogue', 'acknowledgments', 'about']);
const chapterKinds = new Set([...pageKinds, 'chapter', 'unnumbered', 'contents']);
const storyKinds = new Set(['chapter', 'unnumbered', 'prologue', 'epilogue']);
const own = (map, key) => map && Object.hasOwn(map, key) ? map[key] : undefined;
const list = value => Array.isArray(value) ? value : [];
const text = value => typeof value === 'string' ? value.trim() : '';
export const bookFolder = name => component(name) && /^book-.+/u.test(name);
const chapterId = name => component(name) && name.length < 236;

function knownOnDemand(root) {
  const home = homedir();
  const providers = process.platform === 'win32'
    ? [process.env.OneDrive, process.env.OneDriveConsumer, process.env.OneDriveCommercial,
      path.join(home, 'OneDrive')]
    : process.platform === 'darwin'
      ? [path.join(home, 'Library', 'CloudStorage'), path.join(home, 'Library', 'Mobile Documents')]
      : [];
  return providers.some(provider => provider && within(path.resolve(provider), root));
}

async function availability(location, info) {
  if (process.platform !== 'darwin') return;
  if (!info.isDirectory() && (info.size === 0 || info.blocks > 0)) return;
  const { stdout } = await exec('/usr/bin/stat', ['-f', '%Xf', location], { timeout: 1500 })
    .catch(() => { throw fail('unavailable'); });
  const flags = Number.parseInt(stdout.trim(), 16);
  if (!Number.isFinite(flags) || (flags & 0x40000000)) throw fail('unavailable');
}

async function sourceEntry(root, parts, directory = false) {
  if (knownOnDemand(root)) throw fail('unavailable');
  const base = await entry(root, [], true);
  await availability(base.location, base.info);
  for (let count = 1; count <= parts.length; count++) {
    const prefix = parts.slice(0, count);
    const isDirectory = directory || count < parts.length;
    try {
      const result = await entry(root, prefix, isDirectory);
      await availability(result.location, result.info);
      if (count === parts.length) return result;
    } catch (error) {
      if (error.code !== 'ENOENT' || isDirectory || process.platform !== 'darwin') throw error;
      const name = prefix.pop();
      const standIn = await lstat(path.join(root, ...prefix, '.' + name + '.icloud'))
        .catch(err => { if (err.code !== 'ENOENT') throw err; });
      throw standIn ? fail('unavailable') : error;
    }
  }
  return base;
}

async function bytes(root, parts, limit) {
  const { location, info } = await sourceEntry(root, parts);
  const file = await open(location, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW || 0));
  try {
    const before = await file.stat();
    if (!before.isFile() || before.ino !== info.ino || before.dev !== info.dev) throw fail('changed');
    if (before.size > limit) throw fail('unreadable');
    const data = Buffer.alloc(before.size + 1);
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await file.read(data, offset, data.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    const after = await file.stat();
    if (offset !== before.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs) {
      throw fail('changed');
    }
    return data.subarray(0, offset);
  } finally {
    await file.close();
  }
}

function decode(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw fail('malformed');
  }
}

async function json(root, parts) {
  const content = await bytes(root, parts, 4 * megabyte);
  try {
    const value = JSON.parse(decode(content));
    if (!value || Array.isArray(value) || typeof value !== 'object') throw fail('malformed');
    return value;
  } catch {
    throw fail('malformed');
  }
}

export function issue(error) {
  if (error.code === 'ENOENT') return 'missing';
  if (['unavailable', 'unsafe', 'malformed', 'changed', 'unsupported'].includes(error.code)) return error.code;
  return 'unreadable';
}

export function coverPlan(meta, folder) {
  const image = text(meta.coverImage);
  const seed = meta.coverSeed;
  const abstractSeed = (typeof seed === 'number' || typeof seed === 'string') && seed ? seed : folder;
  const abstract = { mode: 'abstract', seed: abstractSeed };
  const painting = meta.coverArt?.status === 'done' ? text(meta.coverArt.file) : '';
  if (meta.coverMode === 'abstract') return abstract;
  if (meta.coverMode === 'painted' && painting) return { mode: 'painted', file: painting, seed: abstractSeed };
  if (image) return { mode: 'image', file: image };
  if (painting) return { mode: 'painted', file: painting, seed: abstractSeed };
  return abstract;
}

function imageMime(data) {
  if (data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (data.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'image/jpeg';
  if (['GIF87a', 'GIF89a'].includes(data.toString('ascii', 0, 6))) return 'image/gif';
  if (data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return undefined;
}

async function metadata(root, id) {
  if (!bookFolder(id)) throw fail('unsafe');
  const meta = await json(root, [id, 'book.json']);
  if (meta.format === 'screenplay' || pageKinds.has(meta.kind)) throw fail('unsupported');
  if (!Array.isArray(meta.chapterOrder)) throw fail('malformed');
  return meta;
}

export async function scan(root) {
  const { location } = await sourceEntry(root, [], true);
  const names = (await readdir(location, { withFileTypes: true }))
    .filter(item => item.isDirectory() && bookFolder(item.name)).map(item => item.name).sort();
  const present = new Set(names);
  const warnings = [];
  let shelves = [];
  try {
    const library = await json(root, ['library.json']);
    if (!Array.isArray(library.shelves)) throw fail('malformed');
    shelves = library.shelves.filter(shelf => Array.isArray(shelf?.bookIds)).map(shelf => ({
      name: typeof shelf.name === 'string' ? shelf.name : '',
      bookIds: [...new Set(shelf.bookIds.filter(id => present.has(id)))]
    }));
  } catch (error) {
    warnings.push({ kind: issue(error) });
  }
  const books = [];
  const ids = [...new Set([...shelves.flatMap(shelf => shelf.bookIds), ...names])];
  for (let start = 0; start < ids.length; start += 8) {
    const results = await Promise.all(ids.slice(start, start + 8).map(async id => {
      try {
        const meta = await metadata(root, id);
        return { book: { id, title: text(meta.title), author: text(meta.author) } };
      } catch (error) {
        return error.code === 'unsupported' ? {} : { warning: { id, kind: issue(error) } };
      }
    }));
    for (const { book, warning } of results) {
      if (book) books.push(book);
      if (warning) warnings.push(warning);
    }
  }
  const readable = new Set(books.map(book => book.id));
  for (const shelf of shelves) shelf.bookIds = shelf.bookIds.filter(id => readable.has(id));
  return { books, shelves, warnings };
}

export async function readCover(root, id) {
  const cover = coverPlan(await metadata(root, id), id);
  if (!cover.file) return cover;
  try {
    const data = await bytes(root, [id, cover.file], 24 * megabyte);
    const mime = imageMime(data);
    if (!mime) throw fail('malformed');
    return { mode: cover.mode, seed: cover.seed, url: `data:${mime};base64,${data.toString('base64')}` };
  } catch (error) {
    return cover.mode === 'painted'
      ? { mode: 'abstract', seed: cover.seed, issue: issue(error) }
      : { mode: 'title', issue: issue(error) };
  }
}

export function chapters(meta) {
  const order = meta.chapterOrder;
  const seen = new Set();
  let chapter = 0;
  let part = 0;
  return order.map((id, index) => {
    if (!chapterId(id) || seen.has(id)) return { issue: 'malformed' };
    seen.add(id);
    let kind = own(meta.chapterKinds, id);
    if (!chapterKinds.has(kind) || kind === 'cover') {
      kind = 'chapter';
      if (order.length > 1 && index === 0 && meta.prologue === id) kind = 'prologue';
      if (order.length > 1 && index === order.length - 1 && meta.epilogue === id) kind = 'epilogue';
    }
    if (kind === 'part' && meta.restartNumbering) chapter = 0;
    const number = kind === 'part' ? ++part : kind === 'chapter' ? ++chapter : null;
    return { id, kind, number, title: text(own(meta.chapterTitles, id)), story: storyKinds.has(kind) };
  });
}

export async function readBook(root, id) {
  const meta = await metadata(root, id);
  return { id, title: text(meta.title), author: text(meta.author), chapters: chapters(meta) };
}

export async function readChapter(root, id, chapter) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const meta = await metadata(root, id);
      const item = chapters(meta).find(item => item.id === chapter && item.id);
      if (!item) throw fail('ENOENT');
      const html = decode(await bytes(root, [id, 'chapters', chapter + '.html'], 8 * megabyte));
      const current = await metadata(root, id);
      if (JSON.stringify(current) !== JSON.stringify(meta)) throw fail('changed');
      const sections = list(own(meta.sectionNotes, chapter)).map(note => note?.id)
        .filter(id => typeof id === 'string');
      return { html, sections, story: item.story };
    } catch (error) {
      if (error.code !== 'changed' || attempt === 1) throw error;
    }
  }
}
