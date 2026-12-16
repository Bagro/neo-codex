import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { link, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { bodyLimit, documentBytes, readDocument } from '../src/main/documents.js';
import { openStore } from '../src/main/store.js';
import { workspacePreferences } from '../src/main/workspace-preferences.js';
import { associationSpan, documentEntries, eventDocuments } from '../src/ui/document-chronology.js';
import { filterTimeline, timelineEntries } from '../src/ui/timeline.js';
import { chronologyKey, projectTimeline } from '../src/ui/timeline-membership.js';
import { tree } from './fixture.js';

const empty = () => ({ title: '', body: '', bookIds: [], chronology: [] });
const moment = (date, timelineIds = []) => ({ kind: 'moment', moment: { date }, timelineIds });
const period = (start, end, timelineIds = []) => ({ kind: 'period', start: { date: start }, end: { date: end }, timelineIds });
const eventFields = (name, date) => ({ name, type: 'event', aliases: [], bookIds: [], description: '', manuscriptIds: [],
  ...(date ? { moment: { date } } : {}) });

async function library(t) {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'neo-documents-')));
  t.after(() => rm(root, { force: true, recursive: true }));
  const store = await openStore(path.join(root, 'library'), () => []);
  const codex = await store.changeCodex(null, 'Synthetic history');
  const other = await store.changeCodex(null, 'Other history');
  const libraryId = (await store.load()).data.id;
  const directory = path.join(store.root, 'codices', codex, 'documents');
  return {
    root, store, codex, other, libraryId, directory,
    list: (id = codex) => store.documents(libraryId, id),
    save: (fields, previous, id = codex) =>
      store.changeDocument(libraryId, id, previous?.id ?? null, previous?.revision ?? null, fields),
    record: (collection, fields, previous, id = codex) => store.changeRecord(libraryId, collection,
      previous?.id ?? null, previous?.revision ?? null, fields, { codexId: id }),
    file: id => path.join(directory, id + '.md')
  };
}

test('document lifecycle writes one deterministic Markdown file and leaves other records alone', async t => {
  const { store, codex, directory, list, save, file } = await library(t);
  const before = await tree(store.root);
  assert.deepEqual(await list(), { documents: [], problems: [] });
  assert.deepEqual(await tree(store.root), before, 'reading creates nothing');

  const untitled = await save({ ...empty(), body: 'First thought.\r\nSecond line.\n\n' });
  assert.equal(untitled.title, '');
  assert.equal(await readFile(file(untitled.id), 'utf8'), '---\n' + JSON.stringify({
    version: 1, id: untitled.id, codexId: codex, title: '', bookIds: [], chronology: []
  }, null, 2) + '\n---\n\nFirst thought.\nSecond line.\n\n\n');
  assert.equal((await list()).documents[0].body, 'First thought.\nSecond line.\n\n', 'the body round-trips exactly');

  const renamed = await save({ ...empty(), title: '  Varn bridge ', body: '---\nrule, not a header\n' }, untitled);
  assert.equal(renamed.id, untitled.id);
  assert.equal(renamed.title, 'Varn bridge');
  assert.deepEqual((await list()).documents, [renamed]);
  assert.deepEqual(await readdir(directory), [untitled.id + '.md'], 'no temporary files remain');

  await assert.rejects(save({ ...empty(), body: 'stale' }, untitled), { code: 'conflict' });
  await store.changeDocument((await store.load()).data.id, codex, renamed.id, renamed.revision, null);
  assert.deepEqual((await list()).documents, []);
  await assert.rejects(save({ ...empty(), body: 'deleted' }, renamed), { code: 'conflict' });
});

