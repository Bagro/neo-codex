import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../src/main/store.js';
import { workspacePreferences } from '../src/main/workspace-preferences.js';
import { indexReferences, indexScenes } from '../src/ui/manuscript-references.js';
import { timelineEntries } from '../src/ui/timeline.js';
import { chronologyKey, movedTimelineOrder, orderedTimelines, projectTimeline, timelineFields } from '../src/ui/timeline-membership.js';
import { chronologyPosition, day, firstMinute, hour, indexedTrack, lastMinute, sharedTimelineMarkers,
  storyMinute, timelineDomain, timelineTicks, timelineViewport, visibleClusters } from '../src/ui/timeline-axis.js';
import { tree } from './fixture.js';

const withoutTimeline = (snapshot, id) => snapshot.map(([name, value]) =>
  [name, name === 'timelines' ? value.filter(([file]) => file !== id + '.json') : Array.isArray(value) ? withoutTimeline(value, id) : value]);

const manual = (name, entryIds = [], order = '2') => ({ name, mode: 'manual', entryIds, order });
const eventFields = name => ({ name, type: 'event', aliases: [], bookIds: [], description: 'Planning notes', manuscriptIds: [] });

test('timeline records use additive schema, deterministic bytes, ownership and atomic revision checks', async t => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'neo-timeline-')));
  t.after(() => rm(root, { force: true, recursive: true }));
  const primary = await openStore(root, () => []);
  const store = await openStore(root, () => [], { create: false, link: async () => {
    throw Object.assign(new Error('Failed publication'), { code: 'EIO' });
  } });
  // This store exercises the new-file publication guard in an existing empty library.
  const baseline = await store.load();
  assert.equal(baseline.data.version, 3);
  assert.deepEqual((await primary.records(await primary.changeCodex(null, 'Empty'))).timelines, []);
  const a = await primary.changeCodex(null, 'World history');
  const b = await primary.changeCodex(null, 'Other history');
  const libraryId = baseline.data.id;
  const save = (collection, fields, old, codexId = a, target = primary) =>
    target.changeRecord(libraryId, collection, old?.id ?? null, old?.revision ?? null, fields, { codexId });
  const read = async (collection, id) => (await primary.records(a))[collection].find(item => item.id === id);
  const event = await save('entities', eventFields('Founding'));
  const otherEvent = await save('entities', eventFields('Foreign'), undefined, b);
  const character = await save('entities', { name: 'Channel Cartographer', type: 'character', aliases: [], description: '', bookIds: [] });
  const id = await save('timelines', manual('My history'));
  const other = await save('timelines', manual('Next', [event], '4'));
  assert.deepEqual((await read('timelines', id)).entryIds, []);
  const original = await read('timelines', id);
  await save('timelines', { name: 'Pilot history', mode: 'entity', entityId: character, entryIds: [event, event], order: '2' }, original);
  assert.deepEqual((await read('timelines', id)).entryIds, [event]);
  await assert.rejects(save('timelines', manual('Stale'), original), { code: 'conflict' });
  await assert.rejects(save('timelines', manual('Cross Codex', [otherEvent]), await read('timelines', id)), { code: 'recordReference' });
  await assert.rejects(save('timelines', manual('Character entry', [character])), { code: 'recordReference' });
  await assert.rejects(save('timelines', { ...manual('Wrong basis'), mode: 'entity', entityId: event }), { code: 'recordReference' });
  await assert.rejects(save('timelines', manual('Cross Codex write'), await read('timelines', id), b), { code: 'conflict' });
  assert.deepEqual((await primary.records(b)).timelines, []);
  const file = path.join(root, 'codices', a, 'timelines', id + '.json');
  const before = await readFile(file, 'utf8');
  assert.equal(before, JSON.stringify({
    version: 1, id, name: 'Pilot history', mode: 'entity', entityId: character, entryIds: [event], order: '2', codexId: a
  }, null, 2) + '\n');

  const sorted = orderedTimelines((await primary.records(a)).timelines);
  const order = movedTimelineOrder(sorted, id, 1);
  await save('timelines', { ...timelineFields(await read('timelines', id)), order }, await read('timelines', id));
  assert.deepEqual(orderedTimelines((await primary.records(a)).timelines).map(item => item.id), [other, id]);
  const beforeFailure = await tree(root);
  await assert.rejects(save('timelines', manual('Publication failure'), undefined, a, store), { code: 'EIO' });
  assert.deepEqual(await tree(root), beforeFailure);

  await save('entities', null, await read('entities', character));
  await save('entities', null, await read('entities', event));
  const retained = await read('timelines', id);
  await save('timelines', { ...timelineFields(retained), name: 'Retained references' }, retained);
  assert.deepEqual((await read('timelines', id)).entryIds, [event]);
  assert.equal((await read('timelines', id)).entityId, character);

  await writeFile(path.join(root, 'codices', a, 'timelines', randomUUID() + '.json'), '{');
  assert.equal((await primary.records(a)).problems.filter(problem => problem.file.startsWith(`codices/${a}/timelines/`)).length, 1);
  const preserved = withoutTimeline(await tree(root), id);
  await save('timelines', null, await read('timelines', id));
  assert.deepEqual(await tree(root), preserved);
});

