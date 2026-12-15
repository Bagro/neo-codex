import assert from 'node:assert/strict';

export async function checkPhase3({ evaluate, until, click, clickAria, menu, setTheme, setLanguage, setAppLanguage, run, resize }) {
  const selector = value => 'document.querySelector(' + JSON.stringify(value) + ')';
  const typeValue = (where, value, event = 'change') => evaluate(`(() => {
    const control = ${selector(where)};
    control.value = ${JSON.stringify(value)};
    control.dispatchEvent(new Event(${JSON.stringify(event)}, { bubbles: true }));
  })()`);
  const press = async expression => {
    await until(`(${expression}) && !(${expression}).disabled`);
    await evaluate(`(${expression}).click()`);
  };
  const button = where => press(selector(where));
  const named = async name => until(`document.querySelector('.entry-name-input')?.value === ${JSON.stringify(name)}`);
  const closeModal = () => until("!document.querySelector('.codex-modal')");
  const modal = '.codex-modal';
  const chapter = "[...document.querySelectorAll('.story-chapter')].find(item => item.textContent.includes('Nils Eriksson returned'))";
  const scenes = `[...(${chapter})?.querySelectorAll('.story-structure-row') || []]`;
  const name = 'Nils Eriksson';
  const event = 'Crossing, remembered';
  const dateInput = '.story-date-field input[type=date]';
  const timeInput = '.story-date-field input[type=time]';

  if (await evaluate("document.documentElement.lang === 'sv'")) {
    await setAppLanguage('en');
    await until("document.documentElement.lang === 'en'");
  }
  await press("[...document.querySelectorAll('.book-card')].find(item => item.textContent.includes('Natt över sjön'))?.querySelector('.tile')");
  await until("document.querySelector('.codex-tab')");
  if (await evaluate("document.documentElement.lang === 'sv'")) {
    await setLanguage('en');
    await until("document.documentElement.lang === 'en'");
  }
  await click('Characters');
  await until("document.querySelector('.codex-sidebar')");
  await clickAria('New character');
  await typeValue('.entry-name-input', name, 'input');
  await typeValue(dateInput, '1904-02-29');
  await click('Save');
  await until("document.querySelector('.entity-list-item[aria-current=true]')?.textContent.includes('Nils Eriksson')");
  await click('Events');
  await clickAria('New event');
  assert.equal(await evaluate("document.querySelector('.book-chip')"), null);
  await typeValue('.entry-name-input', event, 'input');
  await typeValue(dateInput, '1931-03-01');
  await typeValue(timeInput, '02:30');
  await click('Save');
  await until("document.querySelector('.entity-list-item[aria-current=true]')?.textContent.includes('Crossing, remembered')");
  let catalog = await run('records');
  const first = catalog.books.find(book => book.folderId === 'book-night').id;
  const second = catalog.books.find(book => book.folderId === 'book-forest').id;
  const character = catalog.entities.find(item => item.name === name);
  const eventId = catalog.entities.find(item => item.name === event).id;
  const eventRecord = async () => (await run('records')).entities.find(item => item.id === eventId);
  const findChapter = async () => (await run('records')).manuscript.find(item => item.target.chapterId === 'ch-b' && !item.target.scene);
  assert.equal(character.birthDate, '1904-02-29');
  assert.deepEqual((await eventRecord()).manuscriptIds, []);
  const edge = await run('changeRecord', catalog.libraryId, 'relationships', null, null,
    { entityIds: [character.id, eventId], descriptions: {} });
  menu('View', 'Refresh');
  await until("document.querySelector('.relation-target')?.textContent === 'Nils Eriksson'");
  assert.equal(await evaluate("document.querySelector('.relation-row .relation-label')"), null);
  assert.deepEqual((await run('records')).relationships.find(item => item.id === edge).descriptions, {});

  await click('Timeline');
  await until(`document.querySelector('.story-panel')?.textContent.includes('Nils Eriksson is born') &&
    document.querySelector('.story-panel')?.textContent.includes('Crossing, remembered')`);
  await click('Characters');
  await click(name);
  await until("[...document.querySelectorAll('.book-chip')].some(chip => chip.textContent.includes('Natt över sjön'))");
  await click('Books');
  await clickAria('Natt över sjön');
  await until(chapter);
  assert.equal(await evaluate("document.querySelector('.story-panel h2').textContent"), 'Manuscript structure');
  await press(`(${chapter}).querySelector('summary')`);
  const editRow = index => press(`(${scenes})[${index}]?.querySelector('.story-date-action')`);
  await editRow(0);
  await typeValue(modal + ' ' + dateInput, '1980-11-19');
  await typeValue(modal + ' ' + timeInput, '15:00');
  await button(modal + ' button[type=submit]');
  await closeModal();
  await until(`(${scenes})[1]?.querySelector('.story-date-action')?.textContent.includes('Date inherited from chapter')`);
  assert.doesNotMatch(await evaluate(`(${scenes})[1].querySelector('.story-date-action').textContent`), /15:00/u);

  await editRow(1);
  await typeValue(modal + ' ' + timeInput, '12:45');
  await button(modal + ' button[type=submit]');
  await closeModal();
  await until(`(${scenes})[1]?.querySelector('.story-date-action').textContent.includes('12:45')`);
  assert.match(await evaluate(`(${scenes})[1].querySelector('.story-date-action').textContent`), /Date inherited from chapter/u);
  await editRow(1);
  await typeValue(modal + ' ' + dateInput, '1931-03-02');
  await button(modal + ' button[type=submit]');
  await closeModal();
  await until(`!(${scenes})[1]?.querySelector('.story-date-action').textContent.includes('inherited')`);

  // A stale date edit opens an explicit conflict review and retains the typed values.
  await editRow(0);
  const original = await findChapter();
  await run('changeRecord', catalog.libraryId, 'manuscript', original.id, original.revision,
    { target: original.target, moment: { date: '1980-11-20' } });
  await typeValue(modal + ' ' + dateInput, '1980-11-21');
  await button(modal + ' button[type=submit]');
  await until("document.querySelectorAll('.codex-modal').length === 2");
  await click('Keep local changes');
  await until("document.querySelector('.story-form-error')?.textContent.includes('Save again')");
  assert.equal(await evaluate(`${selector(modal + ' ' + dateInput)}.value`), '1980-11-21');
  await button(modal + ' button[type=submit]');
  await closeModal();
  assert.equal((await findChapter()).moment.date, '1980-11-21');

  // Associate this chapter from the structure, then add a second-book scene from the event.
  await press(`[...(${scenes})[0].querySelectorAll('button')].find(b => b.textContent === 'Link existing event')`);
  await typeValue(modal + ' input[role=combobox]', event, 'input');
  await until("document.querySelector('.codex-modal .combobox-option')?.textContent.includes('Crossing, remembered')");
  await evaluate("document.querySelector('.codex-modal .combobox-option').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))");
  await button(modal + ' button[type=submit]');
  await closeModal();
  await named(event);
  await until("document.querySelector('.entry-section .relation-target')?.textContent === 'Nils Eriksson'");
  await click('+ Link chapter or scene');
  const bookPicker = modal + ' select';
  const targetPicker = modal + ' .story-select:nth-of-type(2) select';
  await typeValue(bookPicker, second);
  await until(`[...(${selector(targetPicker)})?.options || []].some(option => option.textContent.includes('Scene 1'))`);
  const choice = await evaluate(`[...${selector(targetPicker)}.options].find(option => option.textContent.includes('Scene 1')).value`);
  await typeValue(targetPicker, choice);
  resize(420, 520);
  await until("window.innerWidth <= 420");
  assert.ok(await evaluate(`(() => {
    const modal = document.querySelector('.codex-modal');
    const select = ${selector(targetPicker)};
    const { left, right } = select.getBoundingClientRect();
    const bounds = modal.getBoundingClientRect();
    return left >= bounds.left && right <= bounds.right &&
      modal.scrollWidth <= modal.clientWidth && document.querySelector('.story-target-preview')
        .textContent.includes('Long manuscript excerpt') && !modal.querySelector('button[type=submit]').disabled;
  })()`));
  resize(1060, 760);
  await button(modal + ' button[type=submit]');
  await closeModal();
  await until("[...document.querySelectorAll('.relation-target')].some(item => item.textContent.includes('The Forest'))");
  const linked = await eventRecord();
  assert.equal(linked.manuscriptIds.length, 2);
  assert.deepEqual(linked.moment, { date: '1931-03-01', time: '02:30' });
  assert.deepEqual(linked.bookIds, []);

  // A historic unresolved reference can be relinked without moving the date or event.
  const unresolved = await run('changeRecord', catalog.libraryId, 'manuscript', null, null, {
    target: { bookId: first, chapterId: 'old-scene-home', scene: { sectionId: 'old-id' } },
    moment: { date: '1920-01-03' }
  });
  const { version, id, revision, ...data } = linked;
  await run('changeRecord', catalog.libraryId, 'entities', id, revision,
    { ...data, manuscriptIds: [...data.manuscriptIds, unresolved] });
  menu('View', 'Refresh');
  await until("[...document.querySelectorAll('.relation-target')].some(item => item.textContent.includes('old-scene-home'))");
  await press("[...document.querySelectorAll('.relation-target')].find(item => item.textContent.includes('old-scene-home'))");
  await until("document.querySelector('.story-panel')?.textContent.includes('Reference missing')");
  await click('Relink');
  await until(`[...(${selector(targetPicker)})?.options || []].some(option => option.textContent.includes('Ängen') && option.textContent.includes('Scene 1'))`);
  const newChoice = await evaluate(`[...${selector(targetPicker)}.options].find(option => option.textContent.includes('Ängen') && option.textContent.includes('Scene 1')).value`);
  await typeValue(targetPicker, newChoice);
  await button(modal + ' button[type=submit]');
  await closeModal();
  catalog = await run('records');
  const relinked = catalog.manuscript.find(item => item.id === unresolved);
  assert.equal(relinked.target.scene.sectionId, 'sec-one');
  assert.equal(relinked.moment.date, '1920-01-03');
  assert.ok(catalog.entities.find(item => item.id === eventId).manuscriptIds.includes(unresolved));

  // Create an undated event from a scene. Its link and its date are independent.
  await until(chapter);
  if (!(await evaluate(`(${chapter}).open`))) await press(`(${chapter}).querySelector('summary')`);
  await press(`[...(${scenes})[1].querySelectorAll('button')].find(b => b.textContent === '+ New event')`);
  assert.equal(await evaluate("document.activeElement === document.querySelector('.entry-name-input')"), true);
  await typeValue('.entry-name-input', 'On the pier', 'input');
  await click('Save');
  await until("document.querySelector('.entity-list-item[aria-current=true]')?.textContent.includes('On the pier')");
  assert.equal(await evaluate("document.activeElement !== document.querySelector('.entry-name-input')"), true);
  const fromScene = (await run('records')).entities.find(item => item.name === 'On the pier');
  assert.equal(fromScene.moment, undefined);
  assert.deepEqual(fromScene.bookIds, [first]);
  assert.equal(fromScene.manuscriptIds.length, 1);

  await click('Timeline');
  await until("document.querySelector('.story-day h3')");
  assert.match(await evaluate("document.querySelector('.story-day h3').textContent"), /1904/u);
  const openFilter = id => button('[data-story-filter="' + id + '"] summary');
  const filterOption = (id, value) => button('[data-story-focus="filter-option:' + id + ':' + value + '"]');
  await openFilter('character');
  await filterOption('character', character.id);
  await until("document.querySelector('.story-timeline-list')?.textContent.includes('Nils Eriksson is born')");
  const chronology = await evaluate("[...document.querySelectorAll('.story-day')].map(item => item.textContent)");
  assert.match(chronology[1], /Crossing, remembered.*02:30|02:30.*Crossing, remembered/u);
  assert.match(chronology[1], /Nils Eriksson · turns 27/u);
  assert.match(chronology[2], /Textual mentions.*Nils Eriksson · age 27/u);
  assert.match(chronology[3], /age 76/u);
  await click(event);
  await named(event);
  assert.equal(await evaluate("document.activeElement !== document.querySelector('.entry-name-input')"), true);
  await click('Timeline');
  await openFilter('character');
  assert.equal(await evaluate('document.querySelector(' +
    JSON.stringify('[data-story-focus="filter-option:character:' + character.id + '"]') + ').checked'), true);
  await button('[data-story-focus="filter-all:character"]');
  await openFilter('books');
  await filterOption('books', second);
  await openFilter('kinds');
  await filterOption('kinds', 'event');
  await filterOption('kinds', 'scene');
  assert.match(await evaluate("document.querySelector('.story-timeline-list').textContent"), /Crossing, remembered/u);
  assert.doesNotMatch(await evaluate("document.querySelector('.story-panel').textContent"), /On the pier/u);
  await openFilter('books');
  await filterOption('books', first);
  await press("document.querySelector('.story-undated summary')");
  assert.match(await evaluate("document.querySelector('.story-undated').textContent"), /On the pier/u);
  await click(event);
  await named(event);
  assert.equal(await evaluate("document.activeElement !== document.querySelector('.entry-name-input')"), true);
  await click('Timeline');

  for (const [appTheme, manuscriptAppearance, cssClass, background] of [
    ['Dark', 'Paper', '', 'rgb(25, 25, 25)'], ['Dark', 'Follow', 'manuscript-dark', 'rgb(25, 25, 25)'], ['Light', 'Follow', 'light', 'rgb(239, 237, 232)']
  ]) {
    await setTheme(appTheme, manuscriptAppearance);
    await until(cssClass ? `document.body.classList.contains('${cssClass}') && document.querySelector('.story-panel')`
      : "!document.body.classList.contains('manuscript-dark') && !document.body.classList.contains('light') && document.querySelector('.story-panel')");
    await until(`getComputedStyle(document.body).backgroundColor === ${JSON.stringify(background)}`);
  }
  await setLanguage('sv');
  await until("document.documentElement.lang === 'sv' && document.querySelector('.story-panel h2')?.textContent === 'Tidslinje'");
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.codex-tab')].map(tab => tab.textContent)"),
    ['Karaktärer', 'Platser', 'Objekt', 'Händelser', 'Relationer', 'Tidslinje', 'Böcker']);
  assert.match(await evaluate("document.querySelector('.story-panel').textContent"), /Odaterade/u);
}

