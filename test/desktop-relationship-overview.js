import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pressPointer } from './desktop-pointer.js';
import { measureRelationshipOverview } from './desktop-relationship-overview-measure.js';

export async function checkRelationshipOverview({ scenario, evaluate, until, click, clickAria, menu, setTheme, setLanguage, setAppLanguage, run, window, resize }) {
  await resize(1060, 760);
  const panel = "document.querySelector('.relationship-overview')";
  const viewport = panel + ".querySelector('.relationship-map-viewport')";
  const scene = panel + ".querySelector('.relationship-map-scene')";
  const cards = panel + ".querySelectorAll('.relationship-map-card')";
  const graphButton = name => `[...${cards}].find(el => el.querySelector('button')?.firstChild.textContent === ${JSON.stringify(name)}).querySelector('button')`;
  const geometry = () => evaluate(`[...${scene}.children].map(el =>
    [el.style.left, el.style.top, el.getAttribute('viewBox'), el.dataset.entityId, el.dataset.relationshipId])`);
  const query = value => evaluate(`(() => {
    const input = ${panel}.querySelector('input[type=search]');
    input.focus(); input.value = ${JSON.stringify(value)}; input.dispatchEvent(new Event('input'));
  })()`);
  const check = (scope, label) => evaluate(`[...${panel}.querySelectorAll(${JSON.stringify(scope)} + ' label')]
    .find(el => el.textContent === ${JSON.stringify(label)}).querySelector('input').click()`);
  const command = (method, params) => window.webContents.debugger.sendCommand(method, params);
  const key = async (key, windowsVirtualKeyCode) => {
    const event = { key, code: key, windowsVirtualKeyCode };
    await command('Input.dispatchKeyEvent', {
      ...event, type: 'keyDown', ...(key === 'Enter' ? { text: '\r' } : {})
    });
    await command('Input.dispatchKeyEvent', { ...event, type: 'keyUp' });
  };
  const capture = async file => {
    const directory = process.env.NEO_CODEX_TEST_SCREENSHOTS;
    if (!directory) return;
    await mkdir(directory, { recursive: true });
    await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    await writeFile(path.join(directory, file), (await window.webContents.capturePage()).toPNG());
  };
  const inspectSelection = () => evaluate(`[...${cards}].find(el => el.classList.contains('is-selected'))
    ?.querySelector('button').firstChild.textContent`);

  await clickAria('Copper Inlet');
  await until("document.querySelector('.codex-tab:not(:disabled)')");
  if (scenario.endsWith('returning')) {
    await until(panel);
    assert.deepEqual(await evaluate(`[...${panel}.querySelectorAll('.story-filter-choices input[type=checkbox]')]
      .filter(el => el.checked).map(el => el.parentElement.textContent)`), ['Characters', 'Events']);
    assert.equal(await evaluate(`${scene}.classList.contains('hide-edge-labels')`), true);
    assert.equal(await evaluate(`[...${cards}].some(el => el.textContent.includes('Solitary entry'))`), true);
    assert.equal(await inspectSelection(), undefined);
    await click('⇤ Bookshelf');
    await clickAria('Empty story');
    await click('Relationships');
    await until(`${panel}?.querySelector('.overview-empty')?.textContent.includes('Add entities')`);
    assert.equal(await evaluate(`${cards}.length`), 0);
    assert.equal(await evaluate(`[...${panel}.querySelectorAll('.story-filter-choices input[type=checkbox]')]
      .filter(el => el.checked).length`), 4);
    return;
  }

  await command('Emulation.setFocusEmulationEnabled', { enabled: true });
  await click('Ivo');
  assert.equal((await run('records')).books.length, 2);
  await evaluate(`(() => {
    const input = document.querySelector('.entry-name-input');
    input.value = ''; input.dispatchEvent(new Event('input'));
  })()`);
  await click('Relationships');
  await until("document.querySelector('.modal-backdrop .btn-danger')");
  await click('Cancel');
  await until("!document.querySelector('.modal-backdrop')");
  assert.equal(await evaluate("document.querySelector('.entry-name-input').value"), '');
  await click('Relationships');
  await until("document.querySelector('.modal-backdrop .btn-danger')");
  await evaluate("document.querySelector('.modal-backdrop .btn-danger').click()");
  await until(panel);

  const pointer = selector => pressPointer(evaluate, command, '.relationship-overview ' + selector);
  await pointer('.story-filter summary');
  await until(`${panel}.querySelector('.story-filter[open]')`);
  await pointer('.story-filter label:last-child span');
  await until(`${panel}.querySelector('.story-filter[open] label:last-child input:not(:checked)')`);
  await pointer('.story-filter label:last-child span');
  await until(`${panel}.querySelector('.story-filter[open] label:last-child input:checked')`);
  await key('Escape', 27);
  await until(`!${panel}.querySelector('.story-filter[open]')`);
  assert.equal(await evaluate(`document.activeElement === ${panel}.querySelector('summary')`), true);
  await pointer('.story-filter summary');
  await pressPointer(evaluate, command, '.codex-book-title');
  await until(`!${panel}.querySelector('.story-filter[open]')`);

  assert.deepEqual(await evaluate("[...document.querySelectorAll('.codex-tab')].slice(3, 6).map(el => el.textContent)"),
    ['Events', 'Relationships', 'Timeline']);
  assert.equal(await evaluate(`${cards}.length`), 10);
  assert.equal(await evaluate(`${scene}.querySelectorAll('path').length`), 11);
  assert.doesNotMatch(await evaluate(panel + '.textContent'), /Outside this story|Solitary entry/u);
  const ids = await evaluate(`[...${cards}].map(card => [card.querySelector('.relationship-map-name').firstChild.textContent, card.dataset.entityId])`);
  const byName = new Map(ids);
  assert.deepEqual(await evaluate(`[...${scene}.querySelectorAll('.relationship-map-edge-label')]
    .filter(label => ['Mentor', 'Rival'].includes(label.textContent))
    .map(label => [label.textContent, label.dataset.endpointId]).sort()`),
    [['Mentor', byName.get('Mira')], ['Rival', byName.get('Ivo')]]);

  const endpointGap = await evaluate(`(() => {
    const label = [...${scene}.querySelectorAll('.relationship-map-edge-label')]
      .find(el => el.textContent === 'Last sighting');
    const card = [...${cards}].find(el => el.dataset.entityId === label.dataset.endpointId).getBoundingClientRect();
    const box = label.getBoundingClientRect();
    return Math.hypot(Math.max(0, box.left - card.right, card.left - box.right),
      Math.max(0, box.top - card.bottom, card.top - box.bottom)) / Number(${scene}.style.zoom);
  })()`);
  assert.ok(endpointGap >= 8 && endpointGap <= 12, `overview endpoint gap: ${endpointGap}`);

  const inspectAX = async () => {
    const { root } = await command('DOM.getDocument');
    const { nodeId } = await command('DOM.querySelector', { nodeId: root.nodeId,
      selector: `.relationship-overview [data-entity-id="${byName.get('Ivo')}"] button` });
    const { nodes: [item] } = await command('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
    return item.description.value;
  };
  assert.match(await inspectAX(), /Ivo describes Mira as “Mentor”\./u);
  assert.match(await inspectAX(), /Mira describes Ivo as “Rival”\./u);
  assert.match(await inspectAX(), /Relationship without a description/u);
  await capture('overview-paper.png');

  const baseline = await geometry();
  await evaluate(graphButton('Ivo') + '.click()');
  assert.equal(await inspectSelection(), 'Ivo');
  assert.ok(await evaluate(`${cards}.length > ${scene}.querySelectorAll('.relationship-map-card:not(.is-muted)').length`));
  assert.equal(await evaluate(`${scene}.querySelectorAll('path.is-incident').length`), 5);
  await click('Clear selection');
  assert.equal(await inspectSelection(), undefined);
  assert.deepEqual(await geometry(), baseline);
  await check('.overview-filters', 'Show descriptions');
  assert.equal(await evaluate(`getComputedStyle(${scene}.querySelector('.relationship-map-edge-label')).visibility`), 'hidden');
  assert.deepEqual(await geometry(), baseline);
  assert.match(await inspectAX(), /“Mentor”/u);
  await check('.overview-filters', 'Show descriptions');

  await query('never matches');
  assert.match(await evaluate(`${panel}.querySelector('.overview-results').textContent`), /No visible entities/u);
  await pointer('.overview-results p');
  await until(`${panel}.querySelector('.overview-results:not([hidden]) p')`);
  await pointer('.overview-filters > label span');
  await until(`${panel}.querySelector('.overview-results[hidden]')`);
  await check('.overview-filters', 'Show descriptions');

  await query('channel cartographer');
  await pointer('.overview-results button');
  assert.equal(await inspectSelection(), 'Mira');
  await click('Clear selection');
  await query('channel cartographer');
  assert.equal(await evaluate(`${scene}.querySelector('.is-match button').firstChild.textContent`), 'Mira');
  await key('ArrowDown', 40);
  await key('Enter', 13);
  assert.equal(await inspectSelection(), 'Mira');
  assert.equal(await evaluate(`document.activeElement === ${graphButton('Mira')}`), true);
  assert.equal(await evaluate("getComputedStyle(document.activeElement).outlineStyle !== 'none'"), true);
  assert.deepEqual(await geometry(), baseline);
  assert.equal(await evaluate(`(() => {
    const view = ${viewport};
    const area = view.getBoundingClientRect();
    const card = ${graphButton('Mira')}.closest('article').getBoundingClientRect();
    return Math.abs(area.left + view.clientWidth / 2 - card.left - card.width / 2) <= 2 &&
      Math.abs(area.top + view.clientHeight / 2 - card.top - card.height / 2) <= 2;
  })()`), true);
  await capture('overview-paper-selection.png');
  const state = () => evaluate(`[${scene}.style.zoom, ${viewport}.scrollLeft, ${viewport}.scrollTop]`);
  const before = await state();
  await key('Enter', 13);
  await until("document.querySelector('.entry-name-input')?.value === 'Mira'");
  assert.equal(await evaluate("document.activeElement === document.querySelector('.entry-name-input')"), false);
  await click('Relationships');
  assert.equal(await inspectSelection(), 'Mira');
  assert.deepEqual(await state(), before);
  await click('Clear selection');
  await query('');
  await evaluate(viewport + '.focus()');
  await clickAria('Reset view');

  const reset = await state();
  await resize(520, 500);
  await until(`${viewport}.clientWidth < 540`);
  assert.deepEqual(await geometry(), baseline);
  await clickAria('Zoom in');
  await clickAria('Zoom in');
  const vertical = await evaluate(`${viewport}.scrollHeight - ${viewport}.clientHeight > 30`);
  await evaluate(`${viewport}.scrollTo(0, 0); ${viewport}.focus()`);
  const zoomed = await state();
  await key(vertical ? 'ArrowDown' : 'ArrowRight', vertical ? 40 : 39);
  assert.notDeepEqual(await state(), zoomed);
  const scrolled = await state();
  const point = await evaluate(`(() => {
    const rect = ${viewport}.getBoundingClientRect();
    return { x: Math.ceil(rect.left + 5), y: Math.ceil(rect.top + 6) };
  })()`);
  const moved = { x: point.x + (vertical ? 0 : 25), y: point.y + (vertical ? 25 : 0) };
  await command('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 });
  await command('Input.dispatchMouseEvent', { type: 'mouseMoved', ...moved, button: 'left', buttons: 1 });
  await command('Input.dispatchMouseEvent', { type: 'mouseReleased', ...moved, button: 'left', clickCount: 1 });
  assert.notDeepEqual(await state(), scrolled);
  await clickAria('Zoom out');
  await resize(1060, 760);
  await until(`${viewport}.clientWidth > 900`);
  await clickAria('Reset view');
  assert.deepEqual(await state(), reset);

  await setTheme('Dark', 'Follow');
  await until("document.body.classList.contains('manuscript-dark')");
  assert.deepEqual(await geometry(), baseline);
  await capture('overview-night.png');
  await setTheme('Light', 'Follow');
  await until("document.body.classList.contains('light')");
  assert.deepEqual(await geometry(), baseline);
  await setAppLanguage('sv');
  await until("document.querySelector('#codex-tab-relationships').textContent === 'Relationer'");
  assert.match(await inspectAX(), /Ivo beskriver Mira som ”Mentor”\./u);
  await capture('overview-light-sv.png');
  await setAppLanguage('en');
  await until("document.documentElement.lang === 'en'");

  await evaluate(graphButton('Mira') + ".dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))");
  await until("document.querySelector('.entry-name-input')?.value === 'Mira'");
  assert.equal(await evaluate("document.activeElement === document.querySelector('.entry-name-input')"), false);
  await click('View map');
  await until("document.querySelector('.relationship-map .relationship-map-edge-label')");
  await capture('entity-map-light.png');
  await clickAria('Close');
  await click('Relationships');
  for (const type of ['Locations', 'Objects', 'Characters', 'Events']) await check('.story-filter-choices', type);
  assert.equal(await evaluate(`${cards}.length`), 0);
  assert.match(await evaluate(`${panel}.querySelector('.overview-empty').textContent`), /No entities match/u);
  await click('Reset filters');
  assert.equal(await evaluate(`${cards}.length`), 10);
  assert.ok(await evaluate(`${panel}.querySelector('.overview-clear').hidden === false`));
  await click('Clear selection');
  await check('.story-filter-choices', 'Locations');
  await check('.story-filter-choices', 'Objects');
  assert.match(await evaluate(panel + '.textContent'), /Relationships hidden by filters/u);
  await check('.overview-filters', 'Show entities without relationships');
  assert.match(await evaluate(panel + '.textContent'), /Solitary entryEventNo relationships/u);
  await check('.overview-filters', 'Show descriptions');
  await click('⇤ Bookshelf');
  await measureRelationshipOverview(evaluate);
}