test('external edits, CRLF checkouts and saves without changes keep bytes under revision control', async t => {
  const { list, save, file } = await library(t);
  const created = await save({ ...empty(), title: 'Guild', body: 'One\n\nTwo' });
  const text = await readFile(file(created.id), 'utf8');
  await writeFile(file(created.id), '﻿' + text.replaceAll('\n', '\r\n'));
  const [checkout] = (await list()).documents;
  assert.equal(checkout.body, 'One\n\nTwo');
  assert.notEqual(checkout.revision, created.revision);
  await assert.rejects(save({ ...empty(), title: 'Guild', body: 'mine' }, created), { code: 'conflict' });
  const bytes = await readFile(file(created.id));
  const { id, revision, ...fields } = checkout;
  assert.equal((await save(fields, checkout)).revision, revision);
  assert.deepEqual(await readFile(file(id)), bytes, 'an unchanged save does not rewrite line endings');
  // A file ending at the closing line is still readable.
  await writeFile(file(id), text.slice(0, text.indexOf('\n---\n') + 4));
  assert.equal((await list()).documents[0].body, '');
});

test('damaged, newer, misplaced and linked files are reported and preserved', async t => {
  const { root, store, codex, other, directory, list, save, record, file } = await library(t);
  const good = await save({ ...empty(), title: 'Readable' });
  const write = async content => {
    const id = randomUUID();
    await writeFile(file(id), content(id));
    return id;
  };
  const valid = id => documentBytes(id, codex, empty()).toString();
  const expected = new Map([
    [await write(() => 'Just prose without a header.'), 'malformed'],
    [await write(id => '<<<<<<< ours\n' + valid(id) + '=======\nother\n>>>>>>> theirs\n'), 'recordConflict'],
    [await write(id => valid(id).replace('"version": 1', '"version": 2')), 'newer'],
    [await write(id => documentBytes(id, other, empty())), 'recordReference'],
    [await write(() => valid(randomUUID())), 'malformed'],
    [await write(id => valid(id).replace('"title": ""', '"title": "", "tags": []')), 'malformed'],
    [await write(id => valid(id) + 'x'.repeat(5 * 1024 * 1024)), 'unsafe']
  ]);
  await writeFile(path.join(directory, 'notes.md'), 'not managed');
  const outside = path.join(root, 'outside.md');
  const linked = randomUUID();
  await writeFile(outside, valid(linked));
  await symlink(outside, file(linked));
  const hard = randomUUID();
  await writeFile(path.join(root, 'hard.md'), valid(hard));
  await link(path.join(root, 'hard.md'), file(hard));
  const before = await tree(directory).catch(() => null);

  const result = await list();
  assert.deepEqual(result.documents.map(item => item.id), [good.id]);
  const kinds = new Map(result.problems.map(item => [path.basename(item.file, '.md'), item.kind]));
  for (const [id, kind] of expected) assert.equal(kinds.get(id), kind, kind);
  assert.equal(kinds.get('notes'), 'malformed');
  assert.equal(kinds.get(linked), 'unsafe');
  assert.equal(kinds.get(hard), 'unsafe');
  if (before) assert.deepEqual(await tree(directory), before);
  // Damaged documents never block records or healthy documents.
  await record('entities', eventFields('Still writable'));
  assert.equal((await store.records(codex)).problems.length, 0);
  await save({ ...empty(), title: 'Still editable' }, good);
});

test('a linked documents directory, foreign scope and oversized text never write', async t => {
  const { root, store, codex, directory, list, save, libraryId } = await library(t);
  const outside = path.join(root, 'elsewhere');
  await mkdir(outside);
  await symlink(outside, directory);
  await assert.rejects(save({ ...empty(), body: 'escape' }), { code: 'unsafe' });
  assert.deepEqual(await readdir(outside), []);
  await unlink(directory);
  await assert.rejects(store.changeDocument(randomUUID(), codex, null, null, empty()), { code: 'conflict' });
  await assert.rejects(save(empty(), undefined, randomUUID()), { code: 'conflict' });
  await assert.rejects(store.changeDocument(libraryId, codex, '../escape', 'a'.repeat(64), empty()), { code: 'malformed' });
  await assert.rejects(save({ ...empty(), body: 'x'.repeat(bodyLimit + 1) }), { code: 'documentTooLarge' });
  await assert.rejects(save({ ...empty(), title: 'two\nlines' }), { code: 'malformed' });
  await assert.rejects(save({ ...empty(), extra: true }), { code: 'malformed' });
  assert.deepEqual((await list()).documents, []);
});

