import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { openStore } from '../src/main/store.js';
import { workspace } from '../src/main/workspace.js';
import { fixture, tree } from './fixture.js';

async function paths(t) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'neo-codices-')));
  t.after(() => fs.rm(root, { force: true, recursive: true }));
  const documents = path.join(root, 'Documents');
  const profile = path.join(root, 'profile');
  await Promise.all([fs.mkdir(documents), fs.mkdir(profile)]);
  return { documents, profile, source: path.join(documents, 'NEO Library'),
    portable: path.join(documents, 'NEO Codex Library') };
}
const character = (name, bookIds = []) => ({ type: 'character', name, bookIds, aliases: [], description: '' });
const create = (run, id, fields, collection = 'entities') => run('changeRecord', id, collection, null, null, fields);

test('standalone setup and scoped books survive source changes, removals and reassociation', async t => {
  const { documents, profile, source, portable } = await paths(t);
  const run = await workspace(profile, documents, { standalone: true });
  assert.equal((await run('shelf')).suggestedCodex, portable);
  assert.deepEqual((await run('setupDefault')).stories, []);
  const a = await run('changeCodex', null, 'Maynet');
  const b = await run('changeCodex', null, 'The First');
  await run('openStory', a);
  assert.equal((await run('storyBooks')).configured, false);
  const person = await create(run, a, { ...character('Alma'), birthDate: '1900-02-28' });
  assert.deepEqual((await run('records')).entities.map(item => item.bookIds), [[]]);
  const category = await create(run, a, { name: 'Letters' }, 'categories');
  const event = await create(run, a, { ...character('Arrival'), type: 'event', manuscriptIds: [], moment: { date: '1921-03-01' } });
  const relation = await create(run, a, { entityIds: [person, event], descriptions: { [person]: 'Witnessed' } }, 'relationships');
  await fixture(source);
  const original = await tree(source);
  await run('selectSource', source);
  assert.equal((await run('storyBooks')).books.length, 0);
  await run('availableBooks');
  await run('addBook', 'book-night');
  await run('addBook', 'book-forest');
  const counts = new Map((await run('shelf')).stories.map(({ id, bookCount }) => [id, bookCount]));
  assert.deepEqual([counts.get(a), counts.get(b)], [2, 0]);
  let catalog = await run('records');
  const first = catalog.books.find(book => book.folderId === 'book-night').id;
  const second = catalog.books.find(book => book.folderId === 'book-forest').id;
  const manuscript = await create(run, a, { target: { bookId: first, chapterId: 'ch-a' },
    moment: { date: '1921-02-28' } }, 'manuscript');
  const eventRecord = catalog.entities.find(item => item.id === event);
  await run('saveEntity', a, event, eventRecord.revision, { ...character('Arrival', [first, second]), type: 'event',
    moment: eventRecord.moment, manuscriptIds: [manuscript] });
  assert.deepEqual(await tree(source), original);

  await run('openStory', b);
  assert.equal((await run('storyBooks')).books.length, 0);
  assert.deepEqual((await run('records')).entities, []);
  assert.deepEqual((await run('records')).categories, []);
  assert.deepEqual((await run('records')).relationships, []);
  const stranger = await create(run, b, character('Another author'));
  await assert.rejects(create(run, a, character('Wrong scope')), { code: 'conflict' });
  await assert.rejects(create(run, b, character('Wrong book', [first])), { code: 'recordReference' });
  await assert.rejects(create(run, b, { ...character('Wrong category'), type: 'object', categoryId: category }),
    { code: 'recordReference' });
  await assert.rejects(create(run, b, { entityIds: [stranger, person], descriptions: {} }, 'relationships'),
    { code: 'recordReference' });
  await assert.rejects(create(run, b, { ...character('Wrong reference'), type: 'event', manuscriptIds: [manuscript] }),
    { code: 'recordReference' });
  await assert.rejects(run('boundBook', b, first), { code: 'missing' });
  const options = await run('availableBooks');
  assert.equal(options.books.find(book => book.bindingId === first).otherCodex, 'Maynet');
  await assert.rejects(run('addBook', 'book-night'), { code: 'bookMembership' });
  await run('addBook', 'book-unshelved');
  await assert.rejects(run('removeBook', first), { code: 'bookMembership' });

  await run('openStory', a);
  await run('removeBook', first);
  catalog = await run('records');
  assert.deepEqual(catalog.books.map(book => book.id), [second]);
  assert.ok(catalog.entities.find(item => item.id === event).bookIds.includes(first));
  assert.equal(catalog.manuscript[0].id, manuscript);
  assert.equal(catalog.relationships[0].id, relation);
  await assert.rejects(run('boundChapter', a, first, 'ch-a'), { code: 'missing' });
  await run('availableBooks');
  await run('addBook', 'book-night');
  assert.ok((await run('records')).books.some(item => item.id === first));
  assert.equal((await run('boundBook', a, first)).title, 'Natt över sjön');

  await fs.writeFile(path.join(source, 'library.json'),
    JSON.stringify({ shelves: [{ name: 'Moved shelf', bookIds: ['book-night'] }] }));
  const metadataFile = path.join(source, 'book-night', 'book.json');
  const metadataBefore = JSON.parse(await fs.readFile(metadataFile, 'utf8'));
  await fs.writeFile(metadataFile, JSON.stringify({ ...metadataBefore, title: 'Renamed in NEO' }));
  assert.deepEqual((await run('storyBooks')).shelves.map(shelf => shelf.name), ['Moved shelf']);
  assert.equal((await run('records')).books.find(item => item.id === first).lastKnownTitle, 'Renamed in NEO');
  const relocated = source + ' relocated';
  await fs.rename(source, relocated);
  const before = await tree(relocated);
  assert.ok((await run('storyBooks')).books.every(book => !book.online));
  assert.equal((await run('records')).entities.length, 2);
  const sourceId = (await run('shelf')).active;
  const different = path.join(documents, 'Another NEO Library');
  await fixture(different);
  await run('selectSource', different);
  assert.notEqual((await run('shelf')).active, sourceId);
  assert.ok((await run('storyBooks')).books.every(book => !book.online));
  assert.equal((await run('records')).manuscript[0].id, manuscript);
  await run('selectSource', relocated, sourceId);
  assert.ok((await run('storyBooks')).books.every(book => book.online));
  assert.deepEqual(await tree(relocated), before);
  await run('changeCodex', a, null);
  assert.deepEqual((await run('shelf')).stories.map(story => story.id), [b]);
  await assert.rejects(run('records'), { code: 'conflict' });
  const metadata = JSON.parse(await fs.readFile(path.join(portable, 'library.json')));
  const codexMetadata = JSON.parse(await fs.readFile(path.join(portable, 'codices', a, 'codex.json')));
  assert.equal(codexMetadata.deleted, true);
  assert.equal(metadata.books[first].active, false);
  assert.ok(await fs.readFile(path.join(portable, 'codices', a, 'manuscript', manuscript + '.json')));
});

