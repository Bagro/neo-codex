import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { openStore } from '../src/main/store.js';
import { workspace } from '../src/main/workspace.js';
import { entityMentionMatcher, excerpt, formatChapterLabel, mentionMatcher } from '../src/ui/occurrences.js';
import { fixture, jsonFile, tree } from './fixture.js';

async function temp(t) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'neo-codex-records-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return root;
}

const fields = (name, bookIds = [], type = 'character') => ({
  type, name, aliases: [], description: '', bookIds
});

const write = (store, libraryId, collection, data, record) =>
  store.changeRecord(libraryId, collection, record?.id ?? null, record?.revision ?? null, data);

test('library records retain shared entities, categories and both relationship endpoints across reopen', async t => {
  const root = await temp(t);
  const source = await fixture(path.join(root, 'NEO Library'));
  const otherSource = await fixture(path.join(root, 'Other Library'));
  const before = await Promise.all([tree(source), tree(otherSource)]);
  const profile = await fs.mkdtemp(path.join(root, 'profile-'));
  const run = await workspace(profile, root);
  const { codex } = await run('prepareSource');
  await run('inspectCodex');
  const firstShelf = await run('configure');
  const secondShelf = await run('selectSource', otherSource);
  const initial = await tree(codex);
  const first = firstShelf.books.find(book => book.id === 'book-night').bindingId;
  const second = secondShelf.books.find(book => book.id === 'book-forest').bindingId;
  const libraryId = (await run('records')).libraryId;
  const save = (collection, data, record) =>
    run('changeRecord', libraryId, collection, record?.id ?? null, record?.revision ?? null, data);

  const categoryId = await save('categories', { name: 'Places' });
  const a = await save('entities', { ...fields('Åsa', [first]), aliases: ['Sjökvinnan', 'A.', 'A.'],
    description: 'First line\r\nAndra raden' });
  const b = await save('entities', { ...fields('The Forest', [first], 'object'), categoryId });
  const c = await save('entities', fields('Nils', [first]));
  const d = await save('entities', fields('Bridge', [second], 'object'));
  const edges = await Promise.all([[a, b], [c, a], [b, d]].map(entityIds =>
    save('relationships', { descriptions: { [entityIds[0]]: 'Knows of' }, entityIds })));
  assert.equal(new Set([categoryId, a, b, c, d, ...edges]).size, 8);

  let catalog = await run('records');
  const original = catalog.entities.find(item => item.id === a);
  assert.deepEqual(original.aliases, ['A.', 'Sjökvinnan']);
  assert.equal(original.description, 'First line\nAndra raden');
  await save('entities', { ...fields('Åsa', [second, first, second]), description: 'Shared notes' }, original);
  await assert.rejects(save('entities', fields('Stale edit', [first]), original), { code: 'conflict' });
  await save('categories', { name: 'Locations' }, catalog.categories[0]);
  catalog = await run('records');
  assert.equal(catalog.entities.length, 4);
  const shared = catalog.entities.find(item => item.id === a);
  assert.deepEqual(shared.bookIds, [first, second].sort());
  assert.equal(shared.description, 'Shared notes');
  assert.equal(catalog.entities.find(item => item.id === b).categoryId, catalog.categories[0].id);
  assert.equal(catalog.categories[0].name, 'Locations');
  const from = id => catalog.relationships.filter(edge => edge.entityIds.includes(id))
    .map(edge => edge.entityIds.find(other => other !== id)).sort();
  assert.deepEqual(from(a), [b, c].sort());
  assert.deepEqual(from(b), [a, d].sort());
  assert.deepEqual(from(c), [a]);
  assert.deepEqual(from(d), [b]);
  assert.equal((await fs.readdir(path.join(codex, 'relationships'))).length, 3);

  // The inactive source can be read by stable binding without switching the shelf.
  assert.equal((await run('boundBook', libraryId, first)).title, 'Natt över sjön');
  assert.match((await run('boundChapter', libraryId, first, 'ch-a')).html, /Åsa såg/u);
  assert.equal((await run('shelf')).active, secondShelf.active);
  assert.deepEqual(await Promise.all([tree(source), tree(otherSource)]), before);
  const after = await tree(codex);
  assert.deepEqual(after.filter(([name]) => ['.gitattributes', '.gitignore', 'library.json', 'books'].includes(name)), initial);

  await fs.rename(source, path.join(root, 'offline-source'));
  const reopened = await workspace(profile, root);
  await assert.rejects(reopened('boundBook', libraryId, first), { code: 'ENOENT' });
  catalog = await reopened('records');
  assert.equal(catalog.books.find(item => item.id === first).lastKnownTitle, 'Natt över sjön');
  assert.ok(catalog.entities.find(item => item.id === a).bookIds.includes(first));
  assert.equal(await save('entities', { ...fields('Åsa', [second]), description: 'Shared notes' }, shared), a);
  let current = await reopened('records');
  assert.deepEqual(current.entities.find(item => item.id === a).bookIds, [second]);
  assert.equal(current.relationships.length, 3);

  await save('categories', null, current.categories[0]);
  await save('entities', null, current.entities.find(item => item.id === c));
  current = await reopened('records');
  assert.equal(current.entities.find(item => item.id === b).categoryId, categoryId);
  assert.ok(current.relationships.some(edge => edge.entityIds.includes(c)));
});