test('associations are manual, scoped, normalized and survive unavailable targets', async t => {
  const { store, codex, other, libraryId, list, save, record, file } = await library(t);
  const sourceId = await store.addSource(await store.load());
  await store.syncBindings(await store.load(), sourceId, [{ id: 'book-one', title: 'One' }, { id: 'book-two', title: 'Two' }]);
  const [first, second] = (await store.load()).bindings.map(item => item.binding.id);
  await store.membership(codex, first, true);
  const event = await record('entities', eventFields('Founding', '0400-01-01'));
  const character = await record('entities', { name: 'Mira', type: 'character', aliases: [], description: '', bookIds: [] });
  const foreign = await record('entities', eventFields('Foreign'), undefined, other);
  const timeline = await record('timelines', { name: 'World', mode: 'manual', entryIds: [], order: '2' });
  const foreignTimeline = await record('timelines', { name: 'Elsewhere', mode: 'manual', entryIds: [], order: '2' },
    undefined, other);

  const plain = await save({ ...empty(), title: 'No associations' });
  await store.membership(codex, second, true);
  assert.deepEqual((await list()).documents[0].bookIds, [], 'adding a book links nothing');

  for (const fields of [
    { bookIds: [randomUUID()] },
    { chronology: [{ kind: 'event', eventId: foreign }] },
    { chronology: [{ kind: 'event', eventId: character }] },
    { chronology: [moment('0400-01-01', [foreignTimeline])] }
  ]) await assert.rejects(save({ ...empty(), ...fields }, plain), { code: 'recordReference' });
  for (const chronology of [
    [moment('0400-02-30')], [period('0401-01-01', '0400-12-31')], [{ kind: 'period', start: { date: '0400-01-01' },
      timelineIds: [] }], [{ kind: 'era', timelineIds: [] }]
  ]) await assert.rejects(save({ ...empty(), chronology }, plain), { code: 'malformed' });

  const linked = await save({ ...empty(), title: 'Linked', bookIds: [second, first, second], chronology: [
    period('0400-01-01', '0400-01-01'), moment('0500-01-01', [timeline]), moment('0300-01-01'), moment('0500-01-01'),
    { kind: 'event', eventId: event }, { kind: 'event', eventId: event }
  ] }, plain);
  assert.deepEqual(linked.bookIds, [first, second].sort());
  assert.deepEqual(linked.chronology, [{ kind: 'event', eventId: event }, moment('0300-01-01'),
    moment('0500-01-01', [timeline]), period('0400-01-01', '0400-01-01')]);

  const bytes = await readFile(file(linked.id));
  const events = (await store.records(codex)).entities.find(item => item.id === event);
  await store.changeRecord(libraryId, 'entities', event, events.revision, null, { codexId: codex });
  const definition = (await store.records(codex)).timelines[0];
  await store.changeRecord(libraryId, 'timelines', timeline, definition.revision, null, { codexId: codex });
  await store.membership(codex, first, false);
  assert.deepEqual(await readFile(file(linked.id)), bytes, 'removing targets rewrites no document');
  const { id, revision, ...fields } = linked;
  const edited = await save({ ...fields, body: 'Saved references remain.' }, { id, revision });
  assert.deepEqual(edited.chronology, linked.chronology);
  assert.deepEqual(edited.bookIds, linked.bookIds);
  // A copy keeps the references its original had; anything else is still checked.
  const references = { bookIds: edited.bookIds, chronology: edited.chronology };
  const copy = (value, carried) => store.changeDocument(libraryId, codex, null, null, value, carried);
  await assert.rejects(copy({ ...fields, title: 'Copy' }), { code: 'recordReference' });
  assert.deepEqual((await copy({ ...fields, title: 'Copy' }, references)).chronology, linked.chronology);
  await assert.rejects(copy({ ...fields, bookIds: [randomUUID()] }, references), { code: 'recordReference' });
  // Removing them is always possible.
  await save({ ...fields, bookIds: [], chronology: [] }, edited);
});

