import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { coverPlan, issue, readBook, readChapter, readCover, scan } from '../src/main/neo.js';
import { bindingBytes, libraryBytes, openStore, replace } from '../src/main/store.js';
import { workspace } from '../src/main/workspace.js';
import { fixture, jsonFile, tree } from './fixture.js';

async function temp(t) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'neo-codex-test-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return root;
}

test('discovery and portable bindings leave a read-only NEO tree unchanged', async t => {
  const root = await temp(t);
  const source = await fixture(path.join(root, 'custom-NEO'));
  const profile = await fs.mkdtemp(path.join(root, 'profile-'));
  const before = await tree(source, true);
  await fs.chmod(source, 0o500);
  // Restore permissions before the fixture is removed.
  try {
    const run = await workspace(profile, root);
    assert.deepEqual((await run('shelf')).books, []);
    const setup = await run('prepareSource', source);
    assert.deepEqual(setup, { source, codex: path.join(root, 'NEO Codex Library') });
    assert.deepEqual(await fs.readdir(profile), []);
    await assert.rejects(fs.lstat(setup.codex), { code: 'ENOENT' });
    await assert.rejects(run('configure', path.join(source, 'nested')), { code: 'overlap' });
    await assert.rejects(run('configure', root), { code: 'overlap' });
    const overlapLink = path.join(root, 'overlap-link');
    await fs.symlink(source, overlapLink, 'junction');
    await assert.rejects(run('configure', overlapLink), { code: 'overlap' });
    const shelf = await run('configure', setup.codex);
    assert.deepEqual(shelf.shelves, [
      { name: 'Sjöar', bookIds: ['book-night'] },
      { name: 'Forest', bookIds: ['book-forest'] },
      { name: 'Empty shelf', bookIds: [] }
    ]);
    assert.deepEqual(shelf.books.map(book => book.id), ['book-night', 'book-forest', 'book-unshelved']);
    assert.ok(shelf.books.every(book => book.bindingId && book.online));
    const book = await run('book', 'book-night');
    assert.deepEqual(book.chapters.map(({ kind, number }) => [kind, number]), [
      ['prologue', null], ['chapter', 1], ['part', 1], ['chapter', 1], ['epilogue', null]
    ]);
    assert.deepEqual((await run('chapter', 'book-night', 'ch-a')).sections, ['sec-one']);
    assert.equal((await run('chapter', 'book-night', 'ch-b')).html, '');
    await assert.rejects(run('chapter', 'book-night', 'ch-unused'), { code: 'ENOENT' });
    assert.equal((await run('cover', 'book-night')).mode, 'painted');
    assert.equal((await run('cover', 'book-forest')).mode, 'image');
    assert.equal((await run('cover', 'book-unshelved')).seed, 17);
    await run('language', 'sv');
    const reopened = await workspace(profile, root);
    assert.equal((await reopened('shelf')).language, 'sv');
    const portable = await fs.readFile(path.join(root, 'NEO Codex Library', 'library.json'), 'utf8');
    assert.ok(portable.includes(shelf.active));
    assert.ok(!portable.includes(root));
    const paths = JSON.parse(await fs.readFile(path.join(profile, 'settings.json'), 'utf8')).paths;
    assert.equal(paths[shelf.active], source);
    assert.deepEqual(await tree(source), before);
  } finally {
    await fs.chmod(source, 0o700);
    await tree(source, false);
  }
});

