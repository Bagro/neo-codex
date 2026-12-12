import assert from 'node:assert/strict';
import test from 'node:test';
import { applyEntityEdits, createSaveQueue, entityFields } from '../src/ui/entity-draft.js';

test('local scalar edits and membership changes preserve unrelated external edits', () => {
  const base = entityFields({
    type: 'object', name: 'Local name', description: 'Original', categoryId: 'original',
    aliases: ['removed locally', 'removed externally'], bookIds: ['original']
  });
  const local = entityFields({
    ...base, description: 'Local description', aliases: ['removed externally', 'added locally'], bookIds: []
  });
  const latest = entityFields({
    ...base, name: 'External name', description: 'External description', categoryId: 'external',
    aliases: ['removed locally', 'added externally'], bookIds: ['original', 'external']
  });
  assert.deepEqual(applyEntityEdits(base, local, latest), {
    type: 'object', name: 'External name', description: 'Local description', categoryId: 'external',
    aliases: ['added externally', 'added locally'], bookIds: ['external']
  });
  assert.equal(applyEntityEdits(base, { ...local, categoryId: '' }, latest).categoryId, undefined);
});

test('queued saves wait for in-flight work and continue after a rejected operation', async () => {
  const queue = createSaveQueue();
  const gate = Promise.withResolvers();
  let active = false;
  const first = queue.run(async () => {
    active = true;
    try {
      await gate.promise;
    } finally {
      active = false;
    }
  });
  const second = queue.run(() => {
    assert.equal(active, false);
    return 'saved';
  });
  await Promise.resolve();
  assert.equal(active, true);
  gate.reject(new Error('failed'));
  await assert.rejects(first, /failed/u);
  assert.equal(await second, 'saved');
  await queue.idle();
});
