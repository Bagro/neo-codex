import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pressPointer } from './desktop-pointer.js';
import { measureRelationshipOverview } from './desktop-relationship-overview-measure.js';

export async function checkRelationshipOverview({ scenario, evaluate, until, click, clickAria, menu, setTheme, setLanguage, setAppLanguage, run, window, resize, setDispatch }) {
  if (process.env.NEO_CODEX_TEST_OVERVIEW_SCREENSHOTS && !scenario.endsWith('returning')) window.show();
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
    const refinement = file.startsWith('phase91-');
    const directory = (refinement && process.env.NEO_CODEX_TEST_OVERVIEW_SCREENSHOTS) ||
      process.env.NEO_CODEX_TEST_SCREENSHOTS;
    if (!directory) return;
    await mkdir(directory, { recursive: true });
    await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    const png = refinement ? Buffer.from((await command('Page.captureScreenshot', { format: 'png' })).data, 'base64')
      : (await window.webContents.capturePage()).toPNG();
    await writeFile(path.join(directory, file), png);
  };
  const inspectSelection = () => evaluate(`[...${cards}].find(el => el.classList.contains('is-selected'))
    ?.querySelector('button').firstChild.textContent`);

  const position = name => evaluate(`(() => {
    const card = ${graphButton(name)}.closest('article');
    return { x: parseFloat(card.style.left), y: parseFloat(card.style.top) };
  })()`);
  const expectPosition = async (name, expected) => {
    const actual = await position(name);
    assert.ok(Math.hypot(actual.x - expected.x, actual.y - expected.y) < 0.2,
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  };
  const dragCard = async (name, dx, dy, pending) => {
    const from = await position(name);
    const { x, y, zoom, hit } = await evaluate(`(() => {
      const button = ${graphButton(name)};
      button.scrollIntoView({ block: 'center', inline: 'center' });
      const rect = button.getBoundingClientRect();
      const x = Math.round(rect.left + rect.width / 2);
      const y = Math.round(rect.top + rect.height / 2);
      return { x, y, zoom: Number(${scene}.style.zoom), hit: button.contains(document.elementFromPoint(x, y)) };
    })()`);
    assert.ok(hit, name + ' pointer target');
    const mouse = (type, x, y) => command('Input.dispatchMouseEvent', { type, button: 'left',
      buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, x, y });
    const routes = () => evaluate(`[...${scene}.querySelectorAll('path')].map(path => path.getAttribute('d'))`);
    const labels = () => evaluate(`[...${scene}.querySelectorAll('.relationship-map-edge-label')].map(label =>
      [label.style.left, label.style.top])`);
    const oldRoutes = await routes();
    const oldLabels = await labels();
    await mouse('mousePressed', x, y);
    const start = performance.now();
    await mouse('mouseMoved', x + dx, y + dy);
    await until(`${scene}.classList.contains('is-moving-card') &&
      parseFloat(${graphButton(name)}.closest('article').style.left) !== ${from.x}`);
    if (window.isVisible()) {
      console.log('Relationship overview pointer through geometry update (ms)', (performance.now() - start).toFixed(1), 'zoom', zoom);
    }
    const expected = { x: from.x + dx / zoom, y: from.y + dy / zoom };
    await expectPosition(name, expected);
    assert.notDeepEqual(await routes(), oldRoutes);
    assert.notDeepEqual(await labels(), oldLabels);
    await pending();
    await mouse('mouseReleased', x + dx, y + dy);
    await until(`!${scene}.classList.contains('is-moving-card')`);
    return { expected, zoom };
  };
  const resetLayout = ".overview-reset-layout";
  const resetEnabled = `${panel}.querySelector('${resetLayout}:enabled')`;
  const layoutStatus = `${panel}.querySelector('.overview-layout-status').textContent`;

  await clickAria('Copper Inlet');
  await until("document.querySelector('.codex-tab:not(:disabled)')");
  if (scenario.endsWith('returning')) {
    await until(panel);
    assert.deepEqual(await evaluate(`[...${panel}.querySelectorAll('.story-filter-choices input[type=checkbox]')]
      .filter(el => el.checked).map(el => el.parentElement.textContent)`), ['Characters', 'Events']);
    assert.equal(await evaluate(`${scene}.classList.contains('hide-edge-labels')`), true);
    assert.equal(await evaluate(`[...${cards}].some(el => el.textContent.includes('Solitary entry'))`), true);
    assert.equal(await inspectSelection(), undefined);
    const catalog = await run('records');
    const ivo = catalog.entities.find(entity => entity.name === 'Ivo');
    const saved = catalog.relationshipLayout.positions[ivo.id];
    assert.ok(saved);
    assert.ok(catalog.entities.some(entity => entity.name === 'New survey station'));
    await expectPosition('Ivo', saved);
    const expectedView = JSON.parse(process.env.NEO_CODEX_TEST_OVERVIEW_VIEW);
    const restoredView = await evaluate(`(() => {
      const area = ${viewport}.getBoundingClientRect();
      const bounds = ${scene}.getBoundingClientRect();
      const svg = ${scene}.querySelector('svg').viewBox.baseVal;
      const zoom = Number(${scene}.style.zoom);
      return { zoom, x: (area.left + ${viewport}.clientWidth / 2 - bounds.left) / zoom + svg.x,
        y: (area.top + ${viewport}.clientHeight / 2 - bounds.top) / zoom + svg.y };
    })()`);
    assert.ok(Math.abs(restoredView.zoom - expectedView.zoom) < 0.00001);
    assert.ok(Math.hypot(restoredView.x - expectedView.x, restoredView.y - expectedView.y) <= 2 / restoredView.zoom,
      `overview center expected ${JSON.stringify(expectedView)}, restored ${JSON.stringify(restoredView)}`);
    await click('Reset layout');
    await until(`!${resetEnabled}`);
    assert.deepEqual((await run('records')).relationshipLayout.positions, {});
    assert.notDeepEqual(await position('Ivo'), saved);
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
  await until(`${viewport}.scrollLeft !== ${scrolled[1]} || ${viewport}.scrollTop !== ${scrolled[2]}`);
  await command('Input.dispatchMouseEvent', { type: 'mouseReleased', ...moved, button: 'left', clickCount: 1 });
  assert.notDeepEqual(await state(), scrolled);
  await clickAria('Zoom out');
  if (process.env.NEO_CODEX_TEST_OVERVIEW_SCREENSHOTS && !scenario.endsWith('returning')) window.show();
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
  const captureLayout = async mode => {
    if (!process.env.NEO_CODEX_TEST_OVERVIEW_SCREENSHOTS && !process.env.NEO_CODEX_TEST_SCREENSHOTS) return;
    await check('.story-filter-choices', 'Locations');
    await check('.story-filter-choices', 'Objects');
    await clickAria('Reset view');
    await capture(`phase91-overview-${mode}.png`);
    await check('.story-filter-choices', 'Locations');
    await check('.story-filter-choices', 'Objects');
  };
  await captureLayout('automatic');
  const initial = await run('records');
  const layout = () => run('relationshipLayout', initial.codexLibraryId, initial.libraryId);
  let writes = 0;
  let failWrite = false;
  setDispatch((name, dispatch) => {
    if (name === 'changeRelationshipLayout') {
      writes++;
      if (failWrite) throw Object.assign(new Error('Synthetic layout write failure'), { code: 'ENOSPC' });
    }
    return dispatch();
  });
  // Cancelling a drag from a fitted view keeps the view fitted through a resize.
  await clickAria('Reset view');
  const fitted = await state();
  for (const cancel of [() => key('Escape', 27),
    () => evaluate(`${viewport}.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true }))`)]) {
    await dragCard('Ivo', 25, 25, cancel);
    await resize(700, 600);
    await until(`${viewport}.clientWidth < 720 && ${scene}.style.zoom !== ${JSON.stringify(fitted[0])}`);
    const refit = await state();
    await clickAria('Reset view');
    assert.deepEqual(await state(), refit);
    await resize(1060, 760);
    await until(`${viewport}.clientWidth > 900 && ${scene}.style.zoom === ${JSON.stringify(fitted[0])}`);
    assert.deepEqual(await state(), fitted);
  }
  assert.equal(writes, 0);
  assert.deepEqual((await layout()).positions, {});

  const first = await dragCard('Ivo', -104, 51, async () => {
    assert.equal(writes, 0);
    assert.deepEqual((await layout()).positions, {});
  });
  await until(resetEnabled);
  assert.equal(writes, 1);
  await expectPosition('Ivo', first.expected);
  assert.equal(await inspectSelection(), undefined);
  await clickAria('Zoom in');
  await clickAria('Zoom in');
  const second = await dragCard('Ivo', 40, -41, async () => {
    assert.equal(writes, 1);
    const stored = (await layout()).positions[byName.get('Ivo')];
    assert.ok(Math.hypot(stored.x - first.expected.x, stored.y - first.expected.y) < 0.2);
  });
  await until(resetEnabled);
  assert.notEqual(first.zoom, second.zoom);
  assert.equal(writes, 2);
  const ivo = byName.get('Ivo');
  const last = await layout();
  await expectPosition('Ivo', last.positions[ivo]);
  await check('.story-filter-choices', 'Characters');
  assert.equal(await evaluate(`Boolean(${scene}.querySelector('[data-entity-id="${ivo}"]'))`), false);
  await check('.story-filter-choices', 'Characters');
  await expectPosition('Ivo', last.positions[ivo]);

  failWrite = true;
  await dragCard('Ivo', 30, 30, async () => assert.equal(writes, 2));
  await until(`${layoutStatus}.includes('Could not save')`);
  assert.deepEqual(await layout(), last);
  await expectPosition('Ivo', last.positions[ivo]);
  failWrite = false;
  const external = await run('changeRelationshipLayout', initial.codexLibraryId, initial.libraryId, last.revision,
    { id: ivo, x: last.positions[ivo].x - 30, y: last.positions[ivo].y - 25 });
  await dragCard('Ivo', 32, 24, async () => assert.equal(writes, 3));
  await until(`${layoutStatus}.includes('changed elsewhere')`);
  assert.equal(writes, 4);
  assert.deepEqual(await layout(), external);
  await expectPosition('Ivo', external.positions[ivo]);
  setDispatch(undefined);

  await run('changeRecord', initial.libraryId, 'entities', null, null,
    { type: 'event', name: 'New survey station', aliases: [], description: '', bookIds: [], manuscriptIds: [] });
  await click('⇤ Bookshelf');
  await clickAria('Copper Inlet');
  await until(panel);
  await expectPosition('Ivo', external.positions[ivo]);
  assert.ok(await evaluate(`[...${cards}].some(card => card.textContent.includes('New survey station'))`));
  await clickAria('Reset view');
  await captureLayout('manual');
  await clickAria('Zoom in');
  await check('.overview-filters', 'Show descriptions');
  await click('⇤ Bookshelf');
  await measureRelationshipOverview(evaluate);
}
