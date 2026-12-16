import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { codexBytes } from '../src/main/codices.js';
import { layoutJournal } from '../src/main/layout-migration.js';
import { collections } from '../src/main/records.js';
import { openStore } from '../src/main/store.js';
import { workspace } from '../src/main/workspace.js';
import { fixture, tree } from './fixture.js';

const webp = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const entity = (type, name, extra = {}) => ({ type, name, aliases: [], description: '', bookIds: [], ...extra });
const denied = () => Object.assign(new Error('Injected permission failure'), { code: 'layoutWrite' });

async function locations(t) {
  const parent = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'neo-layout-')));
  t.after(() => fs.rm(parent, { recursive: true, force: true }));
  const root = path.join(parent, 'Codex Library');
  const profile = path.join(parent, 'Profile');
  const source = path.join(parent, 'NEO Library');
  await fs.mkdir(profile);
  const open = options => openStore(root, () => [source, profile], { backupDirectory: profile, ...options });
  return { parent, root, profile, source, open };
}

async function flat(t, populated = false) {
  const env = await locations(t);
  const { root, open } = env;
  const legacy = await open({ legacy: true });
  const initial = await legacy.load();
  const libraryId = initial.data.id;
  const oldEntity = await legacy.changeRecord(libraryId, 'entities', null, null,
    entity('character', 'Åsa', { description: 'First line\nSecond line', aliases: ['Pilot'], birthDate: '1900-02-28' }));
  const plan = await legacy.migration();
  await legacy.migrate({ revision: plan.revision, names: ['Harbour'] });
  const a = Object.keys((await legacy.load()).data.codices)[0];
  const store = await open();
  if (!populated) return { ...env, legacy, store, libraryId, a, oldEntity };

  await fixture(env.source);
  const sourceId = await legacy.addSource(await legacy.load());
  const unavailableId = await legacy.addSource(await legacy.load());
  await legacy.syncBindings(await legacy.load(), sourceId, [
    { id: 'book-night', title: 'Identical title' }, { id: 'book-forest', title: 'Identical title' }
  ]);
  await legacy.syncBindings(await legacy.load(), unavailableId, [
    { id: 'book-absent', title: 'Unavailable' }, { id: 'book-unassigned', title: 'Unassigned' }
  ]);
  const bindings = new Map((await legacy.load()).bindings.map(({ binding }) => [binding.folderId, binding.id]));
  const first = bindings.get('book-night');
  const second = bindings.get('book-forest');
  const absent = bindings.get('book-absent');
  const b = await legacy.changeCodex(null, 'Harbour');
  const deleted = await legacy.changeCodex(null, 'Recovered later');
  await legacy.changeCodex(a, undefined, { language: 'sv' });
  await legacy.membership(a, first, true);
  await legacy.membership(a, second, true);
  await legacy.membership(deleted, absent, true);
  const create = (collection, fields, codexId = a) =>
    legacy.changeRecord(libraryId, collection, null, null, fields, { codexId, receipt: true });
  const category = await create('categories', { name: 'Letters' });
  const place = await create('entities', entity('location', 'Harbour', { bookIds: [first] }));
  const object = await create('entities', entity('object', 'Brass compass', { categoryId: category.id, bookIds: [second] }));
  const chapter = await create('manuscript', { target: { bookId: first, chapterId: 'ch-a' }, moment: { date: '1941-02-03' } });
  const scene = await create('manuscript', { target: { bookId: second, chapterId: 'ch-old', scene: { fingerprint: 'a'.repeat(64) } },
    sceneTime: '15:20' });
  const event = await create('entities', entity('event', 'Crossing', {
    bookIds: [first], manuscriptIds: [chapter.id, scene.id], moment: { date: '1941-02-04', time: '02:30' }
  }));
  const edge = await create('relationships', { entityIds: [oldEntity, place.id],
    descriptions: { [oldEntity]: 'Mapped', [place.id]: 'Welcomed' } });
  const olderEdge = randomUUID();
  await fs.writeFile(path.join(root, 'relationships', olderEdge + '.json'), JSON.stringify({
    version: 1, id: olderEdge, entityIds: [oldEntity, place.id], label: 'Supplied maps', codexId: a
  }, null, 2) + '\n');
  const manual = await create('timelines', { name: 'Voyage', mode: 'manual', entryIds: [event.id, scene.id], order: '2' });
  await create('timelines', { name: 'Pilot', mode: 'entity', entityId: oldEntity, entryIds: [event.id], order: '4' });
  const gone = await create('entities', entity('character', 'Retained reference'));
  await create('relationships', { entityIds: [oldEntity, gone.id], descriptions: {} });
  await legacy.changeRecord(libraryId, 'entities', gone.id, gone.revision, null, { codexId: a });
  await create('entities', entity('location', 'Empty of books'), b);
  const deletedEntity = await create('entities', entity('object', 'Keep after deletion', { bookIds: [absent] }), deleted);
  const missingImage = (await legacy.changeImage(libraryId, a, place.id, place.revision, 'import', () => webp)).record;
  await fs.unlink(path.join(root, 'images', `${a}.${place.id}.${missingImage.imageId}.webp`));
  const imported = (await legacy.changeImage(libraryId, a, object.id, object.revision, 'import', () => webp)).record;
  await legacy.changeImage(libraryId, deleted, deletedEntity.id, deletedEntity.revision, 'import', () => webp);
  const cover = async (codexId, action) => legacy.changeImage(libraryId, codexId, null,
    hash((await legacy.load()).metadata), action, () => webp);
  await cover(a, 'import');
  await cover(a, 'icon');
  await cover(deleted, 'import');
  await legacy.membership(a, second, false);
  await assert.rejects(legacy.membership(a, absent, false), { code: 'bookMembership' });
  await legacy.changeCodex(deleted, null);
  await legacy.membership(b, absent, true);
  // A managed but currently unreferenced image is also recoverable.
  const orphan = `${a}.cover.${randomUUID()}.webp`;
  await fs.writeFile(path.join(root, 'images', orphan), webp);
  await fs.writeFile(path.join(root, 'notes.txt'), 'Keep this file with the portable backup.\n');
  const supplemental = Buffer.concat([Buffer.alloc(5 * 1024 * 1024, 17), Buffer.from('Last block')]);
  await fs.writeFile(path.join(root, 'supplemental.bin'), supplemental);
  await fs.writeFile(path.join(root, '.gitignore'), 'user-local.txt\n');
  const oldEdge = path.join(root, 'relationships', edge.id + '.json');
  assert.equal(JSON.parse(await fs.readFile(oldEdge)).codexId, a);
  assert.equal(JSON.parse(await fs.readFile(path.join(root, 'entities', oldEntity + '.json'))).codexId, undefined);
  return { ...env, legacy, store, libraryId, a, b, deleted, oldEntity, first, second, absent, imported, missingImage, olderEdge, manual };
}