export async function checkPhase3Moved({ evaluate, run }) {
  const { libraryId, books, manuscript, entities } = await run('records');
  const bookId = books.find(book => book.folderId === 'book-night').id;
  const outlined = manuscript.find(record => record.target.scene?.sectionId === 'sec-one');
  const unoutlined = manuscript.find(record => record.target.chapterId === 'ch-b' && record.target.scene?.fingerprint);
  assert.equal(outlined.target.chapterId, 'ch-a');
  assert.equal(unoutlined.target.chapterId, 'ch-b');
  const results = await evaluate(`(async () => {
    const { readStructure, resolveReference } = await import('/manuscript-references.js');
    const invoke = async (method, ...args) => {
      const result = await window.codex[method](...args);
      if (result.error) throw new Error(result.error);
      return result.value;
    };
    const source = await readStructure(invoke, ${JSON.stringify(libraryId)}, ${JSON.stringify(bookId)});
    const view = target => {
      const { status, chapter, scene } = resolveReference(target, source);
      return [status, chapter?.chapter.id, scene?.position, scene?.blocks[0]];
    };
    const one = ${JSON.stringify(outlined.target)};
    const two = ${JSON.stringify(unoutlined.target)};
    const [repeated] = source.chapters.flatMap(chapter => chapter.scenes)
      .filter(scene => scene.blocks[0] === 'Repeated chorus.');
    return [view(one), view(two), view(repeated.target)[0]];
  })()`);
  assert.deepEqual(results, [
    ['resolved', 'ch-b', 1, 'Moved outlined scene, edited.'],
    ['resolved', 'ch-a', 1, 'Nils Eriksson returned to the harbour.'],
    'ambiguous'
  ]);
  assert.equal(outlined.moment.date, '1920-01-03');
  assert.equal(unoutlined.moment.date, '1931-03-02');
  assert.ok(entities.find(item => item.name === 'Crossing, remembered').manuscriptIds.includes(outlined.id));
  assert.ok(entities.find(item => item.name === 'On the pier').manuscriptIds.includes(unoutlined.id));
}
