import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { coverPlan, issue, readBook, readChapter, readCover, scan } from '../src/main/neo.js';
import { canonical, entry, samePath, separate } from '../src/main/paths.js';
import { bindingBytes, libraryBytes, openStore, replace, snapshot } from '../src/main/store.js';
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
    await assert.rejects(run('inspectCodex', path.join(source, 'nested')), { code: 'overlap' });
    await assert.rejects(run('inspectCodex', root), { code: 'overlap' });
    const overlapLink = path.join(root, 'overlap-link');
    await fs.symlink(source, overlapLink, 'junction');
    await assert.rejects(run('inspectCodex', overlapLink), { code: 'overlap' });
    await assert.rejects(run('configure'), { code: 'conflict' });
    await run('inspectCodex');
    await assert.rejects(run('configure', path.join(root, 'unpicked')), { code: 'conflict' });
    const shelf = await run('configure');
    assert.equal(await fs.readFile(path.join(setup.codex, '.gitattributes'), 'utf8'), '*.json text eol=lf\n*.md text eol=lf\n');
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
  const attributes = path.join(codex, '.gitattributes');
  await fs.writeFile(attributes, '*.md text\n');
  await run('inspectCodex', codex);
  const first = await run('configure');
  assert.equal(await fs.readFile(attributes, 'utf8'), '*.md text\n');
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
  const { sources: candidates } = await other('inspectCodex', codex);
  assert.deepEqual(candidates.map(candidate => candidate.id), [first.active]);
  assert.ok(candidates[0].title);
  assert.deepEqual(await tree(codex), portable);
  await assert.rejects(other('configure'), { code: 'conflict' });
  assert.deepEqual(await tree(codex), portable);
  shelf = await other('configure', first.active);
  assert.deepEqual(await tree(codex), portable);
  assert.equal(shelf.active, first.active);
  assert.deepEqual(shelf.relinkTargets.map(book => book.id), ['book-ny']);
  shelf = await other('relink', bindingId, 'book-ny');
  assert.equal(shelf.books.find(book => book.id === 'book-ny').bindingId, bindingId);
  assert.ok(shelf.books.every(book => book.online));
  await fs.cp(path.join(moved, 'book-ny'), path.join(moved, 'book-night'), { recursive: true });
  shelf = await other('shelf');
  assert.equal(shelf.books.find(book => book.id === 'book-night').bindingId, undefined);
  assert.deepEqual(shelf.bindingProblems, [
    { file: `books/${bindingId}.json`, kind: 'occupied', folderId: 'book-night' }
  ]);
  await assert.rejects(other('bind', 'book-night'), { code: 'bindingOccupied' });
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
  const library = await openStore(codex, () => [source, profile], { legacy: true });
  const sourceId = await library.addSource(await library.load());
  await library.syncBindings(await library.load(), sourceId, (await scan(source)).books);
  const { bindings } = await library.load();
  const discovered = bindings.find(({ binding }) => binding.folderId === 'book-night').binding;
  const bindingId = randomUUID();
  const bookFile = path.join(codex, 'books', bindingId + '.json');
  await fs.unlink(path.join(codex, 'books', discovered.id + '.json'));
  await fs.writeFile(bookFile, JSON.stringify({ ...discovered, id: bindingId }) + '\n');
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
  await fs.rename(path.join(source, 'book-night'), path.join(source, 'book-legacy-relinked'));
  assert.equal((await run('relink', bindingId, 'book-legacy-relinked')).books
    .find(book => book.id === 'book-legacy-relinked').bindingId, bindingId);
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
  await run('inspectCodex');
  await run('configure');
  const reopened = await workspace(profile, documents);
  assert.equal((await reopened('shelf')).books.length, 3);
  await assert.rejects(fs.lstat(path.join(documents, 'NEO Codex Library')), { code: 'ENOENT' });
});