test('legacy migration rejects ambiguous ownership and requires co-location of related records', async t => {
  const { portable } = await paths(t);
  const store = await openStore(portable, () => [], { legacy: true });
  const initial = await store.load();
  const id = initial.data.id;
  const sourceId = await store.addSource(initial);
  await store.syncBindings(await store.load(), sourceId, [
    { id: 'book-night', title: 'Same title' }, { id: 'book-forest', title: 'Same title' }
  ]);
  const { books } = await store.records();
  const [a, b] = books.map(book => book.id);
  const person = await store.changeRecord(id, 'entities', null, null, character('A', [a]));
  const location = await store.changeRecord(id, 'entities', null, null, {
    ...character('B', [b]), type: 'location'
  });
  const event = await store.changeRecord(id, 'entities', null, null, { ...character('Standalone'), type: 'event', manuscriptIds: [] });
  const edge = await store.changeRecord(id, 'relationships', null, null,
    { entityIds: [person, location], descriptions: { [person]: 'From A', [location]: 'From B' } });
  const manuscript = await store.changeRecord(id, 'manuscript', null, null,
    { target: { bookId: a, chapterId: 'chapter' } });
  const both = await store.changeRecord(id, 'entities', null, null, character('Both', [a, b]));
  const before = await tree(portable);
  const { revision } = await store.migration();
  const plan = { revision, names: ['One', 'Two'], books: { [a]: 0, [b]: 1 }, records: { [event]: 1 } };
  await assert.rejects(store.migrate(plan), { code: 'migrationEntityBooks', details: { record: both, linked: b } });
  assert.deepEqual(await tree(portable), before);
  const bothRecord = (await store.records()).entities.find(item => item.id === both);
  await store.changeRecord(id, 'entities', both, bothRecord.revision, character('Both', [a]));
  plan.revision = (await store.migration()).revision;
  const regrouping = await tree(portable);
  delete plan.records[event];
  await assert.rejects(store.migrate(plan), { code: 'migrationAssignment' });
  plan.records = { [event]: 1, [edge]: 0 };
  await assert.rejects(store.migrate(plan), { code: 'migrationRelationship', details: { record: edge, linked: location } });
  plan.records[location] = 0;
  await assert.rejects(store.migrate(plan), { code: 'migrationEntityBooks', details: { record: location, linked: b } });
  delete plan.records[location];
  plan.records[manuscript] = 1;
  await assert.rejects(store.migrate(plan), { code: 'migrationManuscriptBook', details: { record: manuscript, linked: a } });
  assert.deepEqual(await tree(portable), regrouping);
  delete plan.records[manuscript];
  plan.books[b] = 0;
  plan.records[edge] = 1;
  await assert.rejects(store.migrate(plan), {
    code: 'migrationRelationship', details: { record: edge, linked: [person, location].sort()[0] }
  });
  plan.records[edge] = 0;
  await store.migrate(plan);
  const migrated = await store.load();
  const one = Object.keys(migrated.data.codices).find(id => migrated.data.codices[id].name === 'One');
  assert.deepEqual((await store.records(one)).relationships[0].descriptions, { [person]: 'From A', [location]: 'From B' });
  assert.deepEqual((await store.records(one)).books.map(item => item.id), [a, b]);
  assert.deepEqual((await store.records(one)).entities.find(item => item.id === location).bookIds, [b]);
  const after = await tree(portable);
  assert.deepEqual(after.filter(([name]) => !name.startsWith('library')), regrouping.filter(([name]) => name !== 'library.json'));
  assert.deepEqual(after.find(([name]) => name === 'library.before-codices.json')[1],
    before.find(([name]) => name === 'library.json')[1]);
  await assert.rejects(store.migrate(plan), { code: 'migrationChanged' });
});