test('explicit manuscript and event memberships survive association, relink, and timeline deletion', async t => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'neo-timeline-relink-')));
  t.after(() => rm(root, { force: true, recursive: true }));
  const store = await openStore(root, () => []);
  const codexId = await store.changeCodex(null, 'Plan before writing');
  const initial = await store.load();
  const save = (collection, fields, old) => store.changeRecord(initial.data.id, collection, old?.id ?? null,
    old?.revision ?? null, fields, { codexId });
  const eventId = await save('entities', eventFields('Later connected'));
  const timelineId = await save('timelines', manual('Plans', [eventId]));
  const source = await store.addSource(initial);
  await store.syncBindings(await store.load(), source, [{ id: 'book-later', title: 'Later book' }]);
  const bookId = (await store.load()).bindings[0].binding.id;
  await store.membership(codexId, bookId, true);
  const target = { bookId, chapterId: 'original', scene: { fingerprint: 'a'.repeat(64) } };
  const id = await save('manuscript', { target });
  let catalog = await store.records(codexId);
  await save('entities', { ...eventFields('Later connected'), manuscriptIds: [id] }, catalog.entities[0]);
  await save('timelines', manual('Plans', [eventId, id]), catalog.timelines[0]);
  const moved = { ...target, chapterId: 'new-chapter', scene: { sectionId: 'persistent' } };
  assert.equal(await save('manuscript', { target: moved }, catalog.manuscript[0]), id);
  await store.membership(codexId, bookId, false);
  catalog = await store.records(codexId);
  assert.deepEqual(catalog.entities[0].manuscriptIds, [id]);
  assert.deepEqual(catalog.timelines[0].entryIds, [id, eventId].sort());
  assert.deepEqual(catalog.manuscript[0].target, moved);
  const before = withoutTimeline(await tree(root), timelineId);
  await save('timelines', null, catalog.timelines[0]);
  assert.deepEqual(await tree(root), before);
});