async function logical(store) {
  const { state, catalog } = await store.inspectLayout();
  assert.deepEqual([...state.problems, ...catalog.problems], []);
  return {
    id: state.data.id,
    sources: state.data.sources,
    codices: state.data.codices,
    books: state.data.books,
    bindings: state.bindings.map(({ binding }) => binding),
    records: Object.fromEntries(collections.map(collection => [collection, catalog[collection]
      .map(({ owner, record }) => ({ owner, record })).sort((a, b) => a.record.id.localeCompare(b.record.id))]))
  };
}

async function hashes(directory) {
  return Object.fromEntries(await Promise.all((await fs.readdir(directory)).map(async file =>
    [file, hash(await fs.readFile(path.join(directory, file)))])));
}

const confirm = preview => ({ revision: preview.revision, confirmed: true });

test('schema 3 creates only needed directories and isolates physical ownership and revisions', async t => {
  const { root, open } = await locations(t);
  const store = await open();
  const initial = await store.loadMetadata();
  assert.deepEqual(JSON.parse(initial.metadata), { version: 3, id: initial.data.id, sources: [], books: {} });
  assert.deepEqual((await fs.readdir(root)).sort(), ['.gitattributes', '.gitignore', 'library.json']);
  const a = await store.changeCodex(null, 'Shared name');
  const b = await store.changeCodex(null, 'Shared name');
  const home = path.join(root, 'codices', a);
  const other = path.join(root, 'codices', b);
  const raw = await fs.readFile(path.join(home, 'codex.json'));
  const directory = await fs.stat(home);
  assert.deepEqual(await fs.readdir(home), ['codex.json']);
  await store.changeCodex(b, 'Changed elsewhere');
  await store.changeCodex(a, 'Renamed / still safe', { expected: hash(raw) });
  assert.equal((await fs.stat(home)).ino, directory.ino);
  assert.deepEqual(await fs.readFile(path.join(root, 'library.json')), initial.metadata);
  await assert.rejects(store.changeCodex(a, 'Stale', { expected: hash(raw) }), { code: 'conflict' });
  const record = await store.changeRecord(initial.data.id, 'entities', null, null, entity('character', 'Åsa'), { codexId: a });
  const original = path.join(home, 'entities', record + '.json');
  const foreign = path.join(other, 'entities', record + '.json');
  await fs.mkdir(path.dirname(foreign));
  await fs.copyFile(original, foreign);
  assert.equal((await store.records(a)).entities.length, 0);
  assert.equal((await store.records(a)).problems[0].kind, 'recordDuplicate');
  await fs.unlink(original);
  assert.equal((await store.records(b)).entities.length, 0);
  assert.equal((await store.records(b)).problems[0].kind, 'recordReference');
  await fs.rename(foreign, original);
  await fs.rmdir(path.dirname(foreign));
  await fs.symlink(path.join(home, 'entities'), path.dirname(foreign), 'dir');
  assert.equal((await (await open({ create: false })).records(a)).entities[0].id, record);
  const isolated = await store.records(b);
  assert.equal(isolated.entities.length, 0);
  assert.deepEqual(isolated.problems, [{ file: `codices/${b}/entities`, kind: 'unsafe' }]);
  await fs.mkdir(path.join(root, 'entities'));
  await fs.copyFile(original, path.join(root, 'entities', record + '.json'));
  assert.ok((await store.records(a)).problems.some(problem => problem.kind === 'recordLayout'));
  await assert.rejects(store.changeCodex(a, 'Blocked during partial sync'), { code: 'migrationRequired' });
});