test('stale migration recovery copies survive source changes, interrupted retries and external metadata edits', async t => {
  const { portable } = await paths(t);
  const metadata = path.join(portable, 'library.json');
  const backup = path.join(portable, 'library.before-codices.json');
  const archive = bytes => path.join(portable, 'library.before-codices.' +
    createHash('sha256').update(bytes).digest('hex') + '.json');
  const store = await openStore(portable, () => [], { legacy: true });
  const initial = await store.load();
  const entity = await store.changeRecord(initial.data.id, 'entities', null, null, character('Preserved'));
  const entityPath = path.join(portable, 'entities', entity + '.json');
  const authored = await fs.readFile(entityPath);
  await fs.writeFile(backup, initial.metadata);
  const plan = { revision: (await store.migration()).revision, names: ['All'] };

  await store.addSource(initial);
  const changed = await fs.readFile(metadata);
  await assert.rejects(store.migrate(plan), { code: 'migrationChanged' });
  assert.deepEqual(await fs.readFile(backup), initial.metadata);

  const external = Buffer.from(JSON.stringify({ ...JSON.parse(changed), sources: [...JSON.parse(changed).sources, randomUUID()] }));
  const interrupted = await openStore(portable, () => [], {
    legacy: true,
    link: async (temp, target) => {
      await fs.link(temp, target);
      if (target === archive(initial.metadata)) await fs.writeFile(metadata, external);
    }
  });
  plan.revision = (await interrupted.migration()).revision;
  await assert.rejects(interrupted.migrate(plan), { code: 'migrationChanged' });
  assert.equal((await store.load()).data.version, 1);
  assert.deepEqual(await fs.readFile(backup), initial.metadata);
  assert.deepEqual(await fs.readFile(archive(initial.metadata)), initial.metadata);

  // An unrelated occupant must survive, even when it uses the intended archive name.
  const occupied = Buffer.from('keep this file');
  await fs.writeFile(archive(initial.metadata), occupied);
  plan.revision = (await store.migration()).revision;
  await assert.rejects(store.migrate(plan), { code: 'migrationRecovery' });
  assert.deepEqual(await fs.readFile(archive(initial.metadata)), occupied);
  assert.deepEqual(await fs.readFile(backup), initial.metadata);
  assert.deepEqual(await fs.readFile(metadata), external);
  await fs.writeFile(archive(initial.metadata), initial.metadata);

  await store.migrate(plan);
  const migrated = await store.load();
  assert.equal(migrated.data.version, 2);
  assert.deepEqual(migrated.data.sources, JSON.parse(external).sources.sort());
  assert.deepEqual(await fs.readFile(archive(initial.metadata)), initial.metadata);
  assert.deepEqual(await fs.readFile(backup), external);
  assert.deepEqual(await fs.readFile(entityPath), authored);
  assert.equal((await store.records(Object.keys(migrated.data.codices)[0])).entities[0].id, entity);
  await assert.rejects(store.migrate(plan), { code: 'migrationChanged' });
  assert.deepEqual(await fs.readFile(backup), external);
});

