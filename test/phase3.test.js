import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { workspace } from '../src/main/workspace.js';
import { applyEntityEdits, entityFields } from '../src/ui/entity-draft.js';
import { fixture, tree } from './fixture.js';

test('events, directional relationships and dates persist independently of NEO with stable relinking', async t => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'neo-phase3-')));
  t.after(() => rm(root, { force: true, recursive: true }));
  const source = await fixture(path.join(root, 'NEO Library'));
  const before = await tree(source);
  const profile = await mkdtemp(path.join(root, 'profile-'));
  const run = await workspace(profile, root);
  const { codex } = await run('prepareSource');
  await run('inspectCodex');
  const shelf = await run('configure');
  const first = shelf.books.find(book => book.id === 'book-night').bindingId;
  const second = shelf.books.find(book => book.id === 'book-forest').bindingId;
  const { libraryId } = await run('records');
  const save = (collection, fields, old) =>
    run('changeRecord', libraryId, collection, old?.id ?? null, old?.revision ?? null, fields);
  const get = async (collection, id) => (await run('records'))[collection].find(item => item.id === id);
  const entity = (type, name) => ({ type, name, aliases: [], description: '', bookIds: [] });
  const a = await save('entities', entity('character', 'Nils'));
  const b = await save('entities', { ...entity('character', 'Sanna'), birthDate: '1904-02-29' });
  const location = await save('entities', entity('location', 'Harbour'));
  const object = await save('entities', entity('object', 'Ledger'));
  const legacyFile = path.join(codex, 'entities', a + '.json');
  const initialBytes = await readFile(legacyFile);

  const event = { ...entity('event', 'Crossing'), moment: { date: '1931-03-01', time: '02:30' }, manuscriptIds: [] };
  const id = await save('entities', event);
  assert.deepEqual(entityFields(await get('entities', id)), event);
  const historical = await save('entities', { ...entity('event', 'Earlier crossing'), manuscriptIds: [] });
  const c = await save('manuscript', { target: { bookId: first, chapterId: 'ch-a' }, moment: { date: '1980-11-19' } });
  const s = await save('manuscript', {
    target: { bookId: first, chapterId: 'ch-a', scene: { sectionId: 'sec-one' } }
  });
  const x = await save('manuscript', { target: { bookId: second, chapterId: 'future-chapter' } });
  await save('entities', { ...event, bookIds: [first, second], manuscriptIds: [c, s, x] }, await get('entities', id));
  const edgeId = await save('relationships', { entityIds: [id, b], descriptions: {} });
  await save('relationships', { entityIds: [id, b], descriptions: { [id]: 'Participant' } },
    await get('relationships', edgeId));
  await save('relationships', { entityIds: [id, b], descriptions: { [id]: 'Participant', [b]: 'Witnessed' } },
    await get('relationships', edgeId));
  assert.deepEqual((await get('relationships', edgeId)).descriptions, { [id]: 'Participant', [b]: 'Witnessed' });
  for (const other of [location, object, historical]) {
    await save('relationships', { entityIds: [id, other], descriptions: { [id]: 'Involved' } });
  }
  await save('relationships', null, await get('relationships', edgeId));
  assert.ok(!(await run('records')).relationships.some(edge => edge.entityIds.includes(b)));

  const original = await get('manuscript', s);
  const relink = { target: { ...original.target, chapterId: 'ch-b', scene: { fingerprint: 'a'.repeat(64) } },
    moment: { date: '1974-01-03' } };
  assert.equal(await save('manuscript', relink, original), s);
  await assert.rejects(save('manuscript', { target: original.target }, original), { code: 'conflict' });
  const reopened = await workspace(profile, root);
  const catalog = await reopened('records');
  assert.deepEqual(catalog.manuscript.find(item => item.id === s).target, relink.target);
  const updated = catalog.entities.find(item => item.id === id);
  assert.deepEqual(updated.manuscriptIds, [c, s, x].sort());
  assert.deepEqual(updated.bookIds, [first, second].sort());
  assert.deepEqual(updated.moment, event.moment);
  assert.equal(catalog.entities.find(item => item.id === b).birthDate, '1904-02-29');
  assert.equal(catalog.entities.filter(item => item.type === 'event').length, 2);
  assert.deepEqual(await readFile(legacyFile), initialBytes);
  await assert.rejects(save('entities', { ...event, manuscriptIds: [randomUUID()] }, updated), { code: 'recordReference' });

  const conflictPath = path.join(codex, 'manuscript', s + '.json');
  const conflict = '<<<<<<< HEAD\n{}\n=======\n{}\n>>>>>>> other\n';
  await writeFile(conflictPath, conflict);
  const isolated = await reopened('records');
  assert.equal(isolated.problems.find(problem => problem.file.endsWith(s + '.json')).kind, 'recordConflict');
  assert.deepEqual(isolated.entities.find(item => item.id === id).manuscriptIds, updated.manuscriptIds);
  await save('entities', { ...entityFields(updated), description: 'Kept unresolved link' }, updated);
  assert.equal(await readFile(conflictPath, 'utf8'), conflict);
  assert.deepEqual(await tree(source), before);
});