test('confirmed offline migration preserves the complete logical graph and binary hashes', async t => {
  const { root, profile, source, open, store, legacy, libraryId, a, b, deleted, oldEntity,
    first, second, absent, imported, missingImage, olderEdge } = await flat(t, true);
  const sourceBefore = await tree(source);
  const before = await tree(root);
  const oldGraph = await logical(legacy);
  const images = await hashes(path.join(root, 'images'));
  const run = await workspace(profile, path.dirname(root), { standalone: true });
  const selected = await run('chooseCodex', root);
  assert.equal(selected.needsMigration, 'layout');
  assert.equal(selected.active, undefined);
  const preview = await run('layoutPreview');
  assert.deepEqual(preview.problems, []);
  assert.equal(preview.codices, 3);
  assert.equal(preview.deleted, 1);
  assert.deepEqual([preview.bindings, preview.active, preview.inactive], [4, 2, 1]);
  assert.equal(preview.images, Object.keys(images).length);
  assert.equal(preview.unresolved, 2);
  await assert.rejects(run('migrateLayout', { revision: preview.revision }), { code: 'malformed' });
  await assert.rejects(store.changeCodex(null, 'Should require approval'), { code: 'migrationRequired' });
  assert.deepEqual(await tree(root), before);
  const upgraded = await run('migrateLayout', confirm(preview));
  assert.equal(upgraded.needsMigration, undefined);
  assert.equal(path.dirname(upgraded.layoutBackup), profile);
  assert.deepEqual(await tree(upgraded.layoutBackup), before);
  assert.deepEqual(await tree(source), sourceBefore);
  assert.deepEqual((await fs.readdir(root)).sort(),
    ['.gitattributes', '.gitignore', 'books', 'codices', 'library.before-codices.json', 'library.json', 'notes.txt', 'supplemental.bin']);
  await run('openStory', b);
  assert.deepEqual((await run('storyBooks')).books.map(({ bindingId, online }) => [bindingId, online]), [[absent, false]]);
  const reopened = await open({ create: false });
  assert.deepEqual(await logical(reopened), oldGraph);
  assert.equal((await reopened.load()).data.version, 3);
  for (const [file, digest] of Object.entries(images)) {
    assert.equal(hash(await fs.readFile(path.join(root, 'codices', file.split('.')[0], 'images', file))), digest);
  }
  assert.equal(hash(await reopened.managedImage(libraryId, a, imported.id, imported.imageId)), hash(webp));
  await assert.rejects(reopened.managedImage(libraryId, a, missingImage.id, missingImage.imageId), { code: 'missing' });
  assert.equal(JSON.parse(await fs.readFile(path.join(root, 'codices', a, 'relationships', olderEdge + '.json'))).version, 1);
  assert.equal(JSON.parse(await fs.readFile(path.join(root, 'codices', a, 'entities', oldEntity + '.json'))).codexId, a);
  assert.deepEqual((await reopened.records(a)).books.map(item => item.id), [first]);
  assert.deepEqual((await reopened.records(b)).books.map(item => item.id), [absent]);

  await reopened.membership(a, first, false);
  await reopened.membership(b, first, true);
  assert.deepEqual((await reopened.records(a)).books, []);
  assert.ok((await reopened.records(a)).manuscript.some(item => item.target.bookId === first));
  assert.ok((await reopened.records(b)).books.some(item => item.id === first));
  await reopened.membership(b, first, false);
  await reopened.membership(a, first, true);
  await reopened.membership(a, second, true);
  assert.equal((await reopened.boundSource(libraryId, first, a)).folderId, 'book-night');
  assert.equal((await reopened.boundSource(libraryId, second, a)).folderId, 'book-forest');
  const tombstone = path.join(root, 'codices', deleted, 'codex.json');
  const { deleted: deletedMarker, ...restored } = (await reopened.load()).data.codices[deleted];
  assert.equal(deletedMarker, true);
  await fs.writeFile(tombstone, codexBytes(deleted, restored));
  const recovered = await reopened.records(deleted);
  assert.deepEqual(recovered.books, []);
  assert.equal(recovered.entities[0].name, 'Keep after deletion');
  assert.deepEqual(recovered.entities[0].bookIds, [absent]);
  assert.equal(hash(await reopened.managedImage(libraryId, deleted, null, restored.cover.imageId)), hash(webp));
  assert.deepEqual(await tree(source), sourceBefore);
});

