import assert from 'node:assert/strict';

export async function checkPreferences({ scenario, evaluate, until, click, clickAria, run }) {
  const panel = ".codex-panel:not([hidden])";
  const selected = name => until(
    `document.querySelector('${panel} .entity-list-item[aria-current=true]')?.textContent === ${JSON.stringify(name)}`);
  const query = value => until(`document.querySelector('${panel} .sidebar-search')?.value === ${JSON.stringify(value)}`);
  const search = value => evaluate(`(() => {
    const input = document.querySelector('.sidebar-search');
    input.value = ${JSON.stringify(value)};
    input.dispatchEvent(new Event('input'));
  })()`);
  const scroll = `['.entity-list', '.codex-detail-scroll']`;
  const scrollAt = (list, detail) => until(`${scroll}.map(x => document.querySelector(x)?.scrollTop).join() === '${list},${detail}'`);
  const filter = (kind, id) => `[data-story-focus="filter-option:${kind}:${id}"]`;
  const checked = selector => evaluate(`document.querySelector(${JSON.stringify(selector)})?.checked`);
  const press = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const open = async name => {
    await clickAria(name);
    await until(`document.querySelector('.codex-book-title')?.textContent === ${JSON.stringify(name)}`);
  };

  await open('First workspace');
  const data = await run('records');
  const keeper = data.entities.find(entity => entity.name === 'Keeper 01');
  const other = data.entities.find(entity => entity.name === 'Keeper 02');
  const event = filter('kinds', 'event');
  const scene = filter('kinds', 'scene');
  const character = filter('character', other.id);
  if (scenario === 'preferences-invalid') {
    await click('Characters');
    await query('Keeper');
    await until("document.querySelector('.detail-empty') && !document.querySelector('.entity-list-item[aria-current=true]')");
    await click('Timeline');
    assert.deepEqual(await Promise.all([event, scene, character].map(checked)), [false, false, true]);
    assert.equal(await evaluate('document.querySelectorAll(\'[data-story-filter=character] input:checked\').length'), 1);
    return;
  }

  if (scenario === 'preferences-returning') {
    await until("document.querySelector('#codex-tab-timeline[aria-selected=true]') && document.querySelector('.story-filters')");
    assert.deepEqual(await Promise.all([event, scene, character].map(checked)), [true, true, true]);
    await click('Characters');
    await selected('Keeper 01');
    assert.equal(await evaluate("document.activeElement !== document.querySelector('.entry-name-input')"), true);
    await query('Keeper');
    await scrollAt(90, 145);
    await click('Timeline');
    await click('Reset filters');
    assert.deepEqual(await Promise.all([event, scene, character].map(checked)), [false, false, false]);
    await until("document.querySelector('.story-panel').textContent.includes('Standalone event')");
    await click('Characters');
    await selected('Keeper 01');
    assert.equal(await evaluate("document.activeElement !== document.querySelector('.entry-name-input')"), true);
    await query('Keeper');
    await scrollAt(90, 145);
    // Keep an invalid-option case for the next launch.
    await click('Timeline');
    await press('[data-story-filter="character"] summary');
    await press(filter('character', keeper.id));
    await press(character);
    await run('preferences');
    return;
  }

  await click('Keeper 01');
  await search('Keeper');
  await evaluate(`requestAnimationFrame(() => ${scroll}.forEach((value, i) => {
    document.querySelector(value).scrollTop = [90, 145][i];
  }))`);
  await scrollAt(90, 145);
  await click('Locations');
  await click('Harbour');
  await search('Har');
  await click('Characters');
  await selected('Keeper 01');
  await query('Keeper');
  await scrollAt(90, 145);
  await click('Timeline');
  await until("document.querySelector('.story-panel').textContent.includes('Standalone event')");
  await press('[data-story-filter="kinds"] summary');
  await press(event);
  await press(scene);
  assert.deepEqual(await Promise.all([event, scene].map(checked)), [true, true]);
  await press('[data-story-filter="character"] summary');
  await press(character);
  await until("!document.querySelector('.story-panel').textContent.includes('Standalone event')");

  await click('⇤ Bookshelf');
  await open('Second workspace');
  await query('');
  await until("document.querySelector('.detail-empty')");
  await click('Second keeper');
  await search('Second');
  await click('Timeline');
  assert.equal(await checked(event), false);
  assert.equal(await checked(scene), false);
  await click('⇤ Bookshelf');

  await open('First workspace');
  await until("document.querySelector('#codex-tab-timeline[aria-selected=true]') && document.querySelector('.story-filters')");
  assert.deepEqual(await Promise.all([event, scene, character].map(checked)), [true, true, true]);
  await click('Locations');
  await selected('Harbour');
  await query('Har');
  await click('Characters');
  await selected('Keeper 01');
  await query('Keeper');
  await scrollAt(90, 145);
  await click('Timeline');
  await run('preferences');
}
