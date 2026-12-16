import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { codexBytes, codexData, libraryBytes } from '../src/main/codices.js';
import { openStore } from '../src/main/store.js';
import { workspace } from '../src/main/workspace.js';
import { fixture, tree } from './fixture.js';

const revision = bytes => createHash('sha256').update(bytes).digest('hex');

test('codex language metadata stays backward compatible, deterministic and revision-checked', async t => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'neo-settings-codex-')));
  t.after(() => fs.rm(root, { force: true, recursive: true }));
  const portable = path.join(root, 'NEO Codex Library');
  const store = await openStore(portable, () => []);

  // Legacy-compatible Codex without stored language.
  const legacyId = await store.changeCodex(null, 'Legacy Story');
  const svId = await store.changeCodex(null, 'Svensk Kodex', { language: 'sv' });
  const initial = await store.loadMetadata();
  assert.equal(initial.data.codices[legacyId].language, undefined);
  assert.equal(initial.data.codices[svId].language, 'sv');
  assert.deepEqual(Object.keys(initial.data.codices[svId]), ['name', 'language']);
  assert.ok(!initial.metadata.includes('\r'));

  // Preserves language across rename and rejects stale revisions.
  const rev1 = revision(initial.codexMetadata[svId]);
  await store.changeCodex(svId, 'Bytt Namn', { expected: rev1 });
  const afterRename = await store.loadMetadata();
  assert.deepEqual(afterRename.data.codices[svId], { name: 'Bytt Namn', language: 'sv' });

  await assert.rejects(
    store.changeCodex(svId, 'Stale Rename', { expected: rev1 }),
    { code: 'conflict' }
  );
  assert.deepEqual((await store.loadMetadata()).codexMetadata, afterRename.codexMetadata);

  // Updates language alone while preserving name, and rejects invalid inputs.
  const rev2 = revision(afterRename.codexMetadata[legacyId]);
  await store.changeCodex(legacyId, undefined, { language: 'en', expected: rev2 });
  const afterLang = await store.loadMetadata();
  assert.deepEqual(afterLang.data.codices[legacyId], { name: 'Legacy Story', language: 'en' });

  await assert.rejects(store.changeCodex(legacyId, undefined, { language: 'fr' }), { code: 'malformed' });
  await assert.rejects(store.changeCodex(legacyId, 'Valid', { expected: 'not-a-hash' }), { code: 'malformed' });
  await assert.rejects(store.changeCodex(legacyId, null, { language: 'sv' }), { code: 'malformed' });

  const badRaw = codexBytes(legacyId, { name: 'Legacy Story', language: 'de' });
  assert.throws(() => codexData(badRaw, legacyId), { code: 'malformed' });
  assert.deepEqual(codexBytes(legacyId, afterLang.data.codices[legacyId]), afterLang.codexMetadata[legacyId]);
  assert.deepEqual(libraryBytes(afterLang.data), afterLang.metadata);
});

