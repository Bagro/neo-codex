import assert from 'node:assert/strict';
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
  assert.equal(metadata.codices[a].deleted, true);
  assert.equal(metadata.books[first].active, false);
  assert.ok(await fs.readFile(path.join(portable, 'manuscript', manuscript + '.json')));
});

test('legacy migration rejects ambiguous ownership and requires co-location of related records', async t => {
  const { portable } = await paths(t);
  const store = await openStore(portable, () => []);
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
  const before = await tree(portable);
  const { revision } = await store.migration();
  const plan = { revision, names: ['One', 'Two'], books: { [a]: 0, [b]: 1 }, records: {} };
  await assert.rejects(store.migrate(plan), { code: 'migrationAssignment' });
  plan.records = { [event]: 1, [edge]: 0 };
  await assert.rejects(store.migrate(plan), { code: 'migrationBoundary' });
  assert.deepEqual(await tree(portable), before);
  plan.records[location] = 0;
  await store.migrate(plan);
  const migrated = await store.load();
  const one = Object.keys(migrated.data.codices).find(id => migrated.data.codices[id].name === 'One');
  assert.deepEqual((await store.records(one)).relationships[0].descriptions, { [person]: 'From A', [location]: 'From B' });
  assert.deepEqual((await store.records(one)).books.map(item => item.id), [a]);
  assert.deepEqual((await store.records(one)).entities.find(item => item.id === location).bookIds, [b]);
  const after = await tree(portable);
  assert.deepEqual(after.filter(([name]) => !name.startsWith('library')), before.filter(([name]) => name !== 'library.json'));
  assert.deepEqual(after.find(([name]) => name === 'library.before-codices.json')[1],
    before.find(([name]) => name === 'library.json')[1]);
  await assert.rejects(store.migrate(plan), { code: 'conflict' });
});

test('migration resumes with an already published recovery copy and preserves stable dated reference IDs', async t => {
  const { portable } = await paths(t);
  const store = await openStore(portable, () => []);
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
  await fs.writeFile(backup, state.metadata);
  const preview = await store.migration();
  const stale = await store.changeRecord(id, 'entities', null, null, character('New record'));
  await assert.rejects(store.migrate({ revision: preview.revision, names: ['All'] }), { code: 'conflict' });
  assert.equal((await store.load()).data.version, 1);
  await store.migrate({ revision: (await store.migration()).revision, names: ['All'] });
  const [owner] = Object.keys((await store.load()).data.codices);
  const catalog = await store.records(owner);
  assert.deepEqual(catalog.books.map(book => book.id), [bookId]);
  assert.ok(catalog.entities.some(item => item.id === stale));
  assert.deepEqual(catalog.entities.find(item => item.id === eventId).manuscriptIds, [manuscriptId]);
  assert.deepEqual(catalog.manuscript.find(item => item.id === manuscriptId).moment, { date: '1920-01-03' });
  assert.deepEqual(await fs.readFile(backup), state.metadata);
});