test('event conflict merges preserve unrelated edits, removals and manuscript additions', () => {
  const base = { type: 'event', name: 'Meeting', bookIds: ['a'], aliases: [], description: '', manuscriptIds: ['one'],
    moment: { date: '1900-07-14' } };
  const local = entityFields({ ...base, manuscriptIds: [], moment: undefined });
  const latest = { ...base, manuscriptIds: ['one', 'two'], name: 'First meeting' };
  const merged = applyEntityEdits(entityFields(base), local, entityFields(latest));
  assert.equal(merged.name, latest.name);
  assert.equal(merged.moment, undefined);
  assert.deepEqual(merged.manuscriptIds, ['two']);
});

test('derived timeline orders historical mentions and events, keeping time and evidence explicit', async () => {
  const { indexScenes, indexReferences } = await import('../src/ui/manuscript-references.js');
  const { agesForEntry, filterTimeline, timelineEntries } = await import('../src/ui/timeline.js');
  const first = 'night';
  const second = 'day';
  const person = { type: 'character', id: 'nils', name: 'Nils Eriksson', aliases: [], bookIds: [first, second],
    birthDate: '1904-02-29' };
  const place = { type: 'location', id: 'port', name: 'Harbour', aliases: [], bookIds: [first, second] };
  const object = { type: 'object', id: 'map', name: 'Map', aliases: [], bookIds: [first] };
  const makeChapter = (bookId, id, blocks, scenes = []) => ({ chapter: { id }, target: { bookId, chapterId: id }, blocks, scenes });
  const scene = { sectionIds: ['flashback'], blocks: ['Nils read about the Harbour and the Map.'], position: 0 };
  const chapter = makeChapter(first, 'late', scene.blocks, [scene]);
  const laterBook = makeChapter(second, 'later-book', ['Nils returned.']);
  const undatedChapter = makeChapter(first, 'undated', ['Nils remembered the Harbour.']);
  const indexes = new Map([
    [first, indexScenes({ bookId: first, chapters: [chapter, undatedChapter] })],
    [second, indexScenes({ bookId: second, chapters: [laterBook] })]
  ]);
  const manuscript = [
    { id: 'one', target: chapter.target, moment: { date: '1980-03-03', time: '21:00' } },
    { id: 'two', target: { ...chapter.target, scene: { sectionId: 'flashback' } }, moment: { date: '1921-03-01' } },
    { id: 'three', target: laterBook.target, moment: { date: '1997-09-11' } }
  ];
  const entities = [person, place, object, { type: 'event', id: 'crossing', name: 'Crossing', bookIds: [first],
    manuscriptIds: ['three'], moment: { date: '1921-03-01', time: '02:30' } },
  { type: 'event', id: 'other', name: 'Lost map', bookIds: [first], manuscriptIds: [] }];
  const relationships = [{ entityIds: ['crossing', person.id] }, { entityIds: ['crossing', place.id] }];
  const entries = timelineEntries({ manuscript, entities, relationships }, indexes, indexReferences(manuscript, indexes));
  const result = filterTimeline(entries, { bookIds: new Set([first, second]), entities: [person] });
  assert.deepEqual(result.dated.map(entry => entry.kind), ['birth', 'event', 'scene', 'chapter', 'chapter']);
  assert.deepEqual(result.dated.map(entry => entry.moment.time), [undefined, '02:30', undefined, '21:00', undefined]);
  assert.deepEqual(result.undated.map(entry => entry.kind), ['chapter']);
  assert.deepEqual(result.dated.flatMap(entry => agesForEntry(entry, [person], [person])).map(item => [item.age, item.birthday]),
    [[17, true], [17, true], [76, false], [93, false]]);
  assert.deepEqual(agesForEntry(result.dated[2], [person]), []);
  assert.equal(agesForEntry(result.dated[1], [person])[0].age, 17);
  assert.deepEqual(filterTimeline(entries, { bookIds: new Set([second]), kinds: new Set(['event']), entities: [place] })
    .dated.map(entry => entry.entity.id), ['crossing']);
  assert.deepEqual(filterTimeline(entries, { bookIds: new Set([first]), kinds: new Set(['scene']), entities: [place, object] })
    .dated.map(entry => entry.record.id), ['two']);
  assert.deepEqual(filterTimeline(entries, { bookIds: new Set(), kinds: new Set(['event']) }).undated.map(entry => entry.entity.id),
    ['other']);
});