test('system theme default, explicit theme preservation, source summaries and cover isolation', async t => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'neo-settings-ws-')));
  t.after(() => fs.rm(root, { force: true, recursive: true }));
  const documents = path.join(root, 'Documents');
  const profile = path.join(root, 'profile');
  const sourceA = path.join(root, 'My First NEO Library');
  const sourceB = path.join(root, 'Second NEO');
  await fs.mkdir(documents);
  await fs.mkdir(profile);
  await fixture(sourceA);
  await fixture(sourceB);
  const sourceABefore = await tree(sourceA);
  const sourceBBefore = await tree(sourceB);

  const run = await workspace(profile, documents, { standalone: true });
  // Fresh profile defaults to System theme and Follow application theme manuscript appearance.
  const initialShelf = await run('shelf');
  assert.equal(initialShelf.theme, 'system');
  assert.equal(initialShelf.manuscriptAppearance, 'follow');

  await run('setupDefault');
  const freshRestart = await workspace(profile, documents, { standalone: true });
  assert.equal((await freshRestart('shelf')).theme, 'system');
  assert.equal((await freshRestart('shelf')).manuscriptAppearance, 'follow');
  const codexA = await run('changeCodex', null, 'Codex A', { language: 'en' });
  const codexB = await run('changeCodex', null, 'Codex B', { language: 'sv' });
  await run('theme', 'system');
  await run('manuscriptAppearance', 'paper');
  await run('language', 'sv');

  // Persist explicit 'system' and 'paper' preferences rather than resolved values.
  const savedSettings = JSON.parse(await fs.readFile(path.join(profile, 'settings.json'), 'utf8'));
  assert.equal(savedSettings.theme, 'system');
  assert.equal(savedSettings.manuscriptAppearance, 'paper');
  assert.equal(savedSettings.language, 'sv');

  // Changing application theme never overwrites manuscript appearance, and vice versa.
  await run('theme', 'light');
  assert.equal((await run('shelf')).manuscriptAppearance, 'paper');
  await run('manuscriptAppearance', 'follow');
  assert.equal((await run('shelf')).theme, 'light');
  await assert.rejects(run('theme', 'paper'), { code: 'malformed' });
  await assert.rejects(run('theme', 'night'), { code: 'malformed' });
  await assert.rejects(run('manuscriptAppearance', 'dark'), { code: 'malformed' });

  // Connect source A, bind a book, and verify meaningful metadata in overview().
  await run('openStory', codexA);
  await run('selectSource', sourceA);
  await run('availableBooks');
  await run('addBook', 'book-night');
  await run('closeStory');
  const shelfA = await run('shelf');
  assert.equal(shelfA.codexLocation, path.join(documents, 'NEO Codex Library'));
  assert.equal(shelfA.sources.length, 1);
  assert.equal(shelfA.sources[0].mapped, true);
  assert.equal(shelfA.sources[0].folderName, 'My First NEO Library');
  assert.equal(shelfA.sources[0].location, sourceA);
  assert.equal(shelfA.sources[0].bookCount, 1);
  assert.ok(shelfA.sources[0].sampleTitles.includes('Natt över sjön'));

  // Connect source B and switch back via activate().
  const sourceAId = shelfA.sources[0].id;
  const afterB = await run('selectSource', sourceB);
  assert.equal(afterB.sources.length, 2);
  const sourceBId = afterB.sources.find(s => s.id !== sourceAId).id;
  assert.equal(afterB.active, sourceBId);
  const reactivated = await run('activate', sourceAId);
  assert.equal(reactivated.active, sourceAId);
  assert.equal(reactivated.stories.find(s => s.id === codexA).language, 'en');
  assert.equal(reactivated.stories.find(s => s.id === codexB).language, 'sv');

  // Cover access inside an open Codex is allowed for the active Codex and isolated from other Codices.
  const opened = await run('openStory', codexA);
  assert.equal(opened.codex.language, 'en');
  const webp = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');
  const coverRes = await run('changeImage', opened.libraryId, codexA, null, opened.revision, 'import', () => webp);
  assert.ok(coverRes.cover.imageId);
  const loadedCover = await run('managedImage', opened.libraryId, codexA, null, coverRes.cover.imageId);
  assert.deepEqual(loadedCover, webp);
  await assert.rejects(
    run('changeImage', opened.libraryId, codexB, null, coverRes.revision, 'import', () => webp),
    { code: 'conflict' }
  );
  await assert.rejects(
    run('managedImage', opened.libraryId, codexB, null, coverRes.cover.imageId),
    { code: 'conflict' }
  );

  // Failed chooseCodex preserves current library and open Codex.
  const nonempty = path.join(root, 'nonempty');
  await fs.mkdir(nonempty);
  await fs.writeFile(path.join(nonempty, 'note.txt'), 'keep');
  await assert.rejects(run('chooseCodex', nonempty), { code: 'nonempty' });
  assert.equal((await run('shelf')).codexLocation, path.join(documents, 'NEO Codex Library'));

  // Reopen profile with explicit 'dark' and 'paper' preferences preserved.
  await run('theme', 'dark');
  await run('manuscriptAppearance', 'paper');
  const reopened = await workspace(profile, documents, { standalone: true });
  const reopenedShelf = await reopened('shelf');
  assert.equal(reopenedShelf.theme, 'dark');
  assert.equal(reopenedShelf.manuscriptAppearance, 'paper');
  assert.equal(reopenedShelf.language, 'sv');
  assert.equal(reopenedShelf.sources.length, 2);

  // Unmapped source from another machine still surfaces sampleTitles from bindings.
  const secondProfile = path.join(root, 'second-profile');
  await fs.mkdir(secondProfile);
  const secondRun = await workspace(secondProfile, documents, { standalone: true });
  await secondRun('chooseCodex', path.join(documents, 'NEO Codex Library'));
  const remoteShelf = await secondRun('shelf');
  assert.equal(remoteShelf.theme, 'system');
  assert.equal(remoteShelf.manuscriptAppearance, 'follow');
  assert.equal(remoteShelf.sources.length, 2);
  const remoteSourceA = remoteShelf.sources.find(s => s.id === sourceAId);
  assert.ok(remoteSourceA);
  assert.equal(remoteSourceA.mapped, false);
  assert.equal(remoteSourceA.location, undefined);
  assert.equal(remoteSourceA.bookCount, 1);
  assert.ok(remoteSourceA.sampleTitles.includes('Natt över sjön'));

  assert.deepEqual(await tree(sourceA), sourceABefore);
  assert.deepEqual(await tree(sourceB), sourceBBefore);
});

