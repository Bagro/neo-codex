import assert from 'node:assert/strict';
import { once } from 'node:events';
import { app } from 'electron';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { pressPointer } from './desktop-pointer.js';
import { tree } from './fixture.js';
import { measureTimeline } from './desktop-timeline-measure.js';

export async function checkTimelines({ scenario, evaluate, until, click, clickAria, menu, setTheme, setLanguage, setAppLanguage, run, window, setDispatch }) {
  const panel = "document.querySelector('.story-panel')";
  const select = "document.querySelector('[data-story-focus=timeline-select]')";
  const dialog = "document.querySelector('.modal-backdrop:last-child .codex-modal')";
  const view = "document.querySelector('.parallel-viewport')";
  const settingsPath = path.join(process.env.NEO_CODEX_TEST_PROFILE, 'settings.json');
  const readSettings = async () => JSON.parse(await readFile(settingsPath, 'utf8'));
  const command = (method, params) => window.webContents.debugger.sendCommand(method, params);
  await command('Emulation.setFocusEmulationEnabled', { enabled: true });
  const pointer = selector => pressPointer(evaluate, command, selector);
  const filter = (dimension, open = false) => `[data-story-filter="${dimension}"]${open ? '[open]' : ''}`;
  const option = (dimension, value) => `[data-story-focus="filter-option:${dimension}:${value}"]`;
  const reset = '[data-story-focus="filter-reset"]';
  const query = selector => `document.querySelector(${JSON.stringify(selector)})`;
  const selectFilter = async (dimension, value) => {
    if (!await evaluate(`Boolean(${query(filter(dimension, true))})`)) {
      await pointer(filter(dimension) + ' summary');
      await until(query(filter(dimension, true)));
    }
    // Click the label text. Clicking the focusable checkbox skips the crashing focus transition.
    await pointer(option(dimension, value) + ' + span');
    await until(`${query(filter(dimension, true) + '.is-filtered')} && ${query(option(dimension, value))}?.checked`);
  };
  const exerciseFilters = async (id, hasEntries, connected) => {
    await until(`${select}?.value === ${JSON.stringify(id)} &&
      ![...${panel}.children].some(el => el.matches('p.story-secondary') && el.textContent === 'Reading library…')`);
    const kinds = () => evaluate("[...document.querySelectorAll('.story-kind-tag')].map(tag => tag.dataset.kind)");
    const original = await kinds();
    assert.equal(original.length > 0, hasEntries);
    for (const dimension of ['kinds', 'books', 'character', 'location', 'object']) {
      const menu = filter(dimension);
      if (!await evaluate(`Boolean(${query(filter(dimension, true))})`)) {
        await pointer(menu + ' summary');
        await until(query(filter(dimension, true)));
      }
      const options = await evaluate(`[...${query(menu)}.querySelectorAll('input')]
        .map(input => input.dataset.storyFocus.split(':').at(-1))`);
      assert.equal(options.length > 0, connected || dimension !== 'books', dimension);
      if (dimension === 'kinds') assert.deepEqual(options, ['chapter', 'scene', 'event']);
      for (const value of options) {
        await selectFilter(dimension, value);
        const shown = await kinds();
        if (dimension === 'kinds') assert.deepEqual(shown, original.filter(kind => kind === value));
        else assert.ok(shown.length <= original.length);
        await pointer(menu + ' .story-filter-all');
        await until(`${query(filter(dimension, true))} && !${query(menu + ' input:checked')}`);
        assert.deepEqual(await kinds(), original);
      }
      await pointer('.custom-timeline-head h2');
      await until(`!${query(filter(dimension, true))}`);
    }
    await selectFilter('kinds', 'event');
    await selectFilter('kinds', 'scene');
    assert.deepEqual(await kinds(), original.filter(kind => kind === 'event' || kind === 'scene'));
    await pointer(reset);
    await until(`${query(reset)}?.disabled && !${query('.story-filter[open]')}`);
    assert.deepEqual(await kinds(), original);
    assert.equal(await evaluate(select + '.value'), id);
  };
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
  const headerMenu = async label => {
    const more = "[...document.querySelectorAll('.custom-timeline-head .entry-menu-btn')][0]";
    if (await evaluate(`Boolean(${more})`)) {
      await evaluate(`(${more}).click()`);
      await until("document.querySelector('.pop-menu')");
    }
    await click(label);
  };
  const create = async (name, entityId) => {
    await headerMenu('New timeline');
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
    await headerMenu('Add existing entry');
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
  const browseComparison = async (manual, entity, trackNames, hasDates) => {
    await selectTimeline('main');
    await until(`${select}?.value === 'main'`);
    await selectFilter('kinds', 'event');
    await selectTimeline(manual);
    await selectTimeline(entity);
    await click('Compare timelines');
    await pointer('.parallel-track-picker summary');
    for (const id of ['main', manual, entity]) {
      await pointer(`[data-story-focus="track:${id}"] + span`);
      await until(`${query(`[data-story-focus="track:${id}"]`)}?.checked`);
    }
    if (hasDates) {
      assert.deepEqual(await showTrackNames(), trackNames);
    } else {
      const [mainName, manualName, entityName] = trackNames;
      assert.match(await evaluate(panel + '.textContent'), /The selected tracks have no dated entries/u);
      assert.ok(await evaluate(`[...${panel}.querySelectorAll('p.story-secondary')].some(item =>
        item.textContent === ${JSON.stringify(manualName + ' · No matching entries')})`));
      assert.deepEqual(await evaluate("[...document.querySelectorAll('.parallel-undated summary')]"
        + ".map(item => item.textContent.split(' · ')[0])"), [mainName, entityName]);
      await pointer('.parallel-undated summary');
      await until(query('.parallel-undated[open] li'));
    }
    for (const id of ['main', manual, entity]) await chooseTrack(id);
    await click('Back to list');
    await until(`${select}?.value === ${JSON.stringify(entity)} && ${query(option('kinds', 'event'))}?.checked`);
    await pointer(reset);
  };
  const hasSavedFilter = async (id, kinds) => {
    const { workspaces } = await readSettings();
    return Object.values(workspaces ?? {}).flatMap(Object.values)
      .some(({ timeline }) => timeline.selected === id && JSON.stringify(timeline.kinds) === JSON.stringify(kinds));
  };
  const assertSavedFilter = async (id, kinds) => {
    for (let attempt = 0; attempt < 120; attempt++) {
      if (await hasSavedFilter(id, kinds)) return;
      await delay(50);
    }
    assert.fail('Expected timeline selection and filters in disposable settings');
  };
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
      await setAppLanguage('en');
    }
    await clickAria(title);
    await until("document.querySelector('.codex-tab:not(:disabled)')");
  };

  if (scenario === 'phase7-manuscript') {
    await start('Copper Inlet');
    await click('Timeline');
    await until(`${select}?.value === 'main' && !document.querySelector('.story-panel .story-secondary')?.textContent.includes('Reading library…')`);
    assert.deepEqual((await run('records')).timelines, []);
    const manual = await create('Harbour notes');
    assert.deepEqual((await timeline('Harbour notes')).entryIds, []);
    window.showInactive();
    const codexPath = (await readSettings()).codex;
    let before = await tree(codexPath);
    await exerciseFilters(manual, false, true);
    assert.deepEqual(await tree(codexPath), before);
    await addEntry('Ängen');
    await addEntry('Scene 1');
    const chosen = await timeline('Harbour notes');
    assert.equal(chosen.entryIds.length, 2);
    assert.equal((await run('records')).manuscript.length, 2);
    before = await tree(codexPath);
    await exerciseFilters(manual, true, true);
    assert.deepEqual(await tree(codexPath), before);
    await evaluate("document.querySelector('.story-undated').open = true");
    await capture('manual-timeline.png');
    assert.doesNotMatch(await evaluate(panel + '.textContent'), /Remove explicit membership|Manually added/u);
    const pilot = (await run('records')).entities.find(entity => entity.name === 'Mira');
    const entityBased = await create('Mira’s chronology', pilot.id);
    await until(`${panel}.textContent.includes('Based on Mira')`);
    assert.match(await evaluate(panel + '.textContent'), /Rescue at dusk/u);
    assert.match(await evaluate(panel + '.textContent'), /textual mentions|Textual mentions/u);
    before = await tree(codexPath);
    await exerciseFilters(entityBased, true, true);
    await browseComparison(manual, entityBased, ['Main Timeline', 'Harbour notes', 'Mira’s chronology'], false);
    assert.deepEqual(await tree(codexPath), before);
    await addEntry('Rescue at dusk');
    await capture('entity-timeline.png');
    assert.match(await evaluate(panel + '.textContent'), /Manually added/u);
    await evaluate(`[...document.querySelectorAll('.story-timeline-entry')]
      .find(row => row.textContent.includes('Rescue at dusk'))
      .querySelector('.timeline-row-menu-btn').click()`);
    await until("document.querySelector('.pop-menu')");
    await click('Remove explicit membership');
    await withModal('Remove');
    assert.deepEqual((await timeline('Mira’s chronology')).entryIds, []);
    assert.match(await evaluate(panel + '.textContent'), /Rescue at dusk/u);
    await selectTimeline(manual);
    await headerMenu('Edit timeline');
    await withModal('Save', () => set('[data-timeline-name]', 'Harbour notes revised'));
    await headerMenu('Move down');
    await withModal('Save');
    assert.deepEqual(await evaluate(`[...${select}.options].map(option => option.value)`), ['main', entityBased, manual]);

    await selectTimeline('main');
    const first = (await run('records')).manuscript[0];
    const chapter = await evaluate(`[...document.querySelectorAll('.story-entry-title')].find(b => b.textContent.includes('Ängen'))?.textContent`);
    await openButton('.story-entry-title', chapter);
    await until(`${panel}.querySelector('h2')?.textContent === 'Manuscript structure'`);
    await openButton('.story-structure-row button', 'Add to timeline');
    await withModal('Add', () => evaluate(`[...${dialog}.querySelectorAll('label')]
      .find(label => label.textContent === 'Mira’s chronology').querySelector('input').click()`));
    assert.equal((await timeline('Mira’s chronology')).entryIds.length, 1);
    await click('Back to Timeline');
    await selectTimeline(manual);
    await headerMenu('Delete timeline');
    await withModal('Delete');
    assert.equal(await timeline('Harbour notes revised'), undefined);
    assert.ok((await run('records')).manuscript.some(item => item.id === first.id));
    const emptyBasis = (await run('records')).entities.find(entity => entity.name === 'Tavi');
    const emptyEntity = await create('Tavi’s chronology', emptyBasis.id);
    before = await tree(codexPath);
    await exerciseFilters(emptyEntity, false, true);
    const preferenceStarted = Promise.withResolvers();
    const publishPreference = Promise.withResolvers();
    let preferencePublished = false;
    setDispatch(async (name, dispatch, args) => {
      if (name === 'saveWorkspace' && args[2].timeline.selected === emptyEntity &&
        args[2].timeline.kinds.join() === 'event') {
        preferenceStarted.resolve();
        await publishPreference.promise;
        const result = await dispatch();
        preferencePublished = true;
        return result;
      }
      return dispatch();
    });
    try {
      await selectFilter('kinds', 'event');
      await preferenceStarted.promise;
      const closed = new Promise(resolve => window.once('closed', () => resolve(preferencePublished)));
      const quitting = once(app, 'will-quit');
      app.quit();
      await until("document.getElementById('bookshelf-view').inert");
      assert.equal(window.isDestroyed(), false);
      assert.equal(await hasSavedFilter(emptyEntity, ['event']), false);
      publishPreference.resolve();
      assert.equal(await closed, true);
      await quitting;
      assert.equal(await hasSavedFilter(emptyEntity, ['event']), true);
      assert.deepEqual(await tree(codexPath), before);
    } finally {
      publishPreference.resolve();
      setDispatch(undefined);
    }
    return;
  }

  if (scenario === 'phase7-manuscript-returning') {
    await start('Copper Inlet');
    const empty = await timeline('Tavi’s chronology');
    await until(`${select}?.value === ${JSON.stringify(empty.id)} && ${query(option('kinds', 'event'))}?.checked`);
    return;
  }

  await start('The Salt Archive');
  if (scenario === 'phase7-returning') {
    await until(`${view}?.querySelector('.parallel-marker')`);
    assert.deepEqual(await showTrackNames(), ['Council and envoys', 'Harbour watch']);
    const span = await evaluate("document.querySelector('.parallel-pan').getAttribute('aria-valuetext')");
    assert.match(span, /1924-10-28/u);
    await click('Back to list');
    assert.match(await evaluate(`${select}.selectedOptions[0].textContent`), /Foundations/u);
    assert.equal(await evaluate(`${query(option('kinds', 'event'))}.checked`), true);
    return;
  }

  await click('Timeline');
  await until(`${select}?.value === 'main'`);
  assert.equal(await evaluate(select + '.value'), 'main');
  assert.equal((await run('records')).books.length, 0);
  window.showInactive();
  const codexPath = (await readSettings()).codex;
  const filterProbe = await create('Planning notes');
  let before = await tree(codexPath);
  await exerciseFilters(filterProbe, false, false);
  assert.deepEqual(await tree(codexPath), before);
  await addEntry('First beacon');
  await addEntry('Sign the harbour charter');
  before = await tree(codexPath);
  await exerciseFilters(filterProbe, true, false);
  assert.deepEqual(await tree(codexPath), before);
  const keeper = (await run('records')).entities.find(entity => entity.name === 'Archive keeper');
  const keeperTimeline = await create('Keeper’s chronology', keeper.id);
  before = await tree(codexPath);
  await exerciseFilters(keeperTimeline, false, false);
  assert.deepEqual(await tree(codexPath), before);
  await addEntry('First beacon');
  before = await tree(codexPath);
  await exerciseFilters(keeperTimeline, true, false);
  await browseComparison(filterProbe, keeperTimeline, ['Main Timeline', 'Planning notes', 'Keeper’s chronology'], true);
  assert.deepEqual(await tree(codexPath), before);
  window.hide();
  await selectTimeline('main');
  await capture('main-timeline.png');
  await headerMenu('New event');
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

  await headerMenu('New event');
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

  // Inline quick entry across Main, manual and entity-based timelines, sequential flow, failures and filters.
  const qTitle = '.timeline-quick-title';
  const qDate = '.timeline-quick-entry input[type=date]';
  const qTime = '.timeline-quick-entry input[type=time]';
  const enterQuick = () => evaluate(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'Enter', code: 'Enter', bubbles: true, cancelable: true
  }))`);
  const typeQuick = value => evaluate(`(() => {
    const input = ${query(qTitle)};
    input.focus({ preventScroll: true });
    input.value = ${JSON.stringify(value)};
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);

  // 1. Main Timeline sequential quick entry (timed, retained date + cleared time -> date-only, undated)
  window.showInactive();
  await selectTimeline('main');
  await click('+ Add event');
  await until(`document.activeElement === ${query(qTitle)}`);
  await typeQuick('Meridian convoy departs');
  await set(qDate, '2020-12-08', 'change');
  await set(qTime, '14:30', 'change');
  await enterQuick();
  await until(`${panel}.textContent.includes('Added “Meridian convoy departs”')`);
  assert.equal(await evaluate(`document.activeElement === ${query(qTitle)}`), true);
  assert.equal(await evaluate(`${query(qTitle)}.value`), '');
  assert.equal(await evaluate(`${query(qDate)}.value`), '2020-12-08');
  assert.equal(await evaluate(`${query(qTime)}.value`), '');

  await typeQuick('Harbour gate closes');
  await enterQuick();
  await until(`${panel}.textContent.includes('Added “Harbour gate closes”')`);
  const convoy = (await run('records')).entities.find(item => item.name === 'Meridian convoy departs');
  const gate = (await run('records')).entities.find(item => item.name === 'Harbour gate closes');
  assert.deepEqual(convoy.moment, { date: '2020-12-08', time: '14:30' });
  assert.deepEqual(gate.moment, { date: '2020-12-08' });

  await evaluate(`${query('.timeline-quick-entry .story-date-clear')}.click()`);
  assert.equal(await evaluate(`${query(qDate)}.value`), '');
  await typeQuick('Undated rumour');
  await enterQuick();
  await until(`${panel}.textContent.includes('to Undated')`);
  const rumour = (await run('records')).entities.find(item => item.name === 'Undated rumour');
  assert.equal(rumour.moment, undefined);
  assert.deepEqual(rumour.bookIds, []);
  await click('Show undated');
  await until(`${panel}.querySelector('.story-undated[open]')?.textContent.includes('Undated rumour')`);

  // Scroll position is preserved when adding an event inline.
  await evaluate(`${panel}.scrollTop = 120`);
  await typeQuick('Scroll check beat');
  await set(qDate, '2020-12-09', 'change');
  await enterQuick();
  await until(`${panel}.textContent.includes('Added “Scroll check beat”')`);
  assert.equal(await evaluate(`${panel}.scrollTop`), 120);
  await capture('quick-entry-timeline.png');

  // 2. Manual & entity-based custom timelines + duplicate submission prevention + scroll/Events check
  await selectTimeline(filterProbe);
  await click('+ Add event');
  await until(query(qTitle));
  const delayed = Promise.withResolvers();
  let eventWrites = 0;
  setDispatch(async (name, dispatch) => {
    if (name === 'saveEntity') {
      ++eventWrites;
      await delayed.promise;
    }
    return dispatch();
  });
  await typeQuick('Manual timeline beat');
  await set(qDate, '1924-06-01', 'change');
  await enterQuick();
  await evaluate(`${query('.timeline-quick-submit')}.click()`);
  await delay(50);
  assert.equal(eventWrites, 1);
  delayed.resolve();
  setDispatch(undefined);
  await until(`${panel}.textContent.includes('Added “Manual timeline beat”')`);
  const manualBeat = (await run('records')).entities.find(item => item.name === 'Manual timeline beat');
  assert.ok((await timeline('Planning notes')).entryIds.includes(manualBeat.id));

  await selectTimeline(keeperTimeline);
  await click('+ Add event');
  await until(query(qTitle));
  await typeQuick('Keeper private note');
  await set(qDate, '1925-07-02', 'change');
  await enterQuick();
  await until(`${panel}.textContent.includes('Added “Keeper private note”')`);
  const keeperNote = (await run('records')).entities.find(item => item.name === 'Keeper private note');
  assert.ok((await timeline('Keeper’s chronology')).entryIds.includes(keeperNote.id));

  // Verify quick-created events appear in Events and Main Timeline.
  await click('Events');
  await until("document.querySelector('.entity-list').textContent.includes('Meridian convoy departs')");
  await click('Timeline');
  await selectTimeline('main');
  await until(`${panel}.textContent.includes('Manual timeline beat') && ${panel}.textContent.includes('Keeper private note')`);

  // 3. Failed event write keeps input intact and does not report success.
  await selectTimeline((await timeline('Foundations')).id);
  await click('+ Add event');
  await until(query(qTitle));
  setDispatch((name, dispatch) => {
    if (name === 'saveEntity') throw Object.assign(new Error('Synthetic quick event write failure'), { code: 'conflict' });
    return dispatch();
  });
  await typeQuick('Failed beat');
  await set(qDate, '1930-01-05', 'change');
  await enterQuick();
  await until(`${panel}.querySelector('.timeline-quick-feedback.is-error')`);
  assert.equal(await evaluate(`${query(qTitle)}.value`), 'Failed beat');
  assert.equal(await evaluate(`${query(qDate)}.value`), '1930-01-05');
  assert.doesNotMatch(await evaluate(panel + '.textContent'), /Added “Failed beat”/u);
  setDispatch(undefined);
  await typeQuick('Failed beat');
  await enterQuick();
  await until(`${panel}.textContent.includes('Added “Failed beat”')`);

  // 4. Failed membership write saves event once, preserves input, and recovers cleanly on retry.
  let failMembership = true;
  setDispatch((name, dispatch) => {
    if (name === 'changeRecord' && failMembership) {
      failMembership = false;
      throw Object.assign(new Error('Synthetic quick membership failure'), { code: 'conflict' });
    }
    return dispatch();
  });
  await typeQuick('Recovered beat');
  await set(qDate, '1931-02-03', 'change');
  await enterQuick();
  await until(`${panel}.querySelector('.timeline-quick-feedback.is-error')?.textContent.includes('timeline membership could not be saved')`);
  assert.equal(await evaluate(`${query(qTitle)}.value`), 'Recovered beat');
  const recovered = (await run('records')).entities.find(item => item.name === 'Recovered beat');
  assert.ok(recovered);
  assert.ok(!(await timeline('Foundations')).entryIds.includes(recovered.id));
  setDispatch(undefined);
  await click('Retry timeline membership');
  await until(`${panel}.textContent.includes('Added “Recovered beat”')`);
  assert.ok((await timeline('Foundations')).entryIds.includes(recovered.id));
  assert.equal((await run('records')).entities.filter(item => item.name === 'Recovered beat').length, 1);

  // The event and membership both reach disk, then the catalog reload fails twice.
  let savedEvents = 0;
  let savedMemberships = 0;
  let reloadFailures = 0;
  setDispatch(async (name, dispatch, args) => {
    if (name === 'saveEntity') ++savedEvents;
    if (name === 'changeRecord' && args[1] === 'timelines') {
      const result = await dispatch();
      ++savedMemberships;
      return result;
    }
    if (name === 'records' && savedMemberships && reloadFailures < 2) {
      ++reloadFailures;
      throw Object.assign(new Error('Synthetic quick catalog reload failure'), { code: 'conflict' });
    }
    return dispatch();
  });
  const reloadBeat = 'Reload recovery beat';
  try {
    await typeQuick(reloadBeat);
    await set(qDate, '1931-03-04', 'change');
    await set(qTime, '07:15', 'change');
    await enterQuick();
    const recovery = query('.timeline-quick-feedback.is-error');
    await until(`${recovery}?.textContent.includes('The event was saved. The workspace could not be refreshed.')`);
    assert.deepEqual(await evaluate(`[${query(qTitle)}.value, ${query(qDate)}.value, ${query(qTime)}.value]`),
      [reloadBeat, '1931-03-04', '07:15']);
    assert.equal(await evaluate(`${query('.timeline-quick-submit')}.disabled`), true);
    const persisted = (await run('records')).entities.find(item => item.name === reloadBeat);
    assert.deepEqual(persisted.moment, { date: '1931-03-04', time: '07:15' });
    await click('Retry refresh');
    await until(`${recovery}?.querySelector('button')?.disabled === false`);
    assert.equal(reloadFailures, 2);
    await click('Retry refresh');
    await until(`${panel}.textContent.includes('Added “${reloadBeat}”')`);
    assert.deepEqual((await run('records')).entities.filter(item => item.name === reloadBeat).map(item => item.id),
      [persisted.id]);
    assert.deepEqual((await timeline('Foundations')).entryIds.filter(id => id === persisted.id), [persisted.id]);
    assert.deepEqual([savedEvents, savedMemberships], [1, 1]);
  } finally {
    setDispatch(undefined);
  }

  // 5. Active filters hiding new entry make it discoverable and offer Reset filters.
  await selectFilter('kinds', 'chapter');
  await typeQuick('Hidden by filter');
  await enterQuick();
  await until(`${query('.timeline-quick-feedback')}?.textContent.includes('Hidden by filter') &&
    ${query('.timeline-quick-feedback button')}?.disabled === false`);
  assert.match(await evaluate(`${query('.timeline-quick-feedback')}.textContent`), /hidden by active filters/u);
  await evaluate(`${query('.timeline-quick-feedback button')}.click()`);
  await until(`${panel}.textContent.includes('Hidden by filter') && ${query(reset)}?.disabled`);

  // 6. Unsaved quick-entry input prompts before navigation and preserves text on Cancel.
  await typeQuick('Unsaved quick text');
  await selectTimeline('main');
  await until(dialog);
  await dialogAction('Cancel');
  await until(`!${dialog}`);
  assert.equal(await evaluate(`${select}.value`), (await timeline('Foundations')).id);
  assert.equal(await evaluate(`${query(qTitle)}.value`), 'Unsaved quick text');
  await selectTimeline('main');
  await withModal('Discard');
  await until(`${select}?.value === 'main' && !${query(qTitle)}`);

  await selectTimeline((await timeline('Foundations')).id);
  await capture('world-history-planning.png');

  window.showInactive();
  await selectFilter('kinds', 'event');
  await assertSavedFilter((await timeline('Foundations')).id, ['event']);
  window.hide();
  const settings = await readSettings();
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
  await until("document.querySelector('.parallel-entry-details:not([hidden]) .relation-target')");
  await evaluate("document.querySelector('.parallel-entry-details .relation-target').click()");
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
  await until("document.querySelector('.parallel-entry-details .parallel-show-more')?.textContent.startsWith('Show more')");
  await evaluate("document.querySelector('.parallel-entry-details .parallel-show-more').click()");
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

  await setTheme('Dark', 'Follow');
  await until("document.body.classList.contains('manuscript-dark')");
  await setTheme('Light', 'Follow');
  await until("document.body.classList.contains('light')");
  await setAppLanguage('sv');
  await until("document.documentElement.lang === 'sv' && document.querySelector('.parallel-controls').textContent.includes('Zooma in')");
  await capture('parallel-light-sv.png');
  await setAppLanguage('en');
  await until("document.documentElement.lang === 'en'");
  const firstZoomSaved = Promise.withResolvers();
  setDispatch(async (name, dispatch) => {
    const result = await dispatch();
    if (name === 'saveWorkspace') firstZoomSaved.resolve();
    return result;
  });
  await click('Zoom in');
  await until("!document.querySelector('.parallel-pan').disabled");
  await firstZoomSaved.promise;
  setDispatch(undefined);
  if (process.env.NEO_CODEX_TEST_TIMELINE_MEASURE === '1') await measureTimeline(evaluate);
  const savedSpan = async () => Object.values((await readSettings()).workspaces).flatMap(Object.values)[0].timeline.span;
  const beforeCloseZoom = await savedSpan();
  assert.ok(Number.isFinite(beforeCloseZoom));
  // Quit before the viewport's frame-scheduled preference save can run.
  const scheduled = await evaluate(`(() => {
    const requestFrame = window.requestAnimationFrame;
    let frames = 0;
    window.requestAnimationFrame = () => ++frames;
    try {
      document.querySelector('[data-story-focus="parallel-in"]').click();
    } finally {
      window.requestAnimationFrame = requestFrame;
    }
    return frames;
  })()`);
  assert.ok(scheduled > 0);
  assert.equal(await savedSpan(), beforeCloseZoom);
  const closed = once(window, 'closed');
  const quitting = once(app, 'will-quit');
  app.quit();
  await Promise.all([closed, quitting]);
  assert.ok(await savedSpan() < beforeCloseZoom);
  assert.deepEqual(await tree(settings.codex), authored);
}