test('preflight blocks malformed records, ambiguous owners, bad images and occupied destinations', async t => {
  const { root, profile, store, a, oldEntity } = await flat(t);
  const record = path.join('entities', oldEntity + '.json');
  const authored = await fs.readFile(path.join(root, record));
  await fs.writeFile(path.join(root, record), '{');
  let preview = await store.layoutPreview();
  assert.deepEqual(preview.problems, [{ file: record.split(path.sep).join('/'), kind: 'malformed' }]);
  await assert.rejects(store.migrateLayout(confirm(preview)), { code: 'migrationBlocked' });
  await fs.writeFile(path.join(root, record), JSON.stringify({ ...JSON.parse(authored), codexId: randomUUID() }));
  preview = await store.layoutPreview();
  assert.equal(preview.problems[0].kind, 'recordReference');
  await fs.writeFile(path.join(root, record), authored);
  await fs.mkdir(path.join(root, 'images'));
  const image = `images/${a}.cover.${randomUUID()}.webp`;
  await fs.writeFile(path.join(root, image), 'invalid bytes');
  assert.deepEqual((await store.layoutPreview()).problems, [{ file: image, kind: 'malformed' }]);
  await fs.unlink(path.join(root, image));

  const reviewed = await store.layoutPreview();
  const occupied = path.join(root, 'codices');
  await fs.mkdir(occupied);
  await fs.writeFile(path.join(occupied, 'keep.txt'), 'external file');
  const before = await tree(root);
  assert.deepEqual((await store.layoutPreview()).problems, [{ file: 'codices', kind: 'duplicate' }]);
  await assert.rejects(store.migrateLayout(confirm(reviewed)), { code: 'layoutConflict' });
  assert.deepEqual(await tree(root), before);
  assert.deepEqual(await fs.readdir(profile), []);
});

