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

test('schema 3 record publication recovers its own hard link and isolates malformed records and stale edits', async t => {
  const { root, open } = await locations(t);
  const store = await open();
  const libraryId = (await store.load()).data.id;
  const a = await store.changeCodex(null, 'First');
  const b = await store.changeCodex(null, 'Second');
  const options = { codexId: a, receipt: true };
  const field = name => entity('character', name);
  let published;
  const interrupted = await open({
    link: async (from, to) => {
      await fs.link(from, to);
      published = to;
      throw denied();
    }
  });
  await assert.rejects(interrupted.changeRecord(libraryId, 'entities', null, null, field('Published'), options),
    { code: 'layoutWrite' });
  assert.equal((await fs.stat(published)).nlink, 2);
  const raw = await fs.readFile(published);
  assert.equal(JSON.parse(raw).codexId, a);
  const reopened = await open({ create: false });
  const [record] = (await reopened.records(a)).entities;
  assert.equal(record.revision, hash(raw));
  assert.equal((await fs.stat(published)).nlink, 1);
  assert.deepEqual(await fs.readdir(path.dirname(published)), [path.basename(published)]);
  assert.deepEqual((await reopened.records(b)).entities, []);
  const malformed = path.join(path.dirname(published), randomUUID() + '.json');
  await fs.writeFile(malformed, '{hand edit');
  const catalog = await reopened.records(a);
  assert.deepEqual(catalog.entities, [record]);
  assert.deepEqual(catalog.problems, [{ file: path.relative(root, malformed).split(path.sep).join('/'), kind: 'malformed' }]);
  assert.deepEqual((await reopened.records(b)).problems, []);
  const [updated, second] = await Promise.all([
    store.changeRecord(libraryId, 'entities', record.id, record.revision, field('New revision'), options),
    reopened.changeRecord(libraryId, 'entities', null, null, field('Independent edit'), { ...options, codexId: b })
  ]);
  await assert.rejects(reopened.changeRecord(libraryId, 'entities', record.id, record.revision, field('Stale edit'), options),
    { code: 'conflict' });
  assert.deepEqual((await store.records(a)).entities, [updated]);
  assert.deepEqual((await store.records(b)).entities, [second]);
  assert.equal(await fs.readFile(malformed, 'utf8'), '{hand edit');
});

