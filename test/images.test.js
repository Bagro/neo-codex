import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { inspectImage, readImageSource, sourceLimit } from '../src/main/image-format.js';
import { codexBytes } from '../src/main/codices.js';
import { openStore } from '../src/main/store.js';
import { fixture, tree } from './fixture.js';

const webp = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');
const revision = bytes => createHash('sha256').update(bytes).digest('hex');
const fields = type => ({ type, name: 'Synthetic record', aliases: [], description: 'Original text', bookIds: [],
  ...(type === 'event' ? { manuscriptIds: [] } : {}) });
const failure = () => Object.assign(new Error('Injected I/O failure'), { code: 'EIO' });

async function setup(t, options) {
  const parent = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'neo-images-')));
  t.after(() => fs.rm(parent, { force: true, recursive: true }));
  const root = path.join(parent, 'Codex library');
  const source = path.join(parent, 'NEO Library');
  await fixture(source);
  const store = await openStore(root, () => [source], { ...options });
  const a = await store.changeCodex(null, 'Story A');
  const b = await store.changeCodex(null, 'Story B');
  const libraryId = (await store.loadMetadata()).data.id;
  const create = (type, codexId = a) => store.changeRecord(libraryId, 'entities', null, null, fields(type),
    { codexId, receipt: true });
  const images = () => fs.readdir(path.join(root, 'codices', a, 'images'));
  const get = async (id, codexId = a) => (await store.records(codexId)).entities.find(item => item.id === id);
  const image = (entity, codexId = a) =>
    store.managedImage(libraryId, codexId, entity.id, entity.imageId);
  const change = (entity, action = 'import', optimize = () => webp, codexId = a) =>
    store.changeImage(libraryId, codexId, entity.id, entity.revision, action, optimize);
  const cover = async (action = 'import', codexId = a) =>
    store.changeImage(libraryId, codexId, null, revision((await store.loadMetadata()).codexMetadata[codexId]), action, () => webp);
  return { root, source, create, images, get, image, change, cover, store, libraryId, a, b };
}

test('source preflight rejects oversized, corrupt, active and animated formats before decoding', async t => {
  const { root } = await setup(t);
  const location = path.join(root, 'synthetic.jpg');
  await fs.writeFile(location, webp);
  assert.deepEqual(inspectImage(await readImageSource(location)), { type: 'image/webp', width: 1, height: 1 });
  for (const data of [Buffer.from('<svg></svg>'), webp.subarray(0, -1), Buffer.from([255, 216, 255, 217])]) {
    assert.throws(() => inspectImage(data), { code: 'imageInvalid' });
  }
  assert.throws(() => inspectImage(Buffer.alloc(1_000_001), { managed: true }), { code: 'imageTooLarge' });
  await fs.truncate(location, sourceLimit + 1);
  await assert.rejects(readImageSource(location), { code: 'imageTooLarge' });
  const big = Buffer.from(webp);
  big.writeUInt16LE(6000, 26);
  big.writeUInt16LE(6000, 28);
  assert.throws(() => inspectImage(big), { code: 'imageTooLarge' });
  const animation = Buffer.from('524946461600000057454250565038580a00000002000000000000000000', 'hex');
  assert.throws(() => inspectImage(animation), { code: 'imageAnimated' });
});