test('locations share versioned records, stable book associations and every relationship pairing', async t => {
  const root = await temp(t);
  const source = await fixture(path.join(root, 'NEO Library'));
  const sourceBefore = await tree(source);
  const profile = await fs.mkdtemp(path.join(root, 'profile-'));
  const run = await workspace(profile, root);
  const { codex } = await run('prepareSource');
  await run('inspectCodex');
  const shelf = await run('configure');
  const bookIds = shelf.books.slice(0, 2).map(book => book.bindingId).sort();
  const { libraryId } = await run('records');
  const save = (collection, data, record) =>
    run('changeRecord', libraryId, collection, record?.id ?? null, record?.revision ?? null, data);

  const character = await save('entities', fields('Nils', bookIds));
  const otherCharacter = await save('entities', fields('Åsa'));
  const object = await save('entities', fields('Old Harbour', bookIds, 'object'));
  const otherObject = await save('entities', fields('Ledger', [], 'object'));
  const legacyRelationship = randomUUID();
  await fs.mkdir(path.join(codex, 'relationships'));
  const legacyFile = path.join(codex, 'relationships', legacyRelationship + '.json');
  await jsonFile(legacyFile, { version: 1, id: legacyRelationship, label: 'Remembers', entityIds: [character, object] });
  const legacyBytes = await fs.readFile(legacyFile);
  const legacy = await tree(codex);
  const location = await save('entities', fields('North Harbour', [bookIds[0]], 'location'));
  const otherLocation = await save('entities', fields('Signal Room', [], 'location'));
  const locate = catalog => catalog.entities.find(item => item.id === location);
  const original = locate(await run('records'));
  assert.deepEqual(original.bookIds, [bookIds[0]]);
  const edited = { ...fields('North Harbor', bookIds, 'location'), aliases: ['North Harbour'], description: 'Foggy at dawn.' };
  assert.equal(await save('entities', edited, original), location);
  await assert.rejects(save('entities', { ...edited, categoryId: randomUUID() }), { code: 'malformed' });
  await assert.rejects(save('entities', fields('Old Harbour', bookIds, 'location'),
    (await run('records')).entities.find(item => item.id === object)), { code: 'malformed' });

  const pairs = [[character, otherCharacter], [character, location],
    [location, otherLocation], [location, object], [object, otherObject]];
  const relationships = await Promise.all(pairs.map(entityIds => save('relationships', { descriptions: { [entityIds[0]]: 'Linked' }, entityIds })));
  const reopened = await workspace(profile, root);
  const catalog = await reopened('records');
  assert.deepEqual(catalog.problems, []);
  const { revision, ...saved } = locate(catalog);
  assert.ok(revision);
  assert.deepEqual(saved, { version: 1, id: location, ...edited });
  const bytes = await fs.readFile(path.join(codex, 'entities', location + '.json'), 'utf8');
  assert.deepEqual(JSON.parse(bytes), saved);
  for (const [index, id] of relationships.entries()) {
    assert.deepEqual(catalog.relationships.find(edge => edge.id === id).entityIds, pairs[index].toSorted());
  }
  assert.equal(catalog.entities.find(item => item.id === object).type, 'object');
  const after = await tree(codex);
  for (const [directory, contents] of legacy) {
    const updated = after.find(([name]) => name === directory)[1];
    assert.deepEqual(Array.isArray(contents) ? updated.filter(([name]) => contents.some(([old]) => name === old))
      : updated, contents);
  }
  const legacyEdge = catalog.relationships.find(edge => edge.id === legacyRelationship);
  assert.deepEqual(legacyEdge.entityIds, [character, object].sort());
  assert.deepEqual(legacyEdge.descriptions, { [character]: 'Remembers', [object]: 'Remembers' });
  assert.deepEqual(await fs.readFile(legacyFile), legacyBytes);
  await save('relationships', { entityIds: legacyEdge.entityIds, descriptions: { [object]: 'Remembers' } }, legacyEdge);
  const updated = JSON.parse(await fs.readFile(legacyFile, 'utf8'));
  assert.equal(updated.version, 2);
  assert.deepEqual(updated.descriptions, { [object]: 'Remembers' });
  assert.deepEqual(await tree(source), sourceBefore);
});