test('nested and linked paths cannot direct Codex writes into an unmapped NEO source', async t => {
  const root = await temp(t);
  const source = await fixture(path.join(root, 'source'));
  const codex = path.join(root, 'codex');
  const before = await tree(source);
  await assert.rejects(openStore(source, () => [source], { legacy: true }), { code: 'overlap' });
  await assert.rejects(openStore(path.join(source, 'nested'), () => [], { legacy: true }), { code: 'overlap' });
  await assert.rejects(openStore(source, () => [], { legacy: true }), { code: 'malformed' });
  const store = await openStore(codex, () => [source], { legacy: true });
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
  const store = await openStore(root, () => [], { legacy: true });
  const file = path.join(root, 'library.json');
  for (const [raw, code] of [[JSON.stringify({ version: 4, id: randomUUID() }), 'newer'], ['{', 'malformed']]) {
    await fs.writeFile(file, raw);
    await assert.rejects(store.load(), { code });
    await assert.rejects(openStore(root, () => [], { legacy: true }), { code });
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
  await run('inspectCodex');
  const before = await run('configure');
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

test('two machines merge independently discovered bindings through Git', async t => {
  const root = await temp(t);
  const git = (dir, ...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=Codex test',
    '-c', 'user.email=codex@example.invalid', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' });
  const shared = path.join(root, 'shared');
  const library = await openStore(shared, () => [], { legacy: true });
  const sourceId = await library.addSource(await library.load());
  git(shared, 'init', '-q', '-b', 'main');
  git(shared, 'add', '.');
  git(shared, 'commit', '-qm', 'Common library before discovery');

  async function discover(name) {
    const machine = path.join(root, name);
    const source = await fixture(path.join(machine, 'NEO Library'));
    const codex = path.join(machine, 'codex');
    const profile = await fs.mkdtemp(path.join(machine, 'profile-'));
    const before = await tree(source);
    git(machine, 'clone', '-q', shared, codex);
    const run = await workspace(profile, machine);
    await run('prepareSource');
    await run('inspectCodex', codex);
    const shelf = await run('configure', sourceId);
    assert.deepEqual(await tree(source), before);
    git(codex, 'add', '.');
    git(codex, 'commit', '-qm', 'Discover on ' + name);
    return { run, codex, shelf };
  }
  const [first, second] = await Promise.all([discover('first'), discover('second')]);
  const ids = first.shelf.books.map(book => book.bindingId);
  assert.ok(ids.every(id => /^[\da-f]{8}-[\da-f]{4}-5/u.test(id)));
  assert.equal(new Set(ids).size, 3);
  assert.deepEqual(second.shelf.books.map(book => book.bindingId), ids);
  git(first.codex, 'fetch', '-q', second.codex, 'main');
  git(first.codex, 'merge', '--no-edit', 'FETCH_HEAD');
  const merged = await first.run('shelf');
  assert.deepEqual(merged.bindingProblems, []);
  assert.deepEqual(merged.books.map(book => book.bindingId), ids);
  assert.equal((await fs.readdir(path.join(first.codex, 'books'))).length, ids.length);
  assert.equal(git(first.codex, 'status', '--porcelain'), '');
});

test('partial binding loads retain readable books, quarantine duplicates and block writes', async t => {
  const root = await temp(t);
  const source = await fixture(path.join(root, 'NEO Library'));
  const run = await workspace(await fs.mkdtemp(path.join(root, 'profile-')), root);
  const { codex } = await run('prepareSource');
  await run('inspectCodex');
  const first = await run('configure');
  const store = await openStore(codex, () => [source], { legacy: true });
  const clean = await store.load();
  const original = clean.bindings.find(({ binding }) => binding.folderId === 'book-night').binding;
  const duplicate = randomUUID();
  const malformed = randomUUID();
  const newer = randomUUID();
  const books = path.join(codex, 'books');
  await fs.writeFile(path.join(books, duplicate + '.json'), bindingBytes({ ...original, id: duplicate }));
  await fs.writeFile(path.join(books, malformed + '.json'), '<<<<<<< HEAD\n');
  await fs.writeFile(path.join(books, newer + '.json'), '{"version":2}');
  await fs.writeFile(path.join(books, 'conflicted copy.json'), 'local copy');
  await fs.cp(path.join(source, 'book-night'), path.join(source, 'book-new'), { recursive: true });
  const damaged = await tree(codex);
  const shelf = await run('shelf');
  assert.equal(shelf.books.length, 4);
  assert.equal(shelf.books.find(book => book.id === 'book-night').bindingId, undefined);
  assert.ok(shelf.books.find(book => book.id === 'book-forest').bindingId);
  assert.equal((await run('book', 'book-night')).title, 'Natt över sjön');
  assert.ok(shelf.books.every(book => !book.canBind));
  assert.deepEqual(shelf.relinkTargets, []);
  assert.deepEqual(shelf.bindingProblems.map(problem => [problem.file, problem.kind]).sort(), [
    [`books/${original.id}.json`, 'duplicate'], [`books/${duplicate}.json`, 'duplicate'],
    [`books/${malformed}.json`, 'malformed'], [`books/${newer}.json`, 'newer'],
    ['books/conflicted copy.json', 'malformed']
  ].sort());
  await assert.rejects(run('bind', 'book-new'), { code: 'bindingBlocked' });
  await assert.rejects(run('relink', first.books.find(book => book.id === 'book-forest').bindingId, 'book-new'),
    { code: 'bindingBlocked' });
  await assert.rejects(store.syncBindings(clean, first.active, [{ id: 'book-new', title: 'New' }]),
    { code: 'bindingBlocked' });
  assert.deepEqual(await tree(codex), damaged);
});

test('new-file publication preserves a competing destination', async t => {
  const root = await temp(t);
  await assert.rejects(replace(root, ['data.json'], null, Buffer.from('new'), {
    link: async (temp, target) => {
      await fs.writeFile(target, 'competing bytes');
      await fs.link(temp, target);
    }
  }), { code: 'conflict' });
  assert.equal(await fs.readFile(path.join(root, 'data.json'), 'utf8'), 'competing bytes');
  assert.deepEqual(await fs.readdir(root), ['data.json']);
});

test('interrupted publication and failed unlink recover only the owned temporary name', async t => {
  const root = await temp(t);
  const bytes = Buffer.from('published bytes');
  const recover = { guard: async () => {} };
  const crash = Object.assign(new Error('interrupted after link'), { code: 'EIO' });
  await assert.rejects(replace(root, ['crash.json'], null, bytes, {
    link: async (temp, target) => {
      await fs.link(temp, target);
      throw crash;
    }
  }), crash);
  assert.equal((await fs.stat(path.join(root, 'crash.json'))).nlink, 2);
  assert.deepEqual(await snapshot(root, ['crash.json'], recover), bytes);

  await replace(root, ['unlink.json'], null, bytes, { unlink: async () => { throw crash; } });
  assert.equal((await fs.stat(path.join(root, 'unlink.json'))).nlink, 2);
  await assert.rejects(snapshot(root, ['unlink.json']), { code: 'unsafe' });
  await assert.rejects(snapshot(root, ['unlink.json'], { guard: async () => { throw crash; } }), crash);
  const extra = path.join(root, 'extra.json');
  await fs.link(path.join(root, 'unlink.json'), extra);
  const before = await fs.readdir(root);
  await assert.rejects(snapshot(root, ['unlink.json'], recover), { code: 'unsafe' });
  assert.deepEqual(await fs.readdir(root), before);
  await fs.unlink(extra);
  assert.deepEqual(await snapshot(root, ['unlink.json'], recover), bytes);

  await fs.link(path.join(root, 'crash.json'), extra);
  await assert.rejects(snapshot(root, ['crash.json'], recover), { code: 'unsafe' });
  assert.deepEqual(await fs.readdir(root), ['crash.json', 'extra.json', 'unlink.json']);
});

test('unsupported hard links are distinct from permissions and leave no setup artifacts', async t => {
  const root = await temp(t);
  const linkFailure = code => async () => { throw Object.assign(new Error(code), { code }); };
  const fresh = path.join(root, 'Codex');
  await assert.rejects(openStore(fresh, () => [], { link: linkFailure('ENOTSUP') }),
    { code: 'hardLinksUnsupported' });
  assert.deepEqual(await fs.readdir(root), []);
  await fs.mkdir(fresh);
  await fs.writeFile(path.join(fresh, '.gitattributes'), 'existing');
  await assert.rejects(openStore(fresh, () => [], { link: linkFailure('EXDEV') }),
    { code: 'hardLinksUnsupported' });
  await assert.rejects(openStore(fresh, () => [], { link: linkFailure('EACCES') }),
    { code: 'EACCES' });
  assert.deepEqual(await fs.readdir(fresh), ['.gitattributes']);
  assert.equal(await fs.readFile(path.join(fresh, '.gitattributes'), 'utf8'), 'existing');
});

test('malformed machine settings require a reset and retain their original bytes', async t => {
  const root = await temp(t);
  const profile = await fs.mkdtemp(path.join(root, 'profile-'));
  const settings = path.join(profile, 'settings.json');
  const original = Buffer.from([0x7b, 0xff]);
  await fs.writeFile(settings, original);
  const run = await workspace(profile, root);
  assert.deepEqual((await run('shelf')).recovery, { file: settings, kind: 'malformed', canReset: true });
  await assert.rejects(run('language', 'sv'), { code: 'settingsRecovery' });
  assert.deepEqual(await fs.readFile(settings), original);
  const { settingsBackup, recovery } = await run('resetSettings');
  assert.equal(recovery, undefined);
  assert.deepEqual(await fs.readFile(settingsBackup), original);
  const relaunched = await (await workspace(profile, root))('shelf');
  assert.equal(relaunched.recovery, undefined);
  assert.equal(relaunched.theme, 'system');
  assert.equal(relaunched.manuscriptAppearance, 'follow');
  await fs.writeFile(settings, '{"version":2}');
  const newer = await workspace(profile, root);
  assert.deepEqual((await newer('shelf')).recovery, { file: settings, kind: 'newer', canReset: false });
  await assert.rejects(newer('resetSettings'), { code: 'conflict' });
  assert.equal(await fs.readFile(settings, 'utf8'), '{"version":2}');
});

test('unsupported NEO book formats have their own error mapping', async t => {
  const root = await fixture(await temp(t));
  const file = path.join(root, 'book-night', 'book.json');
  const metadata = JSON.parse(await fs.readFile(file, 'utf8'));
  for (const fields of [{ format: 'screenplay' }, { kind: 'dedication' }]) {
    await jsonFile(file, { ...metadata, ...fields });
    await assert.rejects(readBook(root, 'book-night'), error => issue(error) === 'unsupported');
    assert.ok(!(await scan(root)).books.some(book => book.id === 'book-night'));
  }
});

test('macOS path checks handle composed and decomposed Swedish names',
  { skip: process.platform !== 'darwin' }, async t => {
    const root = await temp(t);
    const composed = path.join(root, 'Åäö');
    const decomposed = composed.normalize('NFD');
    await fs.mkdir(decomposed);
    await fs.writeFile(path.join(decomposed, 'Sjön.txt'.normalize('NFD')), 'Åsa');
    assert.ok(samePath(composed, decomposed));
    assert.throws(() => separate(composed, path.join(decomposed, 'Codex')), { code: 'overlap' });
    assert.ok(samePath(await canonical(composed), decomposed));
    const { location } = await entry(composed, ['Sjön.txt']);
    assert.equal(await fs.readFile(location, 'utf8'), 'Åsa');
    await assert.rejects(openStore(path.join(decomposed, 'Codex'), () => [composed], { legacy: true }), { code: 'overlap' });
  });

test('new libraries ignore only reserved publication files and keep existing Git configuration', async t => {
  const root = await temp(t);
  const library = path.join(root, 'portable');
  await openStore(library, () => [], { legacy: true });
  const git = (...args) => execFileSync('git', ['-C', library, ...args], { encoding: 'utf8' }).trim();
  git('init', '-q');
  const pending = '.codex-publish-' + 'a'.repeat(64) + '-' + randomUUID() + '.tmp';
  const ignored = [pending];
  for (const dir of ['books', 'entities', 'categories', 'relationships', 'manuscript', 'notes']) {
    await fs.mkdir(path.join(library, dir));
    await fs.writeFile(path.join(library, dir, pending), 'unlinked temporary bytes');
    if (dir !== 'notes') ignored.push(dir + '/' + pending);
  }
  await fs.writeFile(path.join(library, pending), 'unlinked temporary bytes');
  await fs.writeFile(path.join(library, 'entities', 'author.tmp'), 'user file');
  assert.deepEqual(git('check-ignore', '--', ...ignored).split(/\r?\n/u), ignored);
  git('add', '.');
  assert.deepEqual(git('ls-files').split(/\r?\n/u), [
    '.gitattributes', '.gitignore', 'entities/author.tmp', 'library.json', 'notes/' + pending
  ]);
  assert.equal((await (await openStore(library, () => [], { legacy: true })).records()).problems.length, 0);
  for (const file of ignored) {
    assert.equal(await fs.readFile(path.join(library, file), 'utf8'), 'unlinked temporary bytes');
  }

  const custom = path.join(root, 'custom');
  await fs.mkdir(custom);
  const ignore = path.join(custom, '.gitignore');
  await fs.writeFile(ignore, '# My rules\n/custom\n');
  await openStore(custom, () => [], { legacy: true });
  assert.equal(await fs.readFile(ignore, 'utf8'), '# My rules\n/custom\n');
  await fs.unlink(ignore);
  await openStore(custom, () => [], { legacy: true });
  await assert.rejects(fs.lstat(ignore), { code: 'ENOENT' });
});