test('an interrupted publication before the schema switch resumes against the same backup', async t => {
  const { root, profile, open, store, legacy, a, oldEntity } = await flat(t);
  const before = await tree(root);
  const oldGraph = await logical(legacy);
  const paused = await open({
    link: async (from, to) => {
      await fs.link(from, to);
      if (to === path.join(root, 'codices', a, 'entities', oldEntity + '.json')) throw denied();
    }
  });
  const reviewed = await store.layoutPreview();
  await assert.rejects(paused.migrateLayout(confirm(reviewed)), { code: 'layoutWrite' });
  assert.equal((await store.load()).data.version, 2);
  assert.equal((await store.load()).migrationPending, true);
  await assert.rejects(legacy.changeCodex(a, 'Writes blocked'), { code: 'migrationRequired' });
  await assert.rejects(store.records(a), { code: 'migrationRequired' });
  const resumed = await open({ create: false });
  const preview = await resumed.layoutPreview();
  assert.equal(preview.resuming, true);
  assert.equal(preview.committed, false);
  assert.deepEqual(preview.problems, []);
  assert.equal(await resumed.migrateLayout(confirm(preview)), preview.backup);
  assert.deepEqual(await fs.readdir(profile), [path.basename(preview.backup)]);
  assert.deepEqual(await tree(preview.backup), before);
  assert.deepEqual(await logical(resumed), oldGraph);
});

test('post-commit cleanup resumes, preserving external changes and blocking writes until verified', async t => {
  const { root, open, store, legacy, a, oldEntity } = await flat(t);
  const oldGraph = await logical(legacy);
  const flatFile = path.join(root, 'entities', oldEntity + '.json');
  const original = await fs.readFile(flatFile);
  const paused = await open({
    layoutUnlink: async file => {
      if (file === flatFile) throw denied();
      return fs.unlink(file);
    }
  });
  await assert.rejects(paused.migrateLayout(confirm(await store.layoutPreview())), { code: 'layoutWrite' });
  assert.equal((await store.load()).data.version, 3);
  assert.equal((await store.load()).migrationPending, true);
  const recovered = await open({ create: false });
  let preview = await recovered.layoutPreview();
  assert.equal(preview.committed, true);
  assert.deepEqual(preview.problems, []);
  await assert.rejects(recovered.changeCodex(a, 'Write while cleaning'), { code: 'migrationRequired' });
  await fs.writeFile(flatFile, 'external edit');
  await assert.rejects(recovered.migrateLayout(confirm(preview)), { code: 'layoutConflict' });
  assert.equal(await fs.readFile(flatFile, 'utf8'), 'external edit');
  await fs.writeFile(flatFile, original);
  const backupRecord = path.join(preview.backup, 'entities', oldEntity + '.json');
  await fs.writeFile(backupRecord, 'changed backup');
  assert.ok((await recovered.layoutPreview()).problems.length);
  assert.deepEqual(await fs.readFile(flatFile), original);
  await fs.writeFile(backupRecord, original);
  preview = await recovered.layoutPreview();
  await recovered.migrateLayout(confirm(preview));
  await assert.rejects(fs.readFile(path.join(root, layoutJournal)), { code: 'ENOENT' });
  assert.deepEqual(await logical(recovered), oldGraph);
});

test('an altered source or stale recovery journal never authorizes switching formats', async t => {
  const { root, profile, open, store, a, oldEntity } = await flat(t);
  const originalFile = path.join(root, 'entities', oldEntity + '.json');
  const raw = await fs.readFile(originalFile);
  const preview = await store.layoutPreview();
  await fs.writeFile(originalFile, Buffer.concat([raw, Buffer.from('\n')]));
  await assert.rejects(store.migrateLayout(confirm(preview)), { code: 'layoutChanged' });
  assert.deepEqual(await fs.readdir(profile), []);
  await fs.writeFile(originalFile, raw);

  const changed = await open({ link: async (from, to) => {
    await fs.link(from, to);
    if (to === path.join(root, 'codices', a, 'codex.json')) {
      await fs.writeFile(originalFile, Buffer.concat([raw, Buffer.from('\n')]));
    }
  } });
  await assert.rejects(changed.migrateLayout(confirm(preview)), { code: 'layoutChanged' });
  await assert.rejects(store.layoutPreview(), { code: 'layoutChanged' });
  assert.equal((await store.load()).data.version, 2);
  assert.equal((await fs.readdir(profile)).length, 1);
  await fs.writeFile(originalFile, raw);

  const staged = path.join(root, 'codices', a, 'codex.json');
  const authoredMetadata = await fs.readFile(staged);
  await fs.writeFile(staged, 'conflicting destination');
  assert.deepEqual((await store.layoutPreview()).problems, [{ file: `codices/${a}/codex.json`, kind: 'duplicate' }]);
  await assert.rejects(store.migrateLayout(confirm(preview)), { code: 'layoutConflict' });
  assert.equal(await fs.readFile(staged, 'utf8'), 'conflicting destination');
  await fs.writeFile(staged, authoredMetadata);
  await store.migrateLayout(confirm(await store.layoutPreview()));
  assert.equal((await store.load()).data.version, 3);
});