test('record diagnostics isolate Git conflicts, malformed and newer files and duplicate IDs', async t => {
  const root = await temp(t);
  const source = await fixture(path.join(root, 'NEO Library'));
  const run = await workspace(await fs.mkdtemp(path.join(root, 'profile-')), root);
  const { codex } = await run('prepareSource');
  await run('inspectCodex');
  const shelf = await run('configure');
  const bindingId = shelf.books[0].bindingId;
  const store = await openStore(codex, () => [source]);
  const { libraryId } = await store.records();
  const intact = await write(store, libraryId, 'entities', fields('Healthy', [bindingId]));
  const dup = await write(store, libraryId, 'categories', { name: 'Duplicate ID' });
  await fs.mkdir(path.join(codex, 'relationships'));
  const candidate = path.join(codex, 'entities', dup + '.json');
  await jsonFile(candidate, { version: 1, id: dup, ...fields('Also duplicate') });
  const advanced = randomUUID();
  await jsonFile(path.join(codex, 'relationships', advanced + '.json'), { version: 3, id: advanced });
  const malformed = randomUUID();
  await fs.writeFile(path.join(codex, 'entities', malformed + '.json'), '{');
  const conflicted = randomUUID();
  await fs.writeFile(path.join(codex, 'relationships', conflicted + '.json'), '<<<<<<< HEAD\n{}\n=======\n{}\n>>>>>>> test\n');
  const associated = randomUUID();
  const categoryId = randomUUID();
  const dangling = await write(store, libraryId, 'entities', fields('Historian', [], 'object'));
  const danglingPath = path.join(codex, 'entities', dangling + '.json');
  await jsonFile(danglingPath, { version: 1, id: dangling, ...fields('Historian', [associated], 'object'), categoryId });
  const before = await tree(codex);
  const loaded = await store.records();
  assert.deepEqual(loaded.entities.map(item => item.id).sort(), [intact, dangling].sort());
  assert.deepEqual(loaded.categories, []);
  assert.deepEqual(loaded.relationships, []);
  assert.deepEqual(loaded.problems.map(({ kind }) => kind).sort(),
    ['malformed', 'newer', 'recordConflict', 'recordDuplicate', 'recordDuplicate']);
  assert.deepEqual((await run('shelf')).books, shelf.books);
  assert.deepEqual(await tree(codex), before);

  const record = loaded.entities.find(item => item.id === dangling);
  await assert.rejects(write(store, libraryId, 'entities',
    { ...fields('Historian', [associated, randomUUID()], 'object'), categoryId }, record), { code: 'recordReference' });
  await assert.rejects(write(store, libraryId, '../entities', fields('Invalid')), { code: 'malformed' });
  await assert.rejects(write(store, randomUUID(), 'entities', fields('Invalid')), { code: 'conflict' });
  await write(store, libraryId, 'entities', { ...fields('Archivist', [associated], 'object'), categoryId }, record);
  const after = await store.records();
  assert.deepEqual(after.problems, loaded.problems);
  assert.deepEqual(after.entities.find(item => item.id === dangling).bookIds, [associated]);
  assert.equal(after.entities.find(item => item.id === dangling).categoryId, categoryId);
  assert.deepEqual((await tree(codex)).filter(([name]) => name !== 'entities'),
    before.filter(([name]) => name !== 'entities'));
  await fs.rename(path.join(codex, 'books'), path.join(codex, 'books-offline'));
  assert.ok((await store.records()).entities.find(item => item.id === intact).bookIds.includes(bindingId));
  if (process.platform !== 'win32') {
    const sourceBefore = await tree(source);
    await fs.rename(path.join(codex, 'categories'), path.join(codex, 'categories-offline'));
    await fs.symlink(source, path.join(codex, 'categories'), 'dir');
    const outside = await store.records();
    assert.ok(outside.problems.some(item => item.file === 'categories' && item.kind === 'unsafe'));
    assert.ok(outside.entities.some(item => item.id === intact));
    await assert.rejects(write(store, libraryId, 'categories', { name: 'Unsafe' }), { code: 'unsafe' });
    assert.deepEqual(await tree(source), sourceBefore);
  }
});