test('legacy theme preferences map cleanly and stay independent of Codex metadata', async t => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'neo-legacy-theme-')));
  t.after(() => fs.rm(root, { force: true, recursive: true }));
  const documents = path.join(root, 'Documents');
  await fs.mkdir(documents);

  for (const [legacyTheme, expectedTheme, expectedManuscript, prefManuscript] of [
    ['system', 'system', 'follow', undefined],
    ['paper', 'dark', 'paper', 'paper'],
    ['night', 'dark', 'follow', 'follow'],
    ['light', 'light', 'follow', undefined]
  ]) {
    const profile = path.join(root, 'profile-' + legacyTheme);
    await fs.mkdir(profile);
    await fs.writeFile(
      path.join(profile, 'settings.json'),
      JSON.stringify({ version: 1, theme: legacyTheme, paths: {} }, null, 2) + '\n'
    );
    const run = await workspace(profile, documents, { standalone: true });
    const shelfState = await run('shelf');
    assert.equal(shelfState.theme, expectedTheme);
    assert.equal(shelfState.manuscriptAppearance, expectedManuscript);
    assert.deepEqual(await run('preferences'), {
      language: undefined,
      theme: expectedTheme,
      manuscriptAppearance: prefManuscript
    });
    await run('language', 'en');
    const restarted = await workspace(profile, documents, { standalone: true });
    assert.equal((await restarted('shelf')).theme, expectedTheme);
    assert.equal((await restarted('shelf')).manuscriptAppearance, expectedManuscript);
  }

  // Switching application theme on a migrated Paper profile keeps Manuscript appearance as Paper.
  const paperProfile = path.join(root, 'profile-paper');
  const paperRun = await workspace(paperProfile, documents, { standalone: true });
  await paperRun('theme', 'light');
  await paperRun('language', 'sv');
  const reloaded = await workspace(paperProfile, documents, { standalone: true });
  assert.deepEqual(await reloaded('preferences'), {
    language: 'sv',
    theme: 'light',
    manuscriptAppearance: 'paper'
  });
});

test('existing settings without appearance preferences retain Dark and Paper across restarts', async t => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'neo-unset-theme-')));
  t.after(() => fs.rm(root, { force: true, recursive: true }));
  const profile = path.join(root, 'profile');
  await fs.mkdir(profile);
  const file = path.join(profile, 'settings.json');
  const original = JSON.stringify({ version: 1, language: 'sv', paths: {} });
  await fs.writeFile(file, original);

  const expected = { language: 'sv', theme: 'dark', manuscriptAppearance: 'paper' };
  for (let launch = 0; launch < 2; launch++) {
    const run = await workspace(profile, root, { standalone: true });
    assert.deepEqual(await run('preferences'), expected);
    assert.equal(await fs.readFile(file, 'utf8'), original);
  }
  const run = await workspace(profile, root, { standalone: true });
  await run('setupDefault');
  const saved = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.equal(saved.theme, 'dark');
  assert.equal(saved.manuscriptAppearance, 'paper');
  const restarted = await workspace(profile, root, { standalone: true });
  assert.deepEqual(await restarted('preferences'), expected);
});

test('current appearance preferences retain their meaning when a setting is omitted', async t => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'neo-current-theme-')));
  t.after(() => fs.rm(root, { force: true, recursive: true }));
  const profile = path.join(root, 'profile');
  await fs.mkdir(profile);
  const file = path.join(profile, 'settings.json');
  for (const [stored, theme, manuscript] of [
    [{ manuscriptAppearance: 'paper' }, 'system', 'paper'],
    [{ manuscriptAppearance: 'follow' }, 'system', 'follow'],
    [{ theme: 'dark', manuscriptAppearance: 'follow' }, 'dark', 'follow'],
    [{ theme: 'light', manuscriptAppearance: 'paper' }, 'light', 'paper']
  ]) {
    await fs.writeFile(file, JSON.stringify({ version: 1, ...stored }));
    const run = await workspace(profile, root, { standalone: true });
    for (const session of [run, await workspace(profile, root, { standalone: true })]) {
      const state = await session('shelf');
      assert.equal(state.theme, theme);
      assert.equal(state.manuscriptAppearance, manuscript);
    }
  }
});