test('moved root, second machine and explicit folder relink retain identities and last-known title', async t => {
  const root = await temp(t);
  const source = await fixture(path.join(root, 'old'));
  const profile = await fs.mkdtemp(path.join(root, 'profile-'));
  const run = await workspace(profile, root);
  await run('prepareSource', source);
  const codex = path.join(root, 'portable');
  await fs.mkdir(codex);
  const first = await run('configure', codex);
  const bindingId = first.books[0].bindingId;
  const moved = path.join(root, 'moved');
  await fs.rename(source, moved);
  let shelf = await run('shelf');
  assert.equal(shelf.books.find(book => book.bindingId === bindingId).title, 'Natt över sjön');
  assert.ok(shelf.books.every(book => !book.online));
  const other = await workspace(await fs.mkdtemp(path.join(root, 'other-')), root);
  assert.equal((await other('shelf')).active, null);
  await fs.rename(path.join(moved, 'book-night'), path.join(moved, 'book-ny'));
  await other('prepareSource', moved);
  const portable = await tree(codex);
  const candidates = await other('inspectCodex', codex);
  assert.deepEqual(candidates.map(candidate => candidate.id), [first.active]);
  assert.ok(candidates[0].title);
  assert.deepEqual(await tree(codex), portable);
  await assert.rejects(other('configure', codex), { code: 'conflict' });
  assert.deepEqual(await tree(codex), portable);
  shelf = await other('configure', codex, first.active);
  assert.deepEqual(await tree(codex), portable);
  assert.equal(shelf.active, first.active);
  assert.deepEqual(shelf.relinkTargets.map(book => book.id), ['book-ny']);
  shelf = await other('relink', bindingId, 'book-ny');
  assert.equal(shelf.books.find(book => book.id === 'book-ny').bindingId, bindingId);
  assert.ok(shelf.books.every(book => book.online));
});

test('copied metadata retains independent folder identity and malformed entries stay distinguishable', async t => {
  const root = await fixture(await temp(t));
  await fs.mkdir(path.join(root, 'book-partial'));
  await fs.writeFile(path.join(root, 'book-partial', 'book.json'), '{');
  await fs.mkdir(path.join(root, 'book-missing'));
  const shelf = await scan(root);
  assert.deepEqual(shelf.warnings, [
    { id: 'book-missing', kind: 'missing' }, { id: 'book-partial', kind: 'malformed' }
  ]);
  await jsonFile(path.join(root, 'library.json'), {
    shelves: [
      { name: 'Second name first', bookIds: ['book-forest', 'book-night', 'book-deleted'] },
      { name: 'First name second', bookIds: ['book-unshelved'] }
    ]
  });
  const reorganized = await scan(root);
  assert.deepEqual(reorganized.shelves, [
    { name: 'Second name first', bookIds: ['book-forest', 'book-night'] },
    { name: 'First name second', bookIds: ['book-unshelved'] }
  ]);
  assert.equal((await readBook(root, 'book-forest')).id, 'book-forest');
  await assert.rejects(readChapter(root, 'book-night', 'ch-z'), { code: 'ENOENT' });
  assert.equal(issue(Object.assign(new Error(), { code: 'EACCES' })), 'unreadable');
  await fs.writeFile(path.join(root, 'book-forest', 'cover-1.png'), '<svg></svg>');
  assert.deepEqual(await readCover(root, 'book-forest'), { mode: 'title', issue: 'malformed' });
  assert.deepEqual(coverPlan({ coverMode: 'abstract', coverImage: 'cover.png' }, 'book-a'),
    { mode: 'abstract', seed: 'book-a' });
});