test('unsafe source and destination links are preserved and never traversed for migration', async t => {
  const { parent, root, profile, store, oldEntity } = await flat(t);
  const file = path.join(root, 'entities', oldEntity + '.json');
  const outside = path.join(parent, 'untouched.json');
  const original = await fs.readFile(file);
  await fs.writeFile(outside, original);
  await fs.unlink(file);
  await fs.link(outside, file);
  assert.equal((await store.layoutPreview()).problems[0].kind, 'unsafe');
  assert.equal((await fs.stat(outside)).nlink, 2);
  await fs.unlink(file);
  await fs.symlink(outside, file);
  assert.equal((await store.layoutPreview()).problems[0].kind, 'unsafe');
  assert.deepEqual(await fs.readFile(outside), original);
  await fs.unlink(file);
  await fs.writeFile(file, original);
  const preview = await store.layoutPreview();
  await fs.symlink(profile, path.join(root, 'codices'), 'dir');
  await assert.rejects(store.migrateLayout(confirm(preview)), { code: 'layoutConflict' });
  assert.deepEqual(await fs.readdir(profile), []);
});

test('Git clones synchronize the new layout and older checkouts still require confirmation', async t => {
  const { parent, root, open, store, legacy, a } = await flat(t, true);
  const git = (directory, ...args) => execFileSync('git', ['-C', directory, '-c', 'user.name=Codex test',
    '-c', 'user.email=codex@example.invalid', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' }).trim();
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'Synthetic flat library');
  const old = git(root, 'rev-parse', 'HEAD');
  const clone = path.join(parent, 'Second checkout');
  git(root, 'clone', '-q', root, clone);
  const oldGraph = await logical(legacy);
  await store.migrateLayout(confirm(await store.layoutPreview()));
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'Move portable Codex records');
  assert.ok(git(root, 'ls-files').includes(`codices/${a}/codex.json`));
  const pending = '.codex-publish-' + 'a'.repeat(64) + '-' + randomUUID() + '.tmp';
  const ignored = [`codices/${a}/${pending}`, `codices/${a}/entities/${pending}`, layoutJournal];
  assert.deepEqual(git(root, 'check-ignore', '--', ...ignored).split(/\r?\n/u), ignored);
  assert.doesNotMatch(git(root, 'ls-files'), /neo-codex-layout-backup|codex-layout-migration/);
  const second = await openStore(clone, () => [], { create: false });
  assert.equal((await second.load()).data.version, 2);
  await assert.rejects(second.changeCodex(a, 'Needs confirmation'), { code: 'migrationRequired' });
  git(clone, 'pull', '-q', '--ff-only');
  assert.deepEqual(await logical(second), oldGraph);
  git(root, 'switch', '-q', '--detach', old);
  assert.equal((await (await open({ create: false })).load()).data.version, 2);
  assert.equal((await fs.readdir(root)).includes(layoutJournal), false);
  const future = Buffer.from(JSON.stringify({ version: 4, id: oldGraph.id }) + '\n');
  await fs.writeFile(path.join(clone, 'library.json'), future);
  await assert.rejects(openStore(clone, () => [], { create: false }), { code: 'newer' });
  assert.deepEqual(await fs.readFile(path.join(clone, 'library.json')), future);
});