test('deterministic records survive independent device edits and a real Git merge', async t => {
  const root = await temp(t);
  const git = (dir, ...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=Codex test',
    '-c', 'user.email=codex@example.invalid', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' });
  const base = path.join(root, 'base');
  const store = await openStore(base, () => []);
  const { libraryId } = await store.records();
  const a = await write(store, libraryId, 'entities', { ...fields('Åsa'), aliases: ['Z', 'A', 'Z'] });
  const category = await write(store, libraryId, 'categories', { name: 'Location' });
  const b = await write(store, libraryId, 'entities', { ...fields('Forest', [], 'object'), categoryId: category });
  const original = await store.records();
  const entityFile = (dir, id) => path.join(dir, 'entities', id + '.json');
  const originalBytes = await fs.readFile(entityFile(base, a), 'utf8');
  assert.equal(originalBytes, JSON.stringify({
    version: 1, id: a, type: 'character', name: 'Åsa', aliases: ['A', 'Z'], description: '', bookIds: []
  }, null, 2) + '\n');
  git(base, 'init', '-q', '-b', 'main');
  git(base, 'add', '.');
  git(base, 'commit', '-qm', 'Common library');

  const patch = async (device, id, fields) => {
    const directory = path.join(root, device);
    git(root, 'clone', '-q', base, directory);
    const local = await openStore(directory, () => []);
    await write(local, libraryId, 'entities', fields, original.entities.find(item => item.id === id));
    assert.deepEqual(git(directory, 'diff', '--name-only').trim(), 'entities/' + id + '.json');
    git(directory, 'add', '.');
    git(directory, 'commit', '-qm', 'Edit on ' + device);
    return directory;
  };
  const first = await patch('first', a, { ...fields('Åsa'), aliases: ['Z', 'A'], description: 'En detalj' });
  const second = await patch('second', b, { ...fields('Forest', [], 'object'), categoryId: category, description: 'An old forest' });
  git(first, 'fetch', '-q', second, 'main');
  git(first, 'merge', '--no-edit', 'FETCH_HEAD');
  const merged = await (await openStore(first, () => [])).records();
  assert.deepEqual(merged.problems, []);
  assert.equal(merged.entities.find(item => item.id === a).description, 'En detalj');
  assert.equal(merged.entities.find(item => item.id === b).description, 'An old forest');
  assert.equal(git(first, 'status', '--porcelain'), '');
});

test('Unicode-aware mentions handle Swedish, English, aliases, word boundaries and overlap', () => {
  const text = 'Åsa, A\u030asa, Asa, Åsas och ÅSA ÖBERG. Ms. Lake saw LAKE. Lakewood, lake_side and 🐈Lake!';
  const match = mentionMatcher(['Åsa', 'Åsa Öberg', 'Lake', 'Ms. Lake']);
  const hits = match(text);
  assert.deepEqual(hits.map(({ start, end }) => text.slice(start, end)),
    ['Åsa', 'A\u030asa', 'Åsas', 'ÅSA ÖBERG', 'Ms. Lake', 'LAKE', 'Lake']);
  assert.equal(excerpt(text, hits[1], 6).match, 'A\u030asa');
  assert.deepEqual(mentionMatcher(['A+B', 'Nils'])('A+B Nils’ note. Nils2.'), [
    { start: 0, end: 3 }, { start: 4, end: 9 }
  ]);
});

const spans = (match, text) => match(text).map(({ start, end }) => text.slice(start, end));

test('characters derive first names and match genitives and possessives without surname inference', () => {
  const entity = { ...fields('Bengt Johansson'), aliases: ['Zero Cool'] };
  const text = "Bengt Johansson, Bengt, Zero Cool, Johanssons, Bengts, Bengt Johanssons, Zero Cools, " +
    "Bengt's, Bengt Johansson’s, Zero Cool’s, Bengtsson, Bengt'side, Zero Coolsville, Johansson.";
  assert.deepEqual(spans(entityMentionMatcher(entity), text), [
    'Bengt Johansson', 'Bengt', 'Zero Cool', 'Bengts', 'Bengt Johanssons', 'Zero Cools',
    "Bengt's", 'Bengt Johansson’s', 'Zero Cool’s'
  ]);
  assert.deepEqual(entity.aliases, ['Zero Cool']);
  assert.deepEqual(spans(entityMentionMatcher({ ...entity, aliases: ['Johansson'] }),
    'Johansson Bengt Johansson Johanssons Johansson’s'), ['Johansson', 'Bengt Johansson', 'Johanssons', 'Johansson’s']);
});

test('shared, single-word and Unicode character names respect word boundaries', () => {
  const text = 'A\u030asa, ÅSA\u00a0ÖBERG, Åsa Lind, Åsa2, Åsa_lind, xÅsa, Asa, Åsaström, 🐈Åsas.';
  const expected = ['A\u030asa', 'ÅSA\u00a0ÖBERG', 'Åsa', 'Åsas'];
  assert.deepEqual(spans(entityMentionMatcher(fields('Åsa Öberg')), text), expected);
  assert.deepEqual(spans(entityMentionMatcher(fields('Åsa Lind')), text), ['A\u030asa', 'ÅSA', 'Åsa Lind', 'Åsas']);
  assert.deepEqual(spans(entityMentionMatcher(fields('Åsa')), text), ['A\u030asa', 'ÅSA', 'Åsa', 'Åsas']);
  assert.deepEqual(spans(entityMentionMatcher(fields('Nils')), "Nils and Nils' and Nils’s. Nilsson, Nilss."),
    ['Nils', "Nils'", 'Nils’s']);
});

test('overlapping mentions prefer the longest span including matches starting inside an alias', () => {
  assert.deepEqual(spans(mentionMatcher(['Bengt', 'Bengt Johansson', 'Mr. Bengt']),
    'Mr. Bengt Johansson met Bengt.'), ['Bengt Johansson', 'Bengt']);
});

test('location and object mentions use whole names and explicit aliases', () => {
  const text = "North Harbour, North Harbours, North Harbour's, North, Harbour, North Harbourmaster, Docks.";
  const entity = { ...fields('North Harbour', [], 'location'), aliases: ['Docks'] };
  const expected = ['North Harbour', 'North Harbours', "North Harbour's", 'Docks'];
  assert.deepEqual(spans(entityMentionMatcher(entity), text), expected);
  assert.deepEqual(spans(entityMentionMatcher({ ...entity, type: 'object' }), text), expected);
});

test('chapter labels avoid redundant numbering while preserving meaningful titles', async () => {
  const catalogs = {
    en: JSON.parse(await fs.readFile(new URL('../src/ui/locales/en.json', import.meta.url), 'utf8')),
    sv: JSON.parse(await fs.readFile(new URL('../src/ui/locales/sv.json', import.meta.url), 'utf8'))
  };
  const label = (item, language) => {
    const t = (key, args = {}) => catalogs[language][key].replace(/\{(\w+)\}/g, (_, k) => args[k] ?? '');
    return formatChapterLabel(item, { t, catalogs, language });
  };
  assert.equal(label({ kind: 'chapter', number: 1, title: '1' }, 'sv'), 'Kapitel 1');
  assert.equal(label({ kind: 'chapter', number: 1, title: '1' }, 'en'), 'Chapter 1');
  assert.equal(label({ kind: 'chapter', number: 1, title: 'Kapitel 1' }, 'sv'), 'Kapitel 1');
  assert.equal(label({ kind: 'chapter', number: 1, title: 'Kapitel 1' }, 'en'), 'Chapter 1');
  assert.equal(label({ kind: 'chapter', number: 1, title: 'Kapitel 1: Gryning' }, 'sv'), 'Kapitel 1: Gryning');
  assert.equal(label({ kind: 'chapter', number: 1, title: '1. Morgon' }, 'sv'), 'Kapitel 1 · Morgon');
  assert.equal(label({ kind: 'chapter', number: 1, title: 'Ängen' }, 'en'), 'Chapter 1 · Ängen');
  assert.equal(label({ kind: 'chapter', number: 1, title: '1984' }, 'en'), 'Chapter 1 · 1984');
  assert.equal(label({ kind: 'chapter', number: 2, title: '1' }, 'en'), 'Chapter 2 · 1');
  assert.equal(label({ kind: 'part', number: 2, title: '2' }, 'sv'), 'Del 2');
  assert.equal(label({ kind: 'prologue', number: null, title: 'Prolog' }, 'sv'), 'Prolog');
  assert.equal(label({ kind: 'unnumbered', number: null, title: 'Interlude' }, 'en'), 'Interlude');
});

test('only automatically derived first names require an initial uppercase Unicode letter', () => {
  for (const [name, lowercase] of [['Will Turner', 'will'], ['Bo Ek', 'bo'], ['Mark Twain', 'mark']]) {
    const first = name.split(' ')[0];
    const full = name.toLowerCase();
    const text = `${lowercase}, ${first}, ${full}, ${first}s, ${first}’s, ${lowercase}'s.`;
    assert.deepEqual(spans(entityMentionMatcher(fields(name)), text),
      [first, full, first + 's', first + '’s']);
    assert.deepEqual(spans(entityMentionMatcher({ ...fields(name), aliases: [first] }), text),
      [lowercase, first, full, first + 's', first + '’s', lowercase + "'s"]);
  }
  assert.deepEqual(spans(entityMentionMatcher(fields('Åsa Öberg')),
    'a\u030asa, A\u030asas, A\u030asa’s, åsa öberg'), ['A\u030asas', 'A\u030asa’s', 'åsa öberg']);
  assert.deepEqual(spans(entityMentionMatcher(fields('Anna-Lisa Berg')),
    'Anna-Lisa, anna-lisa, Anna, anna-lisa berg'), ['Anna-Lisa', 'anna-lisa berg']);
  assert.deepEqual(spans(entityMentionMatcher(fields('Anna Berg')), 'Anna-Lisa, anna-lisa'), ['Anna']);
  assert.deepEqual(spans(entityMentionMatcher(fields('Åsa')), 'åsa, åsas, åsa’s'), ['åsa', 'åsas', 'åsa’s']);
});