test('saved version-one configuration opens a custom Codex Library and preserves authored bytes', async t => {
  const root = await temp(t);
  const documents = path.join(root, 'Documents');
  await fs.mkdir(documents);
  const source = await fixture(path.join(root, 'Custom', 'Source'));
  const codex = path.join(root, 'Custom', 'Saved Codex');
  const profile = await fs.mkdtemp(path.join(root, 'profile-'));
  const library = await openStore(codex, () => [source, profile]);
  const sourceId = await library.addSource(await library.load());
  await library.syncBindings(await library.load(), sourceId, (await scan(source)).books);
  const { bindings } = await library.load();
  const bindingId = bindings.find(({ binding }) => binding.folderId === 'book-night').binding.id;
  const bookFile = path.join(codex, 'books', bindingId + '.json');
  const book = JSON.parse(await fs.readFile(bookFile, 'utf8'));
  await fs.writeFile(bookFile, JSON.stringify(book) + '\n');
  await fs.writeFile(path.join(codex, 'Notes.md'), 'Author’s notes\n');
  const settings = { version: 1, codex, active: sourceId, language: 'sv', paths: { [sourceId]: source } };
  await jsonFile(path.join(profile, 'settings.json'), settings);
  const before = await tree(codex);
  const run = await workspace(profile, documents);
  const bookshelf = await run('shelf');
  assert.equal(bookshelf.active, sourceId);
  assert.equal(bookshelf.language, 'sv');
  assert.equal(bookshelf.books.find(item => item.id === 'book-night').bindingId, bindingId);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(profile, 'settings.json'), 'utf8')), settings);
  assert.deepEqual(await tree(codex), before);
  await assert.rejects(fs.lstat(path.join(documents, 'NEO Codex Library')), { code: 'ENOENT' });
  await assert.rejects(fs.lstat(path.join(path.dirname(source), 'NEO Codex Library')), { code: 'ENOENT' });
});

test('sibling default follows a custom source outside Documents', async t => {
  const root = await temp(t);
  const documents = path.join(root, 'Documents');
  await fs.mkdir(documents);
  const source = await fixture(path.join(root, 'Elsewhere', 'Drafts'));
  const profile = await fs.mkdtemp(path.join(root, 'profile-'));
  const run = await workspace(profile, documents);
  assert.equal((await run('shelf')).defaultSource, undefined);
  const setup = await run('prepareSource', source);
  assert.equal(setup.codex, path.join(root, 'Elsewhere', 'NEO Codex Library'));
  await run('configure', setup.codex);
  const reopened = await workspace(profile, documents);
  assert.equal((await reopened('shelf')).books.length, 3);
  await assert.rejects(fs.lstat(path.join(documents, 'NEO Codex Library')), { code: 'ENOENT' });
});

test('nested and linked paths cannot direct Codex writes into an unmapped NEO source', async t => {
  const root = await temp(t);
  const source = await fixture(path.join(root, 'source'));
  const codex = path.join(root, 'codex');
  const before = await tree(source);
  await assert.rejects(openStore(source, () => [source]), { code: 'overlap' });
  await assert.rejects(openStore(path.join(source, 'nested'), () => []), { code: 'overlap' });
  await assert.rejects(openStore(source, () => []), { code: 'malformed' });
  const store = await openStore(codex, () => [source]);
  const sourceId = await store.addSource(await store.load());
  const state = await store.load();
  await fs.symlink(source, path.join(codex, 'books'), 'junction');
  await assert.rejects(store.syncBindings(state, sourceId, [{ id: 'book-x', title: 'Should fail' }]),
    { code: 'unsafe' });
  await assert.rejects(store.load(), { code: 'unsafe' });
  assert.deepEqual(await tree(source), before);
});

test('portable serialization has fixed order and preserves Swedish text with LF bytes', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  const other = '00000000-0000-4000-8000-000000000002';
  assert.equal(libraryBytes({ sources: [other, id], id }).toString(),
    `{\n  "version": 1,\n  "id": "${id}",\n  "sources": [\n    "${id}",\n    "${other}"\n  ]\n}\n`);
  assert.equal(bindingBytes({ lastKnownTitle: 'Åäö', folderId: 'book-a', sourceId: other, id }).toString(),
    `{\n  "version": 1,\n  "id": "${id}",\n  "sourceId": "${other}",\n  "folderId": "book-a",\n  "lastKnownTitle": "Åäö"\n}\n`);
});