test('Codex deletion keeps documents and records are unchanged by the documents folder', async t => {
  const { store, codex, save, file, record, libraryId } = await library(t);
  await record('entities', eventFields('Before documents'));
  const before = await store.records(codex);
  const document = await save({ ...empty(), body: 'Kept' });
  assert.deepEqual(await store.records(codex), before);
  const bytes = await readFile(file(document.id));
  await store.changeCodex(codex, null);
  assert.deepEqual(await readFile(file(document.id)), bytes);
  await assert.rejects(store.documents(libraryId, codex), { code: 'conflict' });
});

test('dates and periods join the main timeline and only their chosen custom timelines', () => {
  const chosen = randomUUID();
  const eventId = randomUUID();
  const book = randomUUID();
  const documents = [{ id: randomUUID(), title: 'Era', bookIds: [book], chronology: [
    { kind: 'event', eventId }, moment('0400-06-01'), period('0400-06-01', '0401-01-01', [chosen])
  ] }];
  const catalog = { entities: [{ id: eventId, type: 'event', bookIds: [], manuscriptIds: [],
    moment: { date: '0400-06-01', time: '12:00' } }], relationships: [], manuscript: [] };
  const rows = documentEntries(documents);
  assert.equal(rows.length, 2, 'event links add no row of their own');
  assert.equal(eventDocuments(documents).get(eventId)[0], documents[0]);
  const entries = [...timelineEntries(catalog, new Map(), { byId: new Map(), byTarget: new Map() }), ...rows];
  const view = filters => filterTimeline(entries, { bookIds: new Set(), ...filters }).dated;
  assert.deepEqual(view({}).map(entry => entry.periodEnd ? 'period' : entry.kind), ['period', 'event', 'document']);
  assert.deepEqual(view({ bookIds: new Set([book]) }).map(entry => entry.kind), ['document', 'document']);
  assert.equal(view({ kinds: new Set(['event']) }).length, 1);
  for (const type of ['character', 'location', 'object']) {
    const entity = { id: randomUUID(), type, name: 'Era', aliases: [], bookIds: [book] };
    assert.equal(view({ entities: [entity] }).filter(entry => entry.kind === 'document').length, 0, type);
  }
  const custom = projectTimeline({ id: chosen, mode: 'manual', entryIds: [] }, entries, []);
  assert.deepEqual([...custom.membership.keys()], [rows[1]]);
  const entity = { id: randomUUID(), type: 'character', name: 'Era', aliases: [], bookIds: [book] };
  assert.equal(projectTimeline({ id: randomUUID(), mode: 'entity', entityId: entity.id, entryIds: [] },
    entries, [entity]).membership.size, 0, 'entity timelines gain nothing automatically');
  assert.equal(new Set(rows.map(chronologyKey)).size, 2);
  const span = associationSpan(period('0400-06-01', '0400-06-01'));
  assert.equal(span.end - span.start, 24 * 60);
});

test('document view preferences stay local and ignore invalid values', () => {
  const id = randomUUID();
  const view = { selected: id, query: 'bridge', bookFilter: '', mode: 'split', listScroll: 1, editorScroll: 2, previewScroll: 3 };
  const saved = workspacePreferences({ activeView: 'documentation', documentation: view });
  assert.equal(saved.activeView, 'documentation');
  assert.deepEqual(saved.documentation, view);
  assert.equal(workspacePreferences({ documentation: { mode: 'rich', selected: '../x' } }).documentation.mode, 'edit');
});