test('confirmed offline migration preserves the complete logical graph and binary hashes', async t => {
  const { root, profile, source, open, store, legacy, libraryId, a, b, deleted, oldEntity,
    first, second, absent, imported, missingImage, olderEdge } = await flat(t, true);
  const entityFile = `entities/${oldEntity}.json`;
  const relationshipFile = `relationships/${olderEdge}.json`;
  const unresolvedBook = randomUUID();
  const handEditedEntity = { ...JSON.parse(await fs.readFile(path.join(root, entityFile))),
    name: ' Åsa ', aliases: ['Zulu ', 'Alpha', 'Zulu '], description: 'First line\r\nSecond line',
    bookIds: [first, unresolvedBook, first, unresolvedBook].sort().reverse() };
  const handEditedRelationship = JSON.parse(await fs.readFile(path.join(root, relationshipFile)));
  handEditedRelationship.entityIds.sort().reverse();
  handEditedRelationship.label = ' Supplied maps ';
  const editedEntityBytes = Buffer.from('\uFEFF' + JSON.stringify(handEditedEntity, null, '\t').replaceAll('\n', '\r\n') + '\r\n');
  const editedRelationshipBytes = Buffer.from(JSON.stringify(handEditedRelationship) + '\n');
  await fs.writeFile(path.join(root, entityFile), editedEntityBytes);
  await fs.writeFile(path.join(root, relationshipFile), editedRelationshipBytes);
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
  assert.equal(preview.unresolved, 3);
  assert.equal(preview.normalizedRecords, 0);
  await assert.rejects(run('migrateLayout', { revision: preview.revision }), { code: 'malformed' });
  await assert.rejects(store.changeCodex(null, 'Should require approval'), { code: 'migrationRequired' });
  assert.deepEqual(await tree(root), before);
  const upgraded = await run('migrateLayout', confirm(preview));
  assert.equal(upgraded.needsMigration, undefined);
  assert.equal(path.dirname(upgraded.layoutBackup), profile);
  const reopenedProfile = await workspace(profile, path.dirname(root), { standalone: true });
  assert.equal((await reopenedProfile('shelf')).layoutBackupFolder, profile);
  const verified = JSON.parse(await fs.readFile(upgraded.layoutBackup + '.verified.json'));
  assert.equal(verified.revision, preview.revision);
  assert.equal(verified.libraryId, libraryId);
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
  const entityBytes = await fs.readFile(path.join(root, 'codices', a, entityFile));
  assert.equal(JSON.parse(new TextDecoder().decode(entityBytes)).codexId, a);
  assert.deepEqual(entityBytes, Buffer.concat([
    editedEntityBytes.subarray(0, 4), Buffer.from('"codexId":"' + a + '",'), editedEntityBytes.subarray(4)
  ]));
  assert.deepEqual(await fs.readFile(path.join(root, 'codices', a, relationshipFile)), editedRelationshipBytes);
  assert.deepEqual(await fs.readFile(path.join(upgraded.layoutBackup, entityFile)), editedEntityBytes);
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

test('an original journal previews the hand-edited fields its older layout conversion normalizes', async t => {
  const { root, store, legacy, libraryId, a, oldEntity } = await flat(t);
  const entityFile = path.join('entities', oldEntity + '.json');
  const raw = JSON.parse(await fs.readFile(path.join(root, entityFile)));
  raw.name = ' Åsa ';
  raw.aliases = ['Zulu', 'Alpha', 'Zulu'];
  const unresolvedBook = randomUUID();
  raw.bookIds = [unresolvedBook, unresolvedBook];
  const originalEntity = Buffer.from(JSON.stringify(raw));
  await fs.writeFile(path.join(root, entityFile), originalEntity);
  const edgeId = randomUUID();
  const edgeFile = path.join('relationships', edgeId + '.json');
  await fs.mkdir(path.join(root, 'relationships'));
  const originalEdge = Buffer.from(JSON.stringify({
    version: 1, id: edgeId, entityIds: [oldEntity, randomUUID()].sort().reverse(), label: ' Supplied maps ', codexId: a
  }));
  await fs.writeFile(path.join(root, edgeFile), originalEdge);
  const graph = await logical(legacy);
  const fresh = await store.layoutPreview();
  await fs.writeFile(path.join(root, layoutJournal), JSON.stringify({
    version: 1, libraryId, revision: fresh.revision, backupId: randomUUID()
  }));
  const preview = await store.layoutPreview();
  assert.equal(preview.normalizedRecords, 2);
  assert.deepEqual(preview.normalizedFields, { name: 1, aliases: 1, bookIds: 1, entityIds: 1 });
  assert.equal(preview.unresolved, 2);
  const backup = await store.migrateLayout(confirm(preview));
  assert.deepEqual(await fs.readFile(path.join(backup, entityFile)), originalEntity);
  assert.deepEqual(await fs.readFile(path.join(backup, edgeFile)), originalEdge);
  assert.deepEqual(await logical(store), graph);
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
  const finder = path.join(root, '.DS_Store');
  await fs.writeFile(finder, 'initial Finder bytes');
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
  await fs.writeFile(finder, 'Finder changed after interruption');
  await fs.writeFile(path.join(root, 'codices', 'Desktop.ini'), 'created after interruption');
  const resumed = await open({ create: false });
  const preview = await resumed.layoutPreview();
  assert.equal(preview.resuming, true);
  assert.equal(preview.committed, false);
  assert.deepEqual(preview.problems, []);
  assert.equal(await resumed.migrateLayout(confirm(preview)), preview.backup);
  assert.deepEqual((await fs.readdir(profile)).sort(),
    [path.basename(preview.backup), path.basename(preview.backup) + '.verified.json']);
  assert.deepEqual(await tree(preview.backup), before);
  assert.deepEqual(await logical(resumed), oldGraph);
});

test('a disk-full backup resumes from schema 2 and is marked only after verification', async t => {
  const { root, profile, open, store, legacy } = await flat(t);
  const before = await tree(root);
  const graph = await logical(legacy);
  const paused = await open({
    link: async (from, to) => {
      if (to.startsWith(profile + path.sep) && to.endsWith('library.json')) {
        throw Object.assign(new Error('disk full'), { code: 'ENOSPC', path: to });
      }
      await fs.link(from, to);
    }
  });
  await assert.rejects(paused.migrateLayout(confirm(await store.layoutPreview())), { code: 'layoutWrite' });
  assert.equal((await store.load()).data.version, 2);
  const preview = await store.layoutPreview();
  assert.equal(preview.resuming, true);
  assert.equal(preview.verified, false);
  await assert.rejects(fs.stat(preview.backup + '.verified.json'), { code: 'ENOENT' });
  assert.equal(await store.migrateLayout(confirm(preview)), preview.backup);
  assert.deepEqual(await tree(preview.backup), before);
  assert.equal((await fs.stat(preview.backup + '.verified.json')).isFile(), true);
  assert.deepEqual(await logical(store), graph);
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

test('OS metadata can change across publication and a missing journal can be recreated from verified evidence', async t => {
  const { root, profile, open, store, legacy, a, oldEntity } = await flat(t);
  const before = await logical(legacy);
  const file = path.join(root, 'entities', oldEntity + '.json');
  const original = await fs.readFile(file);
  const finder = path.join(root, '.DS_Store');
  const codices = path.join(root, 'codices');
  const copied = path.join(codices, a, 'entities', oldEntity + '.json');
  await fs.writeFile(finder, 'first observation');
  let busy = 0;
  const paused = await open({
    link: async (from, to) => {
      await fs.link(from, to);
      if (to === copied) {
        await fs.writeFile(path.join(codices, '.DS_Store'), 'Finder opened the destination');
        await fs.writeFile(path.join(root, 'entities', 'Thumbs.db'), 'thumbnail cache');
        await fs.writeFile(finder, 'modified during staging');
      }
    },
    layoutUnlink: async name => {
      if (name !== file) return fs.unlink(name);
      busy++;
      await fs.writeFile(path.join(root, 'entities', 'Desktop.ini'), 'changed during cleanup ' + busy);
      throw Object.assign(new Error('sharing violation'), { code: 'EBUSY' });
    }
  });
  const reviewed = await store.layoutPreview();
  await fs.writeFile(path.join(root, 'desktop.ini'), 'created after preview');
  await assert.rejects(paused.migrateLayout(confirm(reviewed)),
    { code: 'layoutWrite', details: { file: `entities/${oldEntity}.json` } });
  assert.equal(busy, 4);
  assert.equal((await store.load()).data.version, 3);
  const journal = path.join(root, layoutJournal);
  const journalBytes = await fs.readFile(journal);
  const { backup } = await store.layoutPreview();
  assert.equal(await fs.readFile(path.join(backup, '.DS_Store'), 'utf8'), 'first observation');
  assert.equal(await fs.readFile(path.join(backup, 'desktop.ini'), 'utf8'), 'created after preview');
  assert.equal(await fs.readFile(path.join(backup, 'entities', 'Thumbs.db'), 'utf8'), 'thumbnail cache');
  await fs.writeFile(path.join(backup, '.DS_Store'), 'Finder opened the backup');
  await fs.writeFile(journal, 'damaged');
  assert.deepEqual((await store.layoutPreview()).problems, [{ file: layoutJournal, kind: 'unreadable' }]);
  assert.deepEqual(await fs.readFile(file), original);
  await fs.rename(journal, path.join(profile, 'preserved-damaged-journal.json'));
  const run = await workspace(profile, path.dirname(root), { standalone: true });
  assert.equal((await run('chooseCodex', root)).needsMigration, 'layout');
  await assert.rejects(run('openStory', a), { code: 'migrationRequired' });
  const receipt = backup + '.verified.json';
  await fs.unlink(receipt);
  assert.ok((await store.layoutPreview()).problems.length);
  await fs.writeFile(receipt, journalBytes);
  const saved = path.join(backup, 'entities', oldEntity + '.json');
  await fs.unlink(saved);
  assert.ok((await store.layoutPreview()).problems.length);
  await fs.writeFile(saved, original);
  const secondId = randomUUID();
  const secondBackup = path.join(profile, 'neo-codex-layout-backup-' + secondId);
  await fs.cp(backup, secondBackup, { recursive: true });
  await fs.writeFile(secondBackup + '.verified.json', JSON.stringify({ ...JSON.parse(journalBytes), backupId: secondId }));
  assert.ok((await store.layoutPreview()).problems.length);
  await fs.unlink(secondBackup + '.verified.json');
  const unexpected = path.join(codices, a, 'draft.txt');
  await fs.writeFile(unexpected, 'separate authored material');
  assert.ok((await store.layoutPreview()).problems.length);
  assert.equal(await fs.readFile(unexpected, 'utf8'), 'separate authored material');
  await fs.unlink(unexpected);
  assert.deepEqual(await fs.readFile(file), original);
  const destinationBytes = await fs.readFile(copied);
  await fs.appendFile(copied, '\n');
  assert.ok((await store.layoutPreview()).problems.length);
  await fs.writeFile(copied, destinationBytes);
  await fs.writeFile(path.join(codices, '.DS_Store'), 'modified after schema publication');
  const preview = await store.layoutPreview();
  assert.deepEqual(preview.problems, []);
  assert.equal(preview.verified, true);
  const resumed = await open({
    layoutUnlink: async name => {
      if (name === file && ++busy < 7) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
      await fs.unlink(name);
    }
  });
  assert.equal(await resumed.migrateLayout(confirm(preview)), backup);
  assert.equal(busy, 7);
  await assert.rejects(fs.stat(file), { code: 'ENOENT' });
  await assert.rejects(fs.stat(journal), { code: 'ENOENT' });
  assert.equal(await fs.readFile(path.join(root, 'entities', 'Desktop.ini'), 'utf8'), 'changed during cleanup 4');
  assert.deepEqual(await logical(store), before);
  assert.equal((await run('shelf')).needsMigration, undefined);
});

test('schema 2 abandonment preserves the interrupted tree and can start over without an incomplete backup', async t => {
  const { root, parent, profile, open, store, legacy, a } = await flat(t);
  const before = await logical(legacy);
  const paused = await open({
    link: async (from, to) => {
      if (to.startsWith(profile + path.sep) && to.endsWith('library.json')) throw denied();
      await fs.link(from, to);
    }
  });
  await assert.rejects(paused.migrateLayout(confirm(await store.layoutPreview())), { code: 'layoutWrite' });
  const preview = await store.layoutPreview();
  assert.equal(preview.committed, false);
  assert.equal(preview.verified, false);
  assert.equal((await fs.readdir(profile)).some(name => name.endsWith('.verified.json')), false);
  // Simulate an interrupted tree whose staging area also contains an independent edit.
  await fs.mkdir(path.join(root, 'codices', a), { recursive: true });
  await fs.writeFile(path.join(root, 'codices', a, 'authored.txt'), 'Keep me');
  await fs.unlink(path.join(root, layoutJournal));
  assert.ok((await store.layoutPreview()).problems.length);
  const interrupted = await tree(root);
  const working = path.join(parent, 'Separate working copy');
  await fs.cp(root, working, { recursive: true, filter: source => source !== path.join(root, 'codices') });
  const fresh = await openStore(working, () => [profile], { create: false, backupDirectory: profile });
  assert.equal((await fresh.load()).data.version, 2);
  assert.deepEqual(await logical(fresh), before);
  await fresh.migrateLayout(confirm(await fresh.layoutPreview()));
  assert.deepEqual(await logical(fresh), before);
  assert.deepEqual(await tree(root), interrupted);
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
  assert.equal((await fs.readdir(profile)).length, 2);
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
  const metadata = path.join(root, 'entities', 'Thumbs.db');
  await fs.link(outside, metadata);
  assert.deepEqual((await store.layoutPreview()).problems, [{ file: 'entities/Thumbs.db', kind: 'unsafe' }]);
  await fs.unlink(metadata);
  await fs.symlink(outside, metadata);
  assert.deepEqual((await store.layoutPreview()).problems, [{ file: 'entities/Thumbs.db', kind: 'unsafe' }]);
  await fs.unlink(metadata);
  const unknown = path.join(root, 'entities', 'Thumbs.db.backup');
  await fs.writeFile(unknown, 'Unexpected authored file');
  assert.deepEqual((await store.layoutPreview()).problems, [{ file: 'entities/Thumbs.db.backup', kind: 'recordReference' }]);
  await fs.unlink(unknown);
  const preview = await store.layoutPreview();
  await fs.symlink(profile, path.join(root, 'codices'), 'dir');
  await assert.rejects(store.migrateLayout(confirm(preview)), { code: 'layoutConflict' });
  assert.deepEqual(await fs.readdir(profile), []);
});

test('Git clones synchronize the new layout and older checkouts still require confirmation', async t => {
  const { parent, root, open, store, legacy, a, b, libraryId } = await flat(t, true);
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
  const firstEdit = await store.changeRecord(libraryId, 'entities', null, null, entity('character', 'First branch'), { codexId: a });
  const secondEdit = await second.changeRecord(libraryId, 'entities', null, null, entity('character', 'Second branch'), { codexId: b });
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'First Codex edit');
  git(clone, 'add', '-A');
  git(clone, 'commit', '-qm', 'Second Codex edit');
  git(clone, 'fetch', '-q', 'origin');
  git(clone, 'merge', '--no-edit', 'origin/main');
  const merged = await logical(second);
  assert.deepEqual(merged.records.entities.filter(({ record }) => [firstEdit, secondEdit].includes(record.id))
    .map(({ owner, record }) => [owner, record.id]).sort(), [[a, firstEdit], [b, secondEdit]].sort());
  assert.equal(git(clone, 'status', '--porcelain'), '');
  git(root, 'switch', '-q', '--detach', old);
  assert.equal((await (await open({ create: false })).load()).data.version, 2);
  assert.equal((await fs.readdir(root)).includes(layoutJournal), false);
  const future = Buffer.from(JSON.stringify({ version: 4, id: oldGraph.id }) + '\n');
  await fs.writeFile(path.join(clone, 'library.json'), future);
  await assert.rejects(openStore(clone, () => [], { create: false }), { code: 'newer' });
  assert.deepEqual(await fs.readFile(path.join(clone, 'library.json')), future);
});