test('timeline places date-only chapters and untimed scenes around authored scene times', async () => {
  const { filterTimeline } = await import('../src/ui/timeline.js');
  const chapter = {};
  const date = '1931-03-01';
  const scene = (id, time, day = date) => ({ id, kind: 'scene', bookIds: ['night'], chapter,
    moment: { date: day, ...(time ? { time } : {}) } });
  const entries = [
    { ...scene('chapter'), kind: 'chapter' },
    scene('scene 1'),
    scene('scene 1b'),
    scene('scene 2', '09:00'),
    scene('scene 3'),
    scene('scene 4'),
    scene('flashback', '23:00', '1929-01-01'),
    scene('scene 6', '08:00'),
    scene('scene 7'),
    { id: 'later event', kind: 'event', bookIds: [], moment: { date, time: '10:00' } },
    { id: 'birth', kind: 'birth', bookIds: [], moment: { date } },
    { id: 'date-only event', kind: 'event', bookIds: [], moment: { date } }
  ];
  const expected = ['flashback', 'chapter', 'scene 1', 'scene 1b', 'scene 6', 'scene 7', 'scene 2', 'scene 3', 'scene 4',
    'later event', 'birth', 'date-only event'];
  const original = structuredClone(entries);
  assert.deepEqual(filterTimeline(entries, { bookIds: new Set() }).dated.map(entry => entry.id), expected);
  assert.deepEqual(filterTimeline(entries, { bookIds: new Set(), kinds: new Set(['scene', 'event']) }).dated.map(entry => entry.id),
    expected.filter(id => id !== 'chapter' && id !== 'birth'));
  assert.deepEqual(entries, original);
});

test('leading untimed scenes precede the day’s timed flashback, noon event and first timed manuscript scene', async () => {
  const { filterTimeline } = await import('../src/ui/timeline.js');
  const chapter = {};
  const date = '1931-03-01';
  const entry = (id, kind, time) => ({ id, kind, bookIds: kind === 'event' ? [] : ['book'],
    chapter: kind === 'event' ? undefined : chapter, moment: { date, ...(time ? { time } : {}) } });
  const heading = entry('chapter', 'chapter');
  const leading = entry('leading', 'scene');
  const first = entry('first timed scene', 'scene', '14:00');
  const flashback = entry('flashback', 'scene', '09:00');
  const noon = entry('noon', 'event', '12:00');
  const midnight = entry('midnight', 'event', '00:00');
  assert.deepEqual(filterTimeline([heading, leading, first, flashback, noon], { bookIds: new Set() }).dated,
    [heading, leading, flashback, noon, first]);
  assert.deepEqual(filterTimeline([heading, leading, first, flashback, noon, midnight], { bookIds: new Set() }).dated,
    [heading, leading, midnight, flashback, noon, first]);
});

test('timeline uses OR within every dimension and AND across dimensions', async () => {
  const { filterTimeline } = await import('../src/ui/timeline.js');
  const people = ['character', 'location', 'object'].flatMap(type => [1, 2].map(n => ({
    type, id: type + n, name: type + n, aliases: [], bookIds: ['night', 'morning']
  })));
  const entry = (id, kind, bookIds, which) => {
    const matches = people.filter(item => which.includes(item.id));
    return { id, kind, bookIds, related: new Set(matches.map(item => item.id)),
      blocks: [matches.map(item => item.name).join(' ')] };
  };
  const entries = [
    entry('scene', 'scene', ['night'], ['character1', 'location2', 'object1']),
    entry('event', 'event', ['morning'], ['character2', 'location1', 'object2']),
    entry('standalone', 'event', [], ['character2', 'location2', 'object2']),
    entry('missing object', 'scene', ['night'], ['character1', 'location1']),
    entry('other book', 'event', ['afternoon'], ['character1', 'location1', 'object1']),
    entry('wrong type', 'chapter', ['morning'], ['character1', 'location1', 'object1'])
  ];
  const kinds = new Set(['scene', 'event']);
  const bookIds = new Set(['night', 'morning']);
  const matching = filters => filterTimeline(entries, filters).undated.map(item => item.id);
  assert.deepEqual(matching({ kinds, bookIds, entities: people }), ['scene', 'event']);
  assert.deepEqual(matching({ kinds, bookIds: new Set(), entities: people }),
    ['scene', 'event', 'standalone', 'other book']);
  assert.deepEqual(matching({ bookIds: new Set() }), entries.map(item => item.id));
});
