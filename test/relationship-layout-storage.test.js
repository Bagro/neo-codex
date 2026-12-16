import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { openStore } from '../src/main/store.js';

test('portable relationship layout uses scoped, revisioned positions and resets without editing authored records', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'neo-overview-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = path.join(directory, 'library');
  const open = options => openStore(root, () => [], options);
  const store = await open();
  const libraryId = (await store.load()).data.id;
  const codexId = await store.changeCodex(null, 'Synthetic atlas');
  const other = await store.changeCodex(null, 'Separate atlas');
  const fields = { type: 'character', name: 'Surveyor', aliases: [], description: '', bookIds: [] };
  const add = id => store.changeRecord(libraryId, 'entities', null, null, fields, { codexId: id });
  const one = await add(codexId);
  const two = await add(codexId);
  const foreign = await add(other);
  const file = path.join(root, 'codices', codexId, 'relationship-layout.json');
  const read = target => target.relationshipLayout(libraryId, codexId);
  const move = (target, revision, id, x, y) => target.changeRelationshipLayout(libraryId, codexId, revision, { id, x, y });
  const bytes = () => readFile(file, 'utf8');
  assert.deepEqual(await read(store), { revision: null, positions: {} });
  await store.changeRelationshipLayout(libraryId, codexId, null, null);
  await assert.rejects(bytes, { code: 'ENOENT' });
  await assert.rejects(move(store, null, foreign, 2, 4), { code: 'recordReference' });
  await assert.rejects(move(store, null, one, 300000, 4), { code: 'malformed' });

  const failure = await open({ link: async () => { throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }); } });
  await assert.rejects(move(failure, null, one, -6, 8), { code: 'ENOSPC' });
  assert.deepEqual((await readdir(path.dirname(file))).sort(), ['codex.json', 'entities']);

  const first = await move(store, null, two, -10.234, 44);
  const reopened = await open();
  assert.deepEqual(await read(reopened), first);
  await assert.rejects(move(reopened, null, one, 1, 2), { code: 'conflict' });
  const next = await move(reopened, first.revision, one, 1, 2);
  assert.deepEqual(next.positions, { [one]: { x: 1, y: 2 }, [two]: { x: -10.2, y: 44 } });
  assert.deepEqual(Object.keys(JSON.parse(await bytes()).positions), [one, two].sort());
  assert.deepEqual(await move(reopened, next.revision, one, 1, 2), next);
  assert.deepEqual((await store.records(other)).relationshipLayout, { revision: null, positions: {} });

  const before = await store.records(codexId);
  const removed = before.entities.find(record => record.id === two);
  await store.changeRecord(libraryId, 'entities', two, removed.revision, null, { codexId });
  await assert.rejects(move(store, next.revision, two, 1, 2), { code: 'recordReference' });
  assert.deepEqual(await read(store), next);
  await assert.rejects(store.changeRelationshipLayout(libraryId, codexId, first.revision, null), { code: 'conflict' });
  assert.deepEqual((await store.changeRelationshipLayout(libraryId, codexId, next.revision, null)).positions, {});
  assert.deepEqual((await store.records(codexId)).entities, before.entities.filter(entity => entity.id !== two));
  assert.deepEqual((await store.records(codexId)).relationships, before.relationships);

  await writeFile(file, JSON.stringify({ version: 1, positions: { [one]: { x: 8, y: -3, id: foreign, w: 0 } } }));
  assert.deepEqual((await read(store)).positions, { [one]: { x: 8, y: -3 } });
  await writeFile(file, '{');
  assert.equal((await store.records(codexId)).relationshipLayout.error, 'malformed');
  await assert.rejects(move(store, null, one, 1, 2), { code: 'malformed' });
  assert.equal(await bytes(), '{');
  const newer = JSON.stringify({ version: 2, positions: {} });
  await writeFile(file, newer);
  assert.equal((await store.records(codexId)).relationshipLayout.error, 'newer');
  await assert.rejects(move(store, null, one, 1, 2), { code: 'newer' });
  await assert.rejects(store.changeRelationshipLayout(libraryId, codexId, null, null), { code: 'newer' });
  assert.equal(await bytes(), newer);
  if (process.platform !== 'win32') {
    await rm(file);
    const external = path.join(directory, 'external.json');
    await writeFile(external, 'untouched');
    await symlink(external, file);
    assert.equal((await store.records(codexId)).relationshipLayout.error, 'unsafe');
    await assert.rejects(move(store, null, one, 1, 2), { code: 'unsafe' });
    assert.equal(await readFile(external, 'utf8'), 'untouched');
  }
});