test('projection uses live aliases, event associations, manual additions and stable identities', () => {
  const bookId = 'book';
  const character = { id: 'pilot', type: 'character', name: 'Åsa Berg', aliases: ['Channel Cartographer'], bookIds: [] };
  const unrelated = { id: 'harbour', type: 'location', name: 'Harbour', aliases: [], bookIds: [bookId] };
  const scene = { blocks: ['The Channel Cartographer’s log was on the desk.'], position: 0, sectionIds: ['one'] };
  const chapter = { chapter: { id: 'ch' }, blocks: scene.blocks, scenes: [scene] };
  const index = indexScenes({ bookId, chapters: [chapter] });
  const indexes = new Map([[bookId, index]]);
  const manuscript = [
    { id: 'chapter-date', target: { bookId, chapterId: 'ch' }, moment: { date: '2000-02-29', time: '04:00' } },
    { id: 'scene-ref', target: { bookId, chapterId: 'ch', scene: { sectionId: 'one' } }, sceneTime: '07:30' },
    { id: 'unresolved', target: { bookId, chapterId: 'gone' } }
  ];
  const entities = [character, unrelated, { ...eventFields('Crossing'), id: 'event', manuscriptIds: ['scene-ref'] },
    { ...eventFields('Independent'), id: 'other', bookIds: [bookId] }];
  const relationships = [{ entityIds: ['pilot', 'event'] }, { entityIds: ['harbour', 'pilot'] }, { entityIds: ['harbour', 'other'] }];
  const build = links => timelineEntries({ manuscript, entities, relationships: links }, indexes, indexReferences(manuscript, indexes));
  const entries = build(relationships);
  const [, sceneRow] = entries;
  const timeline = { ...manual('The pilot', ['scene-ref', 'other', 'missing', 'unresolved']), mode: 'entity', entityId: 'pilot' };
  const project = (definition = timeline, source = entries, roster = entities) => projectTimeline(definition, source, roster);
  const { membership } = project();
  assert.deepEqual([...membership.keys()].map(chronologyKey), [
    'manuscript:chapter-date', 'manuscript:scene-ref', 'manuscript:unresolved', 'event:event', 'event:other', 'missing:missing'
  ]);
  assert.deepEqual(membership.get(sceneRow), { manual: true, automatic: true });
  assert.deepEqual(sceneRow.moment, { date: '2000-02-29', time: '07:30' });
  assert.equal(sceneRow.inherited, true);
  assert.deepEqual(project({ ...timeline, entryIds: [] }).membership.get(sceneRow), { manual: false, automatic: true });
  assert.deepEqual([...project(timeline, build(relationships.slice(1)), [{ ...character, aliases: [] }, unrelated]).membership.keys()]
    .map(chronologyKey), ['manuscript:scene-ref', 'manuscript:unresolved', 'event:other', 'missing:missing']);
  assert.equal(project(timeline, entries, [unrelated]).unresolved, true);
  assert.equal(project(manual('Manual'), entries).membership.size, 0);
  assert.ok(project(manual('Second', ['scene-ref']), entries).membership.has(sceneRow));
  entities[2].moment = { date: '2000-02-29', time: '07:30' };
  const changed = build(relationships).find(entry => entry.entity?.id === 'event');
  assert.deepEqual(changed.moment, sceneRow.moment);
  assert.notEqual(chronologyKey(changed), chronologyKey(sceneRow));
});

test('shared axis scales Gregorian minutes without timezone shifts or invented entry precision', () => {
  assert.equal(storyMinute('2000-03-01') - storyMinute('2000-02-28'), 2 * day);
  assert.equal(storyMinute('1900-03-01') - storyMinute('1900-02-28'), day);
  assert.equal(storyMinute('2026-03-29', '03:30') - storyMinute('2026-03-29', '01:30'), 2 * hour);
  const dayOnly = chronologyPosition({ date: '0001-01-01' });
  assert.deepEqual(dayOnly, { start: firstMinute, end: firstMinute + day, exact: false });
  assert.equal(chronologyPosition({ date: '9999-12-31', time: '23:59' }).start, lastMinute - 1);
  assert.equal(chronologyPosition(), undefined);
  const half = chronologyPosition({ date: '2026-07-14', time: '09:30' });
  assert.equal(half.start, half.end);
  const timed = timelineDomain([{ position: half }]);
  assert.equal(timed.span, 2 * hour);
  assert.ok(timelineTicks(timed, 1000, 'en').some(tick => tick.label === '09:30'));
  const historic = timelineDomain([{ position: dayOnly }, { position: chronologyPosition({ date: '8000-12-30' }) }]);
  const ticks = timelineTicks(historic, 850, 'sv');
  assert.ok(ticks.length > 2 && ticks.length < 10);
  assert.ok(ticks.every(tick => /^\d{1,4}$/u.test(tick.label)));
  assert.equal(timelineViewport(historic, Infinity, 15).span, hour);
  assert.equal(timelineViewport(historic, historic.start - 50, day).start, historic.start);
});