test('Windows sharing retries are bounded, preserve the old file, and detect intervening edits', async t => {
  const root = await temp(t);
  const name = ['data.json'];
  const file = path.join(root, name[0]);
  const old = Buffer.from('old');
  const updated = Buffer.from('updated');
  await fs.writeFile(file, old);
  const waits = [];
  const busy = () => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }); };
  await assert.rejects(replace(root, name, old, updated, {
    platform: 'win32', rename: busy, wait: ms => waits.push(ms)
  }), { code: 'EBUSY' });
  assert.deepEqual(waits, [50, 100, 200]);
  assert.deepEqual(await fs.readFile(file), old);
  assert.deepEqual(await fs.readdir(root), name);

  let attempts = 0;
  await replace(root, name, old, updated, {
    platform: 'win32', wait: () => {}, rename: (a, b) => ++attempts === 1 ? busy() : fs.rename(a, b)
  });
  assert.equal(attempts, 2);
  assert.deepEqual(await fs.readFile(file), updated);
  await assert.rejects(replace(root, name, updated, old, {
    platform: 'win32', rename: busy, wait: () => fs.writeFile(file, 'external')
  }), { code: 'conflict' });
  assert.equal(await fs.readFile(file, 'utf8'), 'external');
  assert.deepEqual(await fs.readdir(root), name);
});

test('newer or malformed Codex files are retained byte-for-byte', async t => {
  const root = await temp(t);
  const store = await openStore(root, () => []);
  const file = path.join(root, 'library.json');
  for (const [raw, code] of [[JSON.stringify({ version: 2, id: randomUUID() }), 'newer'], ['{', 'malformed']]) {
    await fs.writeFile(file, raw);
    await assert.rejects(store.load(), { code });
    await assert.rejects(openStore(root, () => []), { code });
    assert.equal(await fs.readFile(file, 'utf8'), raw);
  }
});

test('English and Swedish catalogs have the same keys and interpolation fields', async () => {
  const load = language => fs.readFile(new URL(`../src/ui/locales/${language}.json`, import.meta.url), 'utf8')
    .then(JSON.parse);
  const [en, sv] = await Promise.all(['en', 'sv'].map(load));
  assert.deepEqual(Object.keys(en).sort(), Object.keys(sv).sort());
  for (const key of Object.keys(en)) {
    assert.ok(sv[key].trim());
    assert.deepEqual(en[key].match(/\{\w+\}/g)?.sort(), sv[key].match(/\{\w+\}/g)?.sort(), key);
  }
});

test('a configured Codex Library is never recreated implicitly after a move', async t => {
  const root = await temp(t);
  const source = await fixture(path.join(root, 'NEO Library'));
  const run = await workspace(await fs.mkdtemp(path.join(root, 'profile-')), root);
  const setup = await run('prepareSource');
  const codex = setup.codex;
  const before = await run('configure', codex);
  const moved = path.join(root, 'moved');
  await fs.rename(codex, moved);
  await assert.rejects(run('shelf'), { code: 'ENOENT' });
  await assert.rejects(run('selectSource', source), { code: 'ENOENT' });
  await assert.rejects(fs.lstat(codex), { code: 'ENOENT' });
  const after = await run('chooseCodex', moved);
  assert.deepEqual(after.books, before.books);
});

test('missing chapters recover after a source save and linked chapters are skipped', async t => {
  const root = await fixture(await temp(t));
  const folder = path.join(root, 'book-night', 'chapters');
  const chapter = path.join(folder, 'ch-a.html');
  const staged = path.join(folder, 'saved-aside.html');
  await fs.rename(chapter, staged);
  await assert.rejects(readChapter(root, 'book-night', 'ch-a'), { code: 'ENOENT' });
  if (process.platform === 'darwin') {
    const standIn = path.join(folder, '.ch-a.html.icloud');
    await fs.writeFile(standIn, '');
    await assert.rejects(readChapter(root, 'book-night', 'ch-a'), { code: 'unavailable' });
    await fs.unlink(standIn);
  }
  if (process.platform !== 'win32') {
    await fs.symlink(staged, chapter, 'file');
    await assert.rejects(readChapter(root, 'book-night', 'ch-a'), { code: 'unsafe' });
    await fs.unlink(chapter);
  }
  await fs.rename(staged, chapter);
  assert.match((await readChapter(root, 'book-night', 'ch-a')).html, /Åsa såg/u);
});
