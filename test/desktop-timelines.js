import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tree } from './fixture.js';
import { measureTimeline } from './desktop-timeline-measure.js';

export async function checkTimelines({ scenario, evaluate, until, click, clickAria, menu, run, window, setDispatch }) {
  const panel = "document.querySelector('.story-panel')";
  const select = "document.querySelector('[data-story-focus=timeline-select]')";
  const dialog = "document.querySelector('.modal-backdrop:last-child .codex-modal')";
  const view = "document.querySelector('.parallel-viewport')";
  const timeline = async name => {
    const catalog = await run('records');
    return catalog.timelines.find(item => item.name === name);
  };
  const set = (selector, value, event = 'input') => evaluate(`(() => {
    const field = document.querySelector(${JSON.stringify(selector)});
    field.value = ${JSON.stringify(value)};
    field.dispatchEvent(new Event(${JSON.stringify(event)}, { bubbles: true }));
  })()`);
  const selectTimeline = async id => {
    await until(select);
    await set('[data-story-focus=timeline-select]', id, 'change');
  };
  const dialogAction = async label => {
    const button = `[...${dialog}.querySelectorAll('button')].find(item => item.textContent === ${JSON.stringify(label)})`;
    await until(`(${button})?.disabled === false`);
    await evaluate(`(${button}).click()`);
  };
  const withModal = async (label, action) => {
    await until(dialog);
    await action?.();
    await dialogAction(label);
    await until(`!${dialog}`);
  };
  const create = async (name, entityId) => {
    await click('New timeline');
    await withModal('Save', async () => {
      await set('[data-timeline-name]', name);
      if (entityId) {
        await set('.codex-modal select', 'entity', 'change');
        await set('.codex-modal label:nth-of-type(3) select', entityId, 'change');
      }
    });
    const definition = await timeline(name);
    await until(`${select}?.value === ${JSON.stringify(definition.id)}`);
    return definition.id;
  };
  const addEntry = async name => {
    await click('Add existing entry');
    await until(`${dialog}?.querySelector('select option[value]:not([value=""])')`);
    const value = await evaluate(`[...${dialog}.querySelectorAll('option')]
      .find(option => option.value && option.textContent.includes(${JSON.stringify(name)}))?.value`);
    assert.notEqual(value, undefined, name);
    await set('.codex-modal select', value, 'change');
    await withModal('Add');
  };
  const chooseTrack = async id => {
    await until(`document.querySelector('.parallel-track-picker')`);
    await evaluate(`(() => {
      document.querySelector('.parallel-track-picker').open = true;
      document.querySelector(${JSON.stringify('[data-story-focus="track:' + id + '"]')}).click();
    })()`);
  };
  const showTrackNames = () => evaluate("[...document.querySelectorAll('.parallel-track h3')].map(el => el.textContent)");
  const openButton = async (selector, label) => {
    const expression = `[...document.querySelectorAll(${JSON.stringify(selector)})].find(b => b.textContent === ${JSON.stringify(label)})`;
    await until(`(${expression})?.disabled === false`);
    await evaluate(`(${expression}).click()`);
  };
  const capture = async file => {
    const directory = process.env.NEO_CODEX_TEST_SCREENSHOTS;
    if (!directory) return;
    await mkdir(directory, { recursive: true });
    await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    await writeFile(path.join(directory, file), (await window.webContents.capturePage()).toPNG());
  };
  const start = async title => {
    if (await evaluate("document.documentElement.lang === 'sv'")) {
      menu('Visa', 'Gränssnittsspråk', 'English');
    }
    await clickAria(title);
    await until("document.querySelector('.codex-tab:not(:disabled)')");
  };

  if (scenario === 'phase7-manuscript') {
    await start('East Sound');
    await click('Timeline');
    await until(`${select}?.value === 'main' && !document.querySelector('.story-panel .story-secondary')?.textContent.includes('Loading')`);
    assert.deepEqual((await run('records')).timelines, []);
    const manual = await create('Harbour notes');
    assert.deepEqual((await timeline('Harbour notes')).entryIds, []);
    await addEntry('Ängen');
    await addEntry('Scene 1');
    const chosen = await timeline('Harbour notes');
    assert.equal(chosen.entryIds.length, 2);
    assert.equal((await run('records')).manuscript.length, 2);
    await evaluate("document.querySelector('.story-undated').open = true");
    await capture('manual-timeline.png');
    const pilot = (await run('records')).entities.find(entity => entity.name === 'Sanna');
    const entityBased = await create('Sanna’s chronology', pilot.id);
    await until(`${panel}.textContent.includes('Based on Sanna')`);
    assert.match(await evaluate(panel + '.textContent'), /Rescue at dusk/u);
    assert.match(await evaluate(panel + '.textContent'), /textual mentions|Textual mentions/u);
    await addEntry('Rescue at dusk');
    await capture('entity-timeline.png');
    await click('Remove explicit membership');
    await withModal('Remove');
    assert.deepEqual((await timeline('Sanna’s chronology')).entryIds, []);
    assert.match(await evaluate(panel + '.textContent'), /Rescue at dusk/u);
    await selectTimeline(manual);
    await openButton('.custom-timeline-actions button', 'More actions');
    await click('Edit timeline');
    await withModal('Save', () => set('[data-timeline-name]', 'Harbour notes revised'));
    await openButton('.custom-timeline-actions button', 'More actions');
    await click('Move down');
    await withModal('Save');
    assert.deepEqual(await evaluate(`[...${select}.options].map(option => option.value)`), ['main', entityBased, manual]);

    await selectTimeline('main');
    const first = (await run('records')).manuscript[0];
    const chapter = await evaluate(`[...document.querySelectorAll('.story-entry-title')].find(b => b.textContent.includes('Ängen'))?.textContent`);
    await openButton('.story-entry-title', chapter);
    await until(`${panel}.querySelector('h2')?.textContent === 'Manuscript structure'`);
    await openButton('.story-structure-row button', 'Add to timeline');
    await withModal('Add', () => evaluate(`[...${dialog}.querySelectorAll('label')]
      .find(label => label.textContent === 'Sanna’s chronology').querySelector('input').click()`));
    assert.equal((await timeline('Sanna’s chronology')).entryIds.length, 1);
    await click('Back to Timeline');
    await selectTimeline(manual);
    await openButton('.custom-timeline-actions button', 'More actions');
    await click('Delete timeline');
    await withModal('Delete');
    assert.equal(await timeline('Harbour notes revised'), undefined);
    assert.ok((await run('records')).manuscript.some(item => item.id === first.id));
    return;
  }

  const command = (method, params) => window.webContents.debugger.sendCommand(method, params);
  await command('Emulation.setFocusEmulationEnabled', { enabled: true });
  await start('The Salt Archive');
  if (scenario === 'phase7-returning') {
    await until(`${view}?.querySelector('.parallel-marker')`);
    assert.deepEqual(await showTrackNames(), ['Council and envoys', 'Harbour watch']);
    const span = await evaluate("document.querySelector('.parallel-pan').getAttribute('aria-valuetext')");
    assert.match(span, /1924-10-28/u);
    await click('Back to list');
    assert.match(await evaluate(`${select}.selectedOptions[0].textContent`), /Foundations/u);
    return;
  }

  await click('Timeline');
  await until(`${select}?.value === 'main'`);
  assert.equal(await evaluate(select + '.value'), 'main');
  assert.equal((await run('records')).books.length, 0);
  await capture('main-timeline.png');
  await click('New event');
  await until("document.activeElement?.classList.contains('entry-name-input')");
  await set('.entry-name-input', 'Map commissioned');
  await set('.entry-description', 'A survey commissioned before the manuscript is drafted.');
  await set('.entry-meta input[type=date]', '1080-01-18', 'change');
  await click('Save');
  await until("document.querySelector('.entity-list-item[aria-current=true]')?.textContent.includes('Map commissioned')");
  await clickAria('More actions');
  await click('Add to timeline');
  await withModal('Add', () => evaluate(`[...${dialog}.querySelectorAll('label')]
    .filter(label => ['Foundations', 'Dynasties'].includes(label.textContent))
    .forEach(label => label.querySelector('input').click())`));
  const mapEvent = (await run('records')).entities.find(item => item.name === 'Map commissioned');
  assert.ok((await timeline('Foundations')).entryIds.includes(mapEvent.id));
  assert.ok((await timeline('Dynasties')).entryIds.includes(mapEvent.id));
  await click('Timeline');
  await selectTimeline((await timeline('Foundations')).id);

  await click('New event');
  await until("document.activeElement?.classList.contains('entry-name-input')");
  await set('.entry-name-input', 'The archive opens');
  await set('.entry-description', 'Establish the archive before outlining the first book.');
  await set('.entry-meta input[type=date]', '0512-02-29', 'change');
  let fail = true;
  setDispatch((name, dispatch) => {
    if (name === 'changeRecord' && fail) {
      fail = false;
      throw Object.assign(new Error('Synthetic timeline membership write failure'), { code: 'conflict' });
    }
    return dispatch();
  });
  await click('Save');
  await until("document.querySelector('.entry-feedback')?.textContent.includes('timeline membership could not be saved')");
  const event = (await run('records')).entities.find(item => item.name === 'The archive opens');
  assert.equal(event.description, 'Establish the archive before outlining the first book.');
  assert.equal(event.moment.date, '0512-02-29');
  assert.deepEqual(event.bookIds, []);
  assert.deepEqual(event.manuscriptIds, []);
  assert.ok(!(await timeline('Foundations')).entryIds.includes(event.id));
  await click('Retry timeline membership');
  await until("document.querySelector('.entry-feedback[hidden]')");
  assert.ok((await timeline('Foundations')).entryIds.includes(event.id));
  assert.equal((await run('records')).entities.filter(item => item.name === event.name).length, 1);
  setDispatch(undefined);
  await click('Timeline');
  await until(`${panel}.textContent.includes('The archive opens')`);
  await capture('world-history-planning.png');

  const settings = JSON.parse(await readFile(path.join(process.env.NEO_CODEX_TEST_PROFILE, 'settings.json'), 'utf8'));
  const authored = await tree(settings.codex);
  await click('Compare timelines');
  assert.deepEqual(await showTrackNames(), []);
  const foundations = (await timeline('Foundations')).id;
  const dynasties = (await timeline('Dynasties')).id;
  await chooseTrack(foundations);
  await chooseTrack(dynasties);
  await until(`${view}?.querySelector('.parallel-marker')`);
  await evaluate("document.querySelector('.parallel-track-picker').open = false");
  assert.deepEqual(await showTrackNames(), ['Foundations', 'Dynasties']);
  assert.ok(await evaluate("document.querySelector('.parallel-ruler').textContent.includes('6000')"));
  await capture('parallel-millennia.png');
  await set('.parallel-seek input', '0001-01-01');
  await click('Go to date');
  await until("document.querySelector('.parallel-pan').getAttribute('aria-valuetext').startsWith('0001-01-01')");
  await click('Reset view');
  await until("document.querySelector('svg.parallel-connectors line')");
  await chooseTrack(foundations);
  await chooseTrack(dynasties);
  const watch = (await timeline('Harbour watch')).id;
  const council = (await timeline('Council and envoys')).id;
  await chooseTrack(watch);
  await chooseTrack(council);
  await clickAria('Move up · Council and envoys');
  assert.deepEqual(await showTrackNames(), ['Council and envoys', 'Harbour watch']);
  await evaluate("document.querySelector('.parallel-track-picker').open = false");
  await until(`${view}?.querySelector('.parallel-marker[data-precision=exact]')`);
  assert.ok(await evaluate("document.querySelector('.parallel-marker[data-precision=day]')"));
  await capture('parallel-day.png');

  const { root } = await command('DOM.getDocument');
  const { nodeId } = await command('DOM.querySelector', { nodeId: root.nodeId,
    selector: '.parallel-marker[data-precision=exact]' });
  const { nodes: [marker] } = await command('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
  assert.equal(marker.role.value, 'button');
  assert.match(marker.name.value, /1924.*\d\d:\d\d.*Event/u);
  await command('Emulation.setFocusEmulationEnabled', { enabled: true });
  await click('Zoom in');
  await until("!document.querySelector('.parallel-pan').disabled");
  const pan = await evaluate("Number(document.querySelector('.parallel-pan').value)");
  await evaluate(view + '.focus()');
  await command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await until(`Number(document.querySelector('.parallel-pan').value) > ${pan}`);
  assert.equal(await evaluate(`${view}.matches(':focus-visible') && parseFloat(getComputedStyle(${view}).outlineWidth) >= 2`), true);
  const originalWidth = await evaluate("document.querySelector('.parallel-ruler').clientWidth");
  window.setSize(840, 675);
  await until(`document.querySelector('.parallel-ruler').clientWidth < ${originalWidth}`);
  window.setSize(1060, 760);
  await click('Reset view');
  const exact = ".parallel-marker[data-precision=exact]";
  await until(`document.querySelector('${exact}')`);
  await evaluate(`document.querySelector('${exact}').click()`);
  await until("document.querySelector('#codex-tab-event').getAttribute('aria-selected') === 'true'");
  await click('Timeline');
  await until(`document.querySelector('${exact}')`);
  await evaluate("document.querySelector('.parallel-undated').open = true");
  await until("document.querySelector('.parallel-undated ul button')");
  const cluster = ".parallel-marker[data-precision=cluster]";
  await until(`document.querySelector('${cluster}')`);
  await evaluate(`document.querySelector('${cluster}').click()`);
  await until("document.querySelector('.parallel-entry-details:not([hidden]) li')");
  assert.equal(await evaluate("document.querySelectorAll('.parallel-entry-details li .relation-target').length"), 40);
  await until("document.querySelector('.parallel-entry-details li > .section-action')?.textContent.startsWith('Show more')");
  await evaluate("document.querySelector('.parallel-entry-details li > .section-action').click()");
  assert.ok(await evaluate("document.querySelectorAll('.parallel-entry-details li .relation-target').length >= 45"));
  await capture('parallel-dense-undated.png');
  await click('Close');
  await evaluate("document.querySelectorAll('.parallel-undated').forEach(section => { section.open = true; })");
  await until("document.querySelectorAll('.parallel-undated[open] li button').length === 2");
  await capture('parallel-undated.png');
  await evaluate("document.querySelector('.parallel-find').open = true");
  await set('.parallel-find input', 'customs house');
  await until("document.querySelector('.parallel-find li button')");
  await evaluate("document.querySelector('.parallel-find li button').click()");
  await until("document.querySelector('.parallel-entry-details:not([hidden]) li').textContent.includes('customs house')");
  await click('Close');
  await evaluate("document.querySelector('.parallel-find').open = false");
  await click('Reset view');

  menu('View', 'Theme', 'Night');
  await until("document.body.classList.contains('night')");
  menu('View', 'Theme', 'Light');
  await until("document.body.classList.contains('light')");
  menu('View', 'Interface language', 'Svenska');
  await until("document.documentElement.lang === 'sv' && document.querySelector('.parallel-controls').textContent.includes('Zooma in')");
  await capture('parallel-light-sv.png');
  menu('Visa', 'Gränssnittsspråk', 'English');
  await until("document.documentElement.lang === 'en'");
  await click('Zoom in');
  await until("!document.querySelector('.parallel-pan').disabled");
  if (process.env.NEO_CODEX_TEST_TIMELINE_MEASURE === '1') await measureTimeline(evaluate);
  assert.deepEqual(await tree(settings.codex), authored);
}
