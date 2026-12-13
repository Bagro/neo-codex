import assert from 'node:assert/strict';

export async function checkRelationshipMap({ evaluate, until, click, clickAria, menu, run, command, resize }) {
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
  await until(originalGraph + ' === 31');
  assert.equal(await evaluate("document.querySelectorAll('.relationship-map-neighbor').length"), 30);
  assert.deepEqual(await evaluate(`(() => {
    const id = (${graphButton('North Harbour')}).closest('article').dataset.neighborId;
    return [...document.querySelectorAll('.relationship-map-edge-label, .relationship-map-edge-empty')]
      .filter(el => el.dataset.neighborId === id)
      .map(edge => [edge.textContent, edge.getAttribute('aria-label')]).sort();
  })()`), [
    ['', 'Relationship without a description'], ['Visited', null]
  ]);
  assert.match(await text(panel), /Missing record \(/u);
  assert.match(await text(panel), /Unavailable record \(/u);
  assert.doesNotMatch(await text(panel), /Foreign endpoint|Unconnected event|Hosted|Witnessed by/u);
  assert.deepEqual(await evaluate(`[...new Set([...document.querySelectorAll('.relationship-map-kind')]
    .map(item => item.textContent))].sort()`), ['Character', 'Event', 'Location', 'Object']);

  const noOverlap = `(() => {
    const boxes = [...document.querySelectorAll('.relationship-map-card')].map(card => card.getBoundingClientRect());
    return boxes.every((a, i) => boxes.slice(i + 1).every(b =>
      a.bottom <= b.top || a.top >= b.bottom || a.right <= b.left || a.left >= b.right));
  })()`;
  assert.equal(await evaluate(noOverlap), true);
  assert.equal(await evaluate(`(() => {
    const card = (${graphButton('Å'.repeat(512))}).closest('article');
    const id = card.dataset.neighborId;
    const edgeLabel = [...document.querySelectorAll('.relationship-map-edge-label')].find(el => el.dataset.neighborId === id);
    return Boolean(edgeLabel?.textContent.includes('intact')) && card.scrollWidth <= card.clientWidth &&
      card.querySelector('button').getBoundingClientRect().height > 80;
  })()`), true);

  const background = () => evaluate(`getComputedStyle(${query(viewport)}).backgroundColor`);
  const paper = await background();
  menu('View', 'Theme', 'Night');
  await until("document.body.classList.contains('night')");
  assert.equal(await background(), paper);
  assert.equal(await evaluate(noOverlap), true);
  menu('View', 'Theme', 'Light');
  await until("document.body.classList.contains('light')");
  assert.notEqual(await background(), paper);
  assert.equal(await evaluate(noOverlap), true);

  menu('View', 'Interface language', 'Svenska');
  await until("document.documentElement.lang === 'sv' && document.querySelector('.relationship-map h2')?.textContent === 'Relationskarta'");
  assert.match(await text(panel), /Öppna posten/u);
  assert.match(await text(panel), /Posten saknas/u);
  assert.deepEqual(await evaluate(`[...new Set([...document.querySelectorAll('.relationship-map-kind')]
    .map(item => item.textContent))].sort()`), ['Händelse', 'Karaktär', 'Objekt', 'Plats']);
  menu('Visa', 'Gränssnittsspråk', 'English');
  await until("document.documentElement.lang === 'en'");

  resize(400, 470);
  await until(query('.relationship-map-scene.is-narrow'));
  await clickAria('Reset view');
  const fitZoom = await evaluate(`Number(${query('.relationship-map-scene')}.style.zoom)`);
  assert.ok(fitZoom >= 0.72 && fitZoom <= 1);
  assert.equal(await evaluate(noOverlap), true);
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
  resize(1060, 760);
  await until('!' + query('.relationship-map-scene.is-narrow'));

  await enter(graphButton('North Harbour'));
  await center('North Harbour');
  assert.match(await text(panel), /Hosted/u);
  assert.doesNotMatch(await text(panel), /Visited|Cartographer 02/u);
  await enter(graphButton('Crossing'));
  await center('Crossing');
  assert.match(await text(panel), /Witnessed by/u);
  await enter(graphButton('Cartographer 01'));
  await center('Cartographer 01');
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
}