test('same identities connect across tracks and coincident independent entries remain reachable in clusters', () => {
  const date = '2026-07-14';
  const position = chronologyPosition({ date, time: '12:00' });
  const early = chronologyPosition({ date, time: '08:00' });
  const dateOnly = chronologyPosition({ date });
  const shared = { key: 'event:shared', position: early };
  const dense = Array.from({ length: 2000 }, (_, i) => ({ key: 'event:' + i, position }));
  const a = indexedTrack([shared, ...dense, { key: 'undated' }]);
  const b = indexedTrack([shared, { key: 'independent', position }, { key: 'day', position: dateOnly }]);
  const view = { start: storyMinute(date), span: day };
  const [first, second] = [a, b].map(track => visibleClusters(track.dated, view, 720));
  assert.equal(a.undated.length, 1);
  assert.equal(first[1].items.length, 2000);
  assert.equal(first[0].center, 240);
  assert.deepEqual(sharedTimelineMarkers([first, second]), [[{ track: 0, x: 240 }, { track: 1, x: 240 }]]);
  const band = visibleClusters([{ key: 'day', position: dateOnly }], view, 720)[0];
  assert.deepEqual([band.left, band.center, band.right], [0, 360, 720]);
  const zoom = visibleClusters(a.dated, { start: early.start, span: 2 * hour }, 400);
  assert.deepEqual(zoom.flatMap(cluster => cluster.items), [shared]);
});

test('authored order supports insertions between definitions with the same rank', () => {
  const lower = { id: '00000000-0000-4000-8000-000000000001', order: '5' };
  const upper = { id: '00000000-0000-4000-8000-000000000002', order: '5' };
  let third = { id: randomUUID(), order: '7' };
  for (let i = 0; i < 80; i++) {
    const sorted = orderedTimelines([upper, lower, third]);
    assert.deepEqual(sorted.slice(0, 2), [lower, upper]);
    third = { ...third, order: movedTimelineOrder(sorted, third.id, -1) };
    assert.deepEqual(orderedTimelines([upper, lower, third]), [lower, third, upper]);
    third = { ...third, order: movedTimelineOrder([lower, third, upper], third.id, 1) };
  }
});

test('timeline comparison settings retain intentional track order and remain local', () => {
  const id = randomUUID();
  const next = workspacePreferences({ timeline: {
    selected: id, parallel: true, tracks: [id, 'main', id, 'invalid'], undatedTracks: [id],
    start: -28_000_000, span: 180, trackScroll: 420, scroll: { [id]: 70, main: 22, unknown: 10 }
  } }).timeline;
  assert.equal(next.selected, id);
  assert.deepEqual(next.tracks, [id, 'main']);
  assert.deepEqual(next.undatedTracks, [id]);
  assert.deepEqual(next.scroll, { [id]: 70, main: 22 });
  assert.equal(next.start, -28_000_000);
  assert.equal(next.span, 180);
  assert.deepEqual(workspacePreferences({}).timeline.tracks, []);
});

test('legacy Birth preferences discard only obsolete types and age preferences accept unique UUIDs', () => {
  const id = '40196c61-7fb7-482a-80f3-9875cc623afb';
  const restored = workspacePreferences({ timeline: {
    kinds: ['birth', 'scene', 'event'], ageCharacterIds: [id, id, 'invalid']
  } }).timeline;
  assert.deepEqual(restored.kinds, ['scene', 'event']);
  assert.deepEqual(restored.ageCharacterIds, [id]);
  assert.deepEqual(workspacePreferences({ timeline: { kinds: ['birth'] } }).timeline.kinds, []);
  assert.deepEqual(workspacePreferences().timeline.ageCharacterIds, []);
});