test('each supported entity image uses private ownership, survives saves, and removes obsolete bytes', async t => {
  const { root, source, create, images, get, image, change, store, libraryId, a, b } = await setup(t);
  const before = await tree(source);
  await assert.rejects(images(), { code: 'ENOENT' });
  for (const type of ['character', 'location', 'object']) {
    const original = await create(type);
    const { record: first } = await change(original);
    const [old] = await images();
    assert.equal(old, `${a}.${first.id}.${first.imageId}.webp`);
    assert.deepEqual(await image(first), webp);
    const record = JSON.parse(await fs.readFile(path.join(root, 'codices', a, 'entities', first.id + '.json')));
    assert.deepEqual(record, { ...fields(type), id: first.id, version: 1, codexId: a, imageId: first.imageId });
    await assert.rejects(change(first, 'remove', undefined, b), { code: 'recordReference' });
    await assert.rejects(image(first, b), { code: 'recordReference' });
    await assert.rejects(image({ ...first, imageId: '../library.json' }), { code: 'recordReference' });
    await assert.rejects(store.changeRecord(libraryId, 'entities', first.id, first.revision,
      { ...fields(type), imageId: randomUUID() }, { codexId: a }), { code: 'recordReference' });
    const text = await store.changeRecord(libraryId, 'entities', first.id, first.revision,
      { ...fields(type), description: 'Edited text' }, { codexId: a, receipt: true });
    assert.equal(text.imageId, first.imageId);
    await assert.rejects(change(first), { code: 'conflict' });
    const { record: replacement } = await change(text);
    assert.notEqual(replacement.imageId, first.imageId);
    assert.deepEqual(await images(), [`${a}.${first.id}.${replacement.imageId}.webp`]);
    assert.deepEqual(await image(replacement), webp);
    await change(replacement, 'remove');
    assert.deepEqual(await images(), []);
    assert.equal((await get(first.id)).description, 'Edited text');
    assert.equal((await get(first.id)).imageId, undefined);
  }
  const event = await create('event');
  await assert.rejects(change(event), { code: 'recordReference' });
  const entity = (await change(await create('character'))).record;
  await store.changeRecord(libraryId, 'entities', entity.id, entity.revision, null, { codexId: a });
  assert.equal(await get(entity.id), undefined);
  assert.deepEqual(await images(), []);
  assert.deepEqual(await tree(source), before);
});

test('covers serialize visibility, preserve other Codices, and survive recoverable deletion', async t => {
  const { root, create, image, change, cover, images, store, libraryId, a, b } = await setup(t);
  const entity = (await change(await create('object'))).record;
  const coverInfo = async () => (await store.loadMetadata()).data.codices[a].cover;
  await cover();
  const original = await coverInfo();
  assert.deepEqual(original, { imageId: original.imageId, showName: true, showIcon: false });
  for (const [action, showName, showIcon] of [['icon', true, true], ['name', false, true], ['icon', false, false]]) {
    await cover(action);
    assert.deepEqual(await coverInfo(), { imageId: original.imageId, showName, showIcon });
  }
  await cover();
  const replacement = await coverInfo();
  assert.notEqual(replacement.imageId, original.imageId);
  assert.deepEqual(replacement, { imageId: replacement.imageId, showName: false, showIcon: false });
  await assert.rejects(store.managedImage(libraryId, b, null, replacement.imageId), { code: 'recordReference' });
  await store.changeCodex(a, 'Renamed');
  await store.changeCodex(a, null);
  const deleted = await store.loadMetadata();
  assert.deepEqual(deleted.data.codices[a].cover, replacement);
  assert.equal((await images()).length, 2);
  await assert.rejects(image(entity), { code: 'conflict' });
  // Recovery uses the existing tombstone or restores metadata from version control.
  delete deleted.data.codices[a].deleted;
  await fs.writeFile(path.join(root, 'codices', a, 'codex.json'), codexBytes(a, deleted.data.codices[a]));
  assert.deepEqual(await store.managedImage(libraryId, a, null, replacement.imageId), webp);
  assert.deepEqual(await image(entity), webp);
  await cover('remove');
  assert.equal(await coverInfo(), undefined);
  assert.deepEqual(await images(), [`${a}.${entity.id}.${entity.imageId}.webp`]);
});

test('publication and metadata failures preserve the previous image and clean only the new candidate', async t => {
  let failingLink = false;
  let failingRename = false;
  const { create, change, get, images, image, root } = await setup(t, {
    link: async (from, to) => { if (failingLink && to.endsWith('.webp')) throw failure(); await fs.link(from, to); },
    imageRename: async (from, to) => { if (failingRename) throw failure(); await fs.rename(from, to); }
  });
  const first = (await change(await create('character'))).record;
  const original = await tree(root);
  await assert.rejects(change(first, 'import', () => Buffer.from('invalid')), { code: 'imageInvalid' });
  failingLink = true;
  await assert.rejects(change(first), { code: 'EIO' });
  assert.deepEqual(await tree(root), original);
  failingLink = false;
  failingRename = true;
  await assert.rejects(change(first), { code: 'EIO' });
  assert.deepEqual(await tree(root), original);
  assert.deepEqual(await image(await get(first.id)), webp);
  assert.equal((await images()).length, 1);
});

