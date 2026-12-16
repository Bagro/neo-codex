import assert from 'node:assert/strict';
import { measureRelationshipMaps } from './desktop-relationship-map-measure.js';

export async function checkRelationshipMap({ evaluate, until, click, clickAria, menu, setTheme, setLanguage, run, command, resize }) {
  const panel = '.relationship-map';
  const hub = '.relationship-map-center';
  const viewport = '.relationship-map-viewport';
  const query = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
  const press = selector => evaluate(query(selector) + '.click()');
  const focus = selector => evaluate(query(selector) + '.focus()');
  const text = selector => evaluate(query(selector) + '?.textContent');
  const graphButton = name => `[...document.querySelectorAll('.relationship-map-neighbor button')]
    .find(button => button.firstChild.textContent === ${JSON.stringify(name)})`;
  const center = name => until(query(hub + ' .relationship-map-name') + '?.firstChild.textContent === ' + JSON.stringify(name));
  const mapOpen = () => until(query(panel));
  const mapClosed = () => until('!' + query(panel));
  const geometry = () => evaluate(`({
    scene: document.querySelector('.relationship-map-lines').getAttribute('viewBox'),
    paths: [...document.querySelectorAll('.relationship-map-edge-line')].map(path => path.getAttribute('d')).sort(),
    boxes: [...document.querySelectorAll('.relationship-map-card, .relationship-map-edge-label')].map(el =>
      [el.style.left, el.style.top, el.offsetWidth, el.offsetHeight])
  })`);
  const accessibility = async selector => {
    const { root } = await command('DOM.getDocument');
    const { nodeId } = await command('DOM.querySelector', { nodeId: root.nodeId, selector });
    const { nodes: [item] } = await command('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
    assert.equal(item.ignored, false);
    return { name: item.name?.value, description: item.description?.value, role: item.role?.value };
  };
  const nodeButton = async name => {
    const id = await evaluate(`(${graphButton(name)}).closest('article').dataset.neighborId`);
    return `.relationship-map-neighbor[data-neighbor-id="${id}"] button`;
  };
  const key = async (key, windowsVirtualKeyCode) => {
    const event = { key, code: key, windowsVirtualKeyCode };
    await command('Input.dispatchKeyEvent', {
      ...event, type: 'keyDown', ...(key === 'Enter' ? { text: '\r' } : {})
    });
    await command('Input.dispatchKeyEvent', { ...event, type: 'keyUp' });
  };
  const enter = async expression => {
    await evaluate(expression + '.focus()');
    assert.equal(await evaluate('document.activeElement === ' + expression), true);
    await key('Enter', 13);
  };
  const edit = (selector, value) => evaluate(`(() => {
    const input = ${query(selector)};
    input.value = ${JSON.stringify(value)};
    input.dispatchEvent(new Event('input'));
  })()`);

  await clickAria('Map story');
  await command('Emulation.setFocusEmulationEnabled', { enabled: true });
  await click('Cartographer 01');
  assert.equal((await run('records')).books.length, 0);
  assert.equal((await run('storyBooks')).configured, false);
  assert.match(await text('.relation-list'), /Visited/u);
  await edit('.sidebar-search', 'Cartographer');
  await evaluate(`requestAnimationFrame(() => {
    document.querySelector('.entity-list').scrollTop = 90;
    document.querySelector('.codex-detail-scroll').scrollTop = 145;
  })`);
  await until("document.querySelector('.entity-list').scrollTop === 90 && document.querySelector('.codex-detail-scroll').scrollTop === 145");

  // A deliberately invalid draft remains pending without any authored write.
  await edit('.entry-name-input', '');
  const pending = 'Pending map notes.\n'.repeat(90);
  await edit('.entry-description', pending);
  await until("document.querySelector('.entry-name-input').classList.contains('is-invalid')");
  await evaluate("document.querySelector('.codex-detail-scroll').scrollTop = 145");
  await press('.relationship-map-open');
  await mapOpen();
  await clickAria('Close');
  await mapClosed();
  assert.equal(await evaluate(query('.codex-detail-scroll') + '.scrollTop'), 145);
  await enter(query('.relationship-map-open'));
  await mapOpen();
  await center('Cartographer 01');
  const originalGraph = `[...document.querySelectorAll('.relationship-map-edge-line')].length`;
  await until(originalGraph + ' === 32');
  assert.equal(await evaluate("document.querySelectorAll('.relationship-map-neighbor').length"), 30);
  const harbour = await nodeButton('North Harbour');
  const harbourAX = await accessibility(harbour);
  assert.equal(harbourAX.role, 'button');
  assert.equal(harbourAX.name, 'North Harbour Location');
  assert.match(harbourAX.description, /Cartographer 01 describes North Harbour as/u);
  for (const phrase of ['Visited', 'Hosted', 'Mapped the shoreline', 'Was mapped by', 'Relationship without a description']) {
    assert.ok(harbourAX.description.includes(phrase));
  }
  assert.match((await accessibility(hub)).name, /^Selected entity: Cartographer 01 Character$/u);
  const missingAX = await accessibility('.relationship-map-neighbor[data-entity-status="missing"]');
  assert.equal(missingAX.role, 'group');
  assert.match(missingAX.name, /^Missing record \(/u);
  assert.match(missingAX.description, /Relationship without a description between Cartographer 01 and Missing record/u);
  assert.equal(await evaluate(`[...document.querySelectorAll('.relationship-map-edge-label')]
    .every(label => label.getAttribute('aria-hidden') === 'true')`), true);
  assert.match(await text(panel), /Missing record \(/u);
  assert.match(await text(panel), /Unavailable record \(/u);
  assert.doesNotMatch(await text(panel), /Foreign endpoint|Unconnected event/u);
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('.relationship-map-edge-label')]
    .filter(label => ['Hosted', 'Visited', 'Witnessed by'].includes(label.textContent))
    .map(label => [label.textContent, label.dataset.endpointId === document.querySelector('.relationship-map-neighbor[data-neighbor-id="' + label.dataset.neighborId + '"]').dataset.neighborId])
    .sort()`), [['Hosted', false], ['Visited', true], ['Witnessed by', false]]);
  assert.deepEqual(await evaluate(`[...new Set([...document.querySelectorAll('.relationship-map-kind')]
    .map(item => item.textContent))].sort()`), ['Character', 'Event', 'Location', 'Object']);

  const noOverlap = `(() => {
    const boxes = [...document.querySelectorAll('.relationship-map-card')].map(card => card.getBoundingClientRect());
    return boxes.every((a, i) => boxes.slice(i + 1).every(b =>
      a.bottom <= b.top || a.top >= b.bottom || a.right <= b.left || a.left >= b.right));
  })()`;
  assert.equal(await evaluate(noOverlap), true);
  const longName = 'Å'.repeat(512);
  assert.equal(await evaluate(`(() => {
    const card = (${graphButton(longName)}).closest('article');
    const id = card.dataset.neighborId;
    const edgeLabel = [...document.querySelectorAll('.relationship-map-edge-label')].find(el => el.dataset.neighborId === id);
    return Boolean(edgeLabel?.textContent.includes('intact')) && card.scrollWidth <= card.clientWidth &&
      card.querySelector('button').getBoundingClientRect().height > 80;
  })()`), true);
  assert.match((await accessibility(await nodeButton(longName))).description, /intact”\.$/u);
  assert.equal(await evaluate(`(() => {
    const label = [...document.querySelectorAll('.relationship-map-edge-label')].find(el => el.title.endsWith('intact'));
    const { left } = label.style;
    const width = label.offsetWidth;
    const height = label.offsetHeight;
    label.style.left = (label.parentElement.clientWidth - 1) + 'px';
    const matches = label.offsetWidth === width && label.offsetHeight === height;
    label.style.left = left;
    return matches;
  })()`), true);

  const initialGeometry = await geometry();
  const background = () => evaluate(`getComputedStyle(${query(viewport)}).backgroundColor`);
  const paper = await background();
  await setTheme('Dark', 'Follow');
  await until("document.body.classList.contains('manuscript-dark')");
  assert.equal(await background(), paper);
  assert.equal(await evaluate(noOverlap), true);
  assert.deepEqual(await geometry(), initialGeometry);
  await setTheme('Light', 'Follow');
  await until("document.body.classList.contains('light')");
  assert.notEqual(await background(), paper);
  assert.equal(await evaluate(noOverlap), true);
  assert.deepEqual(await geometry(), initialGeometry);

  await setLanguage('sv');
  await until("document.documentElement.lang === 'sv' && document.querySelector('.relationship-map h2')?.textContent === 'Relationskarta'");
  assert.match(await text(panel), /Öppna posten/u);
  assert.match(await text(panel), /Posten saknas/u);
  assert.deepEqual(await evaluate(`[...new Set([...document.querySelectorAll('.relationship-map-kind')]
    .map(item => item.textContent))].sort()`), ['Händelse', 'Karaktär', 'Objekt', 'Plats']);
  const swedish = await accessibility(await nodeButton('North Harbour'));
  assert.match(swedish.description, /Cartographer 01 beskriver North Harbour som/u);
  assert.match(swedish.description, /Relation utan beskrivning/u);
  assert.match((await accessibility(hub)).name, /^Vald post:/u);
  await setLanguage('en');
  await until("document.documentElement.lang === 'en'");

  await resize(1060, 760);
  await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  await until('!' + query('.relationship-map-scene.is-narrow'));
  const wideGeometry = await geometry();
  await resize(400, 470);
  await until(query('.relationship-map-scene.is-narrow'));
  await clickAria('Reset view');
  const fitZoom = await evaluate(`Number(${query('.relationship-map-scene')}.style.zoom)`);
  assert.ok(fitZoom >= 0.72 && fitZoom <= 1);
  assert.equal(await evaluate(noOverlap), true);
  const narrowGeometry = await geometry();
  assert.notDeepEqual(narrowGeometry, wideGeometry);
  assert.equal(await evaluate(query('.relationship-map-scene.can-pan') + ' !== null'), true);
  const startScrollTop = await evaluate(query(viewport) + '.scrollTop');
  await focus(viewport);
  await key('ArrowDown', 40);
  await until(query(viewport) + `.scrollTop !== ${startScrollTop}`);
  await clickAria('Zoom in');
  await until(`Number(${query('.relationship-map-scene')}.style.zoom) > ${fitZoom}`);
  await clickAria('Zoom out');
  await clickAria('Reset view');
  const resetScrollTop = await evaluate(query(viewport) + '.scrollTop');
  const { x, y } = await evaluate(`(() => {
    const box = ${query(viewport)}.getBoundingClientRect();
    return { x: box.left + 8, y: box.top + 8 };
  })()`);
  await command('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await command('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: y - 50, button: 'left', buttons: 1 });
  await command('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y: y - 50, button: 'left', clickCount: 1 });
  assert.notEqual(await evaluate(query(viewport) + '.scrollTop'), resetScrollTop);
  await resize(1060, 760);
  await until('!' + query('.relationship-map-scene.is-narrow'));
  assert.deepEqual(await geometry(), wideGeometry);
  await resize(400, 470);
  await until(query('.relationship-map-scene.is-narrow'));
  assert.deepEqual(await geometry(), narrowGeometry);
  await resize(1060, 760);
  await until('!' + query('.relationship-map-scene.is-narrow'));

  await focus(viewport);
  await key('Tab', 9);
  assert.equal(await evaluate(`(() => {
    const first = document.querySelector('.relationship-map-neighbor button');
    return document.activeElement === first && first.matches(':focus-visible') &&
      getComputedStyle(first).outlineStyle !== 'none';
  })()`), true);
  await enter(graphButton('North Harbour'));
  await center('North Harbour');
  assert.match(await text(panel), /Hosted/u);
  assert.doesNotMatch(await text(panel), /Cartographer 02/u);
  const originAX = await accessibility(await nodeButton('Cartographer 01'));
  assert.match(originAX.description, /North Harbour describes Cartographer 01 as/u);
  assert.match(originAX.description, /Hosted/u);
  assert.match(originAX.description, /Was mapped by/u);
  assert.match(originAX.description, /Visited/u);
  assert.match(originAX.description, /Mapped the shoreline/u);
  assert.equal(await evaluate(`document.activeElement === ${query(hub)} &&
    getComputedStyle(${query(hub)}).outlineStyle !== 'none'`), true);
  await enter(graphButton('Crossing'));
  await center('Crossing');
  const endpointGap = await evaluate(`(() => {
    const label = [...document.querySelectorAll('.relationship-map-edge-label')]
      .find(el => el.textContent === 'Witnessed by');
    const card = (${graphButton('Cartographer 01')}).closest('article').getBoundingClientRect();
    const box = label.getBoundingClientRect();
    return Math.hypot(Math.max(0, box.left - card.right, card.left - box.right),
      Math.max(0, box.top - card.bottom, card.top - box.bottom)) / Number(label.parentElement.style.zoom);
  })()`);
  assert.ok(endpointGap >= 8 && endpointGap <= 12, `radial endpoint gap: ${endpointGap}`);
  await enter(graphButton('Cartographer 01'));
  await center('Cartographer 01');
  assert.deepEqual(await geometry(), wideGeometry);
  await click('‹ Back');
  await center('Crossing');
  await click('‹ Back');
  await center('North Harbour');

  await click('Open details');
  await until(query('.modal-backdrop .btn-danger'));
  const cancel = `[...document.querySelectorAll('.codex-modal:not(.relationship-map) button')]
    .find(button => button.textContent === 'Cancel')`;
  await evaluate(cancel + '.click()');
  await until('!' + query('.codex-modal:not(.relationship-map)'));
  await center('North Harbour');
  await key('Escape', 27);
  await mapClosed();
  assert.equal(await evaluate("document.activeElement.classList.contains('relationship-map-open')"), true);
  for (const [selector, value] of [
    ['.entry-name-input', ''], ['.entry-description', pending], ['.sidebar-search', 'Cartographer']
  ]) assert.equal(await evaluate(query(selector) + '.value'), value);
  assert.equal(await evaluate(query('.entity-list') + '.scrollTop'), 90);
  assert.equal(await evaluate("document.querySelector('.entity-list-item[aria-current=true] .entity-list-name').textContent"), 'Cartographer 01');
  assert.equal(await evaluate("document.querySelector('#codex-tab-character').getAttribute('aria-selected')"), 'true');

  await click('View map');
  await enter(graphButton('Crossing'));
  await click('Open details');
  await until(query('.modal-backdrop .btn-danger'));
  await press('.modal-backdrop .btn-danger');
  await mapClosed();
  await until(query('.entry-name-input') + "?.value === 'Crossing'");
  assert.equal(await evaluate("document.activeElement !== document.querySelector('.entry-name-input')"), true);
  await click('Unconnected event');
  assert.equal(await evaluate("document.activeElement !== document.querySelector('.entry-name-input')"), true);
  await click('View map');
  await center('Unconnected event');
  assert.match(await text(hub), /No relationships yet\./u);
  assert.equal(await evaluate(originalGraph), 0);
  await clickAria('Close');
  await click('⇤ Bookshelf');
  await clickAria('Other map story');
  await click('Locations');
  await click('Foreign endpoint');
  await click('View map');
  await center('Foreign endpoint');
  assert.equal(await evaluate(originalGraph), 0);
  assert.doesNotMatch(await text(panel), /Cartographer/u);
  await clickAria('Close');

  await click('⇤ Bookshelf');
  await clickAria('Map story');
  await click('Relationships');
  await until("document.querySelector('.relationship-overview .relationship-map-edge-line')");
  assert.equal(await evaluate("document.querySelectorAll('.relationship-overview .relationship-map-edge-line').length"), (await run('records')).relationships.length);
  assert.doesNotMatch(await text('.relationship-overview'), /Foreign endpoint|Unconnected event/u);
  await click('⇤ Bookshelf');

  await measureRelationshipMaps({ evaluate, resize });
}
