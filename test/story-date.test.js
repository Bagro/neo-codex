import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { ageAt, characterAgeAt, isStoryDate, isStoryMoment, sceneMoment } from '../src/ui/story-date.js';
import { indexReferences, indexScenes, persistentSceneTarget, resolveReference } from '../src/ui/manuscript-references.js';

test('civil Gregorian dates validate leap years and optional minute-precision times', () => {
  for (const date of ['0001-01-01', '1600-02-29', '2000-02-29', '2024-02-29']) assert.ok(isStoryDate(date));
  for (const date of ['0000-01-01', '1900-02-29', '2100-02-29', '2026-04-31', '2026-00-01', '2026-1-01']) {
    assert.equal(isStoryDate(date), false);
  }
  assert.ok(isStoryMoment({ date: '1889-07-14' }));
  assert.ok(isStoryMoment({ date: '1889-07-14', time: '00:00' }));
  for (const time of ['24:00', '12:60', '9:30', '12:30Z', '12:30:01']) {
    assert.ok(!isStoryMoment({ date: '1889-07-14', time }));
  }
  assert.ok(!isStoryMoment({ time: '09:00' }));
});

test('story dates render the same civil day and wall-clock time in other timezones', () => {
  const url = new URL('../src/ui/story-date.js', import.meta.url).href;
  const script = `import { displayMoment, ageAt } from ${JSON.stringify(url)};
    const moment = displayMoment({ date: '2024-03-10', time: '02:30' }, 'en');
    const age = ageAt('2000-02-29', '2024-03-10');
    process.stdout.write(moment + '\\n' + age + '\\n');`;
  const run = TZ => execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, TZ }, encoding: 'utf8'
  });
  assert.equal(run('America/Los_Angeles'), run('Pacific/Kiritimati'));
  assert.equal(run('UTC'), 'Mar 10, 2024 · 02:30\n24\n');
});

test('scene inheritance carries the chapter date alone and explicit values override it', () => {
  const chapter = { date: '2025-03-01', time: '16:00' };
  const scene = { date: '2024-03-01' };
  assert.deepEqual(sceneMoment(undefined, chapter), { moment: { date: chapter.date }, inherited: true });
  assert.deepEqual(sceneMoment(undefined, chapter, '13:00'),
    { moment: { date: chapter.date, time: '13:00' }, inherited: true });
  assert.deepEqual(sceneMoment(undefined, undefined, '13:00'), {});
  assert.deepEqual(sceneMoment(scene, chapter), { moment: scene, inherited: false });
  assert.deepEqual(sceneMoment(undefined, undefined), {});
});

test('scene references survive moves and reordering only with unique evidence', () => {
  const target = { bookId: 'book', chapterId: 'old', scene: { sectionId: 'outline' } };
  const fallback = { ...target, scene: { fingerprint: 'hash' } };
  const scene = { sectionIds: ['outline'], fingerprint: 'edited', position: 2 };
  const unoutlined = { sectionIds: [], fingerprint: 'hash', position: 0 };
  const replacement = { sectionIds: [], fingerprint: 'different', position: 0 };
  const old = { chapter: { id: 'old' }, scenes: [replacement] };
  const moved = { chapter: { id: 'new' }, scenes: [unoutlined, scene] };
  const index = indexScenes({ bookId: 'book', chapters: [moved, old] });
  assert.equal(resolveReference(target, index).scene, scene);
  assert.equal(resolveReference(fallback, index).scene, unoutlined);
  assert.equal(resolveReference({ ...target, scene: undefined }, index).chapter, old);
  assert.equal(resolveReference(target, { ...index, incomplete: true }).status, 'unavailable');
  assert.equal(resolveReference(target, indexScenes({ ...index, chapters: [old] })).status, 'missing');
  assert.equal(resolveReference(fallback, indexScenes({ ...index, chapters: [old] })).status, 'missing');
  old.scenes.push(scene, unoutlined);
  indexScenes(index);
  assert.equal(resolveReference(target, index).status, 'ambiguous');
  assert.equal(resolveReference(fallback, index).status, 'ambiguous');
  const records = [{ id: 'first', target: { ...target, scene: undefined } },
    { id: 'other', target: { ...target, scene: undefined } }];
  assert.equal(indexReferences(records, new Map([['book', index]])).byId.get('first').status, 'ambiguous');
});

test('completed years handle birthdays, common years and dates before birth', () => {
  assert.equal(ageAt('2000-02-29', '2000-02-28'), null);
  assert.equal(ageAt('2000-02-29', '2001-02-28'), 0);
  assert.equal(ageAt('2000-02-29', '2001-03-01'), 1);
  assert.equal(ageAt('2000-02-29', '2004-02-28'), 3);
  assert.equal(ageAt('2000-02-29', '2004-02-29'), 4);
  assert.equal(ageAt('2000-02-29', '2050-06-21'), 50);
  assert.equal(ageAt('1900-07-04', '1934-07-03'), 33);
  assert.equal(ageAt('1900-07-04', '1934-07-04'), 34);
  assert.equal(ageAt(undefined, '1934-07-04'), null);
});

test('fingerprint promotion requires a unique match and a unique persistent ID in the recorded chapter', () => {
  const record = { id: 'existing', target: { bookId: 'book', chapterId: 'chapter', scene: { fingerprint: 'hash' } } };
  const scene = { sectionIds: ['outline'], fingerprint: 'hash' };
  const current = { chapter: { id: 'chapter' }, scenes: [scene] };
  const other = { chapter: { id: 'other' }, scenes: [] };
  const index = { bookId: 'book', chapters: [current, other] };
  const promote = (records = [record]) => {
    indexScenes(index);
    const state = indexReferences(records, new Map([['book', index]]));
    return persistentSceneTarget(record, state.byId.get(record.id), index);
  };
  const target = promote();
  assert.deepEqual(target, { ...record.target, scene: { sectionId: 'outline' } });
  assert.equal(promote([record, { id: 'already linked', target }]), undefined);
  other.scenes = [{ sectionIds: ['outline'], fingerprint: 'different' }];
  assert.equal(promote(), undefined);
  other.scenes = [{ sectionIds: [], fingerprint: 'hash' }];
  assert.equal(promote(), undefined);
  other.scenes = [];
  index.incomplete = true;
  assert.equal(promote(), undefined);
  index.incomplete = false;
  current.scenes = [];
  assert.equal(promote(), undefined);
  other.scenes = [scene];
  assert.equal(promote(), undefined);
  scene.fingerprint = 'edited';
  indexScenes(index);
  assert.equal(resolveReference(record.target, index).status, 'missing');
  assert.equal(resolveReference(target, index).scene, scene);
});

test('the age tool distinguishes missing birth dates, dates before birth and completed years', () => {
  const birth = '2000-02-29';
  for (const [date, expected] of [
    ['2000-02-28', { status: 'beforeBirth' }],
    ['2000-02-29', { status: 'known', age: 0 }],
    ['2001-02-28', { status: 'known', age: 0 }],
    ['2001-03-01', { status: 'known', age: 1 }],
    ['2004-02-29', { status: 'known', age: 4 }],
    ['2004-03-01', { status: 'known', age: 4 }]
  ]) assert.deepEqual(characterAgeAt(birth, date), expected);
  assert.deepEqual(characterAgeAt(undefined, '2004-03-01'), { status: 'unknown' });
});