test('cleanup failures identify the retained file and never delete unresolved or unrelated images', async t => {
  let denied = true;
  const { root, create, change, image, images, a } = await setup(t, {
    imageUnlink: async file => { if (denied) throw failure(); await fs.unlink(file); }
  });
  const first = (await change(await create('object'))).record;
  const old = `${a}.${first.id}.${first.imageId}.webp`;
  const replacement = await change(first);
  assert.equal(replacement.cleanup, `codices/${a}/images/` + old);
  assert.deepEqual(await image(replacement.record), webp);
  assert.equal((await images()).length, 2);
  denied = false;
  const unrelated = path.join(root, 'codices', a, 'images', `${a}.cover.${randomUUID()}.webp`);
  await fs.writeFile(unrelated, webp); // A file synced before its metadata or from a conflicting branch.
  const allowed = await change(replacement.record, 'remove');
  assert.equal(allowed.cleanup, undefined);
  assert.deepEqual((await images()).sort(), [old, path.basename(unrelated)].sort());
});

test('image paths reject links and missing managed data preserves editable metadata', async t => {
  const { root, source, create, get, image, change, images, a } = await setup(t);
  const before = await tree(source);
  const initial = await create('location');
  await fs.symlink(source, path.join(root, 'codices', a, 'images'), 'dir');
  await assert.rejects(change(initial), { code: 'unsafe' });
  await fs.unlink(path.join(root, 'codices', a, 'images'));
  const { record } = await change(initial);
  const [file] = await images();
  const stored = path.join(root, 'codices', a, 'images', file);
  await fs.unlink(stored);
  await assert.rejects(image(record), { code: 'missing' });
  assert.equal((await get(initial.id)).imageId, record.imageId);
  const external = path.join(source, 'library.json');
  await fs.symlink(external, stored);
  await assert.rejects(image(record), { code: 'unsafe' });
  const replaced = await change(record);
  assert.equal(replaced.cleanup, `codices/${a}/images/${a}.${record.id}.${record.imageId}.webp`);
  assert.ok((await fs.lstat(stored)).isSymbolicLink());
  assert.deepEqual(await image(replaced.record), webp);
  assert.deepEqual(await tree(source), before);
});

test('a concurrent record revision after publication preserves the referenced and unresolved files', async t => {
  let onPublication;
  const { root, create, get, image, change, images, a } = await setup(t, {
    link: async (from, to) => {
      await fs.link(from, to);
      if (to.endsWith('.webp')) await onPublication?.();
    }
  });
  const { record } = await change(await create('character'));
  const metadata = path.join(root, 'codices', a, 'entities', record.id + '.json');
  const original = await fs.readFile(metadata);
  onPublication = async () => {
    await fs.writeFile(metadata, JSON.stringify({ ...JSON.parse(original), description: 'Edited on another device' }));
  };
  await assert.rejects(change(record), { code: 'conflict' });
  const updated = await get(record.id);
  assert.equal(updated.description, 'Edited on another device');
  assert.deepEqual(await image(updated), webp);
  assert.equal((await images()).length, 1);

  onPublication = () => fs.writeFile(metadata, '<<<<<<< HEAD\n=======\n>>>>>>> other\n');
  await assert.rejects(change(updated), error => error.code === 'conflict' && error.details.cleanup.endsWith('.webp'));
  assert.equal((await images()).length, 2);
  await fs.writeFile(metadata, original);
  assert.deepEqual(await image(record), webp);
  assert.equal((await images()).length, 2); // A later open cannot sweep an ambiguous file.
});