test('migration recovery refuses an unrelated or non-legacy recovery copy', async t => {
  const { portable } = await paths(t);
  const store = await openStore(portable, () => [], { legacy: true });
  const state = await store.load();
  const plan = { revision: (await store.migration()).revision, names: ['All'] };
  const backup = path.join(portable, 'library.before-codices.json');
  for (const data of [
    { ...state.data, id: randomUUID() },
    { ...state.data, version: 2, codices: {}, books: {}, legacy: {} }
  ]) {
    const bytes = Buffer.from(JSON.stringify(data));
    await fs.writeFile(backup, bytes);
    await assert.rejects(store.migrate(plan), { code: 'migrationRecovery' });
    assert.deepEqual(await fs.readFile(backup), bytes);
    assert.deepEqual((await store.load()).metadata, state.metadata);
  }
});

test('migration resumes with an already published recovery copy and preserves stable dated reference IDs', async t => {
  const { portable } = await paths(t);
  const store = await openStore(portable, () => [], { legacy: true });
  const initial = await store.load();
  const id = initial.data.id;
  const sourceId = await store.addSource(initial);
  await store.syncBindings(await store.load(), sourceId, [{ id: 'book-night', title: 'Night' }]);
  const state = await store.load();
  const bookId = state.bindings[0].binding.id;
  const manuscriptId = await store.changeRecord(id, 'manuscript', null, null,
    { target: { bookId, chapterId: 'ch-a', scene: { sectionId: 'sec-one' } }, moment: { date: '1920-01-03' } });
  const eventId = await store.changeRecord(id, 'entities', null, null,
    { ...character('Event'), type: 'event', manuscriptIds: [manuscriptId] });

  const backup = path.join(portable, 'library.before-codices.json');
  const preview = await store.migration();
  const stale = await store.changeRecord(id, 'entities', null, null, character('New record'));
  await assert.rejects(store.migrate({ revision: preview.revision, names: ['All'] }), { code: 'migrationChanged' });
  const interrupted = await openStore(portable, () => [], {
    legacy: true,
    link: async (temp, target) => {
      await fs.link(temp, target);
      if (target === backup) {
        const eventPath = path.join(portable, 'entities', eventId + '.json');
        const record = JSON.parse(await fs.readFile(eventPath));
        await fs.writeFile(eventPath, JSON.stringify({ ...record, description: 'External edit' }));
      }
    }
  });
  const current = await interrupted.migration();
  await assert.rejects(interrupted.migrate({ revision: current.revision, names: ['All'] }), { code: 'migrationChanged' });
  assert.equal((await store.load()).data.version, 1);
  assert.deepEqual(await fs.readFile(backup), state.metadata);
  await store.migrate({ revision: (await store.migration()).revision, names: ['All'] });
  const [owner] = Object.keys((await store.load()).data.codices);
  const catalog = await store.records(owner);
  assert.deepEqual(catalog.books.map(book => book.id), [bookId]);
  assert.ok(catalog.entities.some(item => item.id === stale));
  assert.equal(catalog.entities.find(item => item.id === eventId).description, 'External edit');
  assert.deepEqual(catalog.entities.find(item => item.id === eventId).manuscriptIds, [manuscriptId]);
  assert.deepEqual(catalog.manuscript.find(item => item.id === manuscriptId).moment, { date: '1920-01-03' });
  assert.deepEqual(await fs.readFile(backup), state.metadata);
});
