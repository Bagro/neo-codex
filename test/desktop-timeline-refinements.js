import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pressPointer } from './desktop-pointer.js';

export async function checkTimelineRefinements({ scenario, evaluate, until, click, clickAria, run, window, resize, setTheme, setDispatch }) {
  const query = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
  const all = selector => '[...document.querySelectorAll(' + JSON.stringify(selector) + ')]';
  const text = selector => evaluate(query(selector) + '?.textContent');
  const press = async selector => {
    await until(query(selector) + '?.disabled === false');
    await evaluate(`{ const target = ${query(selector)}; target.focus(); target.click(); }`);
  };
  const set = (selector, value, event = 'input') => evaluate(`(() => {
    const field = ${query(selector)};
    field.value = ${JSON.stringify(value)};
    field.dispatchEvent(new Event(${JSON.stringify(event)}, { bubbles: true }));
  })()`);
  const command = (method, params) => window.webContents.debugger.sendCommand(method, params);
  const pointer = selector => pressPointer(evaluate, command, selector);
  const key = async (value, windowsVirtualKeyCode) => {
    for (const type of ['keyDown', 'keyUp']) {
      await command('Input.dispatchKeyEvent', { type, key: value, code: value, windowsVirtualKeyCode });
    }
  };
  const focusKey = key => '[data-story-focus=' + JSON.stringify(key) + ']';
  const dialog = '.character-age';
  const search = dialog + ' input[type=search]';
  const date = dialog + ' input[type=date]';
  const selected = dialog + ' .character-age-list li';
  const ageRows = () => evaluate(all(selected) + '.map(row => [row.firstChild.textContent, row.children[1].textContent])');
  const open = async name => {
    await clickAria(name);
    await until(`document.querySelector('.codex-book-title')?.textContent === ${JSON.stringify(name)}`);
  };
  const closeAge = async () => {
    const before = await evaluate(`({
      withinDialog: !!document.activeElement?.closest('${dialog}'),
      focus: document.activeElement?.outerHTML.slice(0, 250),
      inert: ${query(dialog)}.parentElement.inert
    })`);
    assert.ok(before.withinDialog && !before.inert, JSON.stringify(before));
    await key('Escape', 27);
    await until('!' + query(dialog));
  };
  const openAgeFor = async selector => {
    await press(selector);
    await click('Character Age');
    await until(query(dialog));
  };
  const add = async (name, searchTerm = name, label = 'Add ') => {
    await set(search, searchTerm);
    await clickAria(label + name);
  };
  const capture = async file => {
    const directory = process.env.NEO_CODEX_TEST_SCREENSHOTS;
    if (!directory) return;
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, file), (await window.webContents.capturePage()).toPNG());
  };
  const ageAction = focusKey('character-age');
  const ageStatus = dialog + ' [role=status]';
  const checkAgeRead = async (respond, verify) => {
    setDispatch((name, dispatch) => name === 'records' ? respond(dispatch) : dispatch());
    try {
      await press(ageAction);
      await verify();
      await closeAge();
    } finally {
      setDispatch(undefined);
    }
  };
  const expectAgeReadError = message => async () => {
    await until(`${query(ageStatus)}?.textContent === ${JSON.stringify(message)}`);
    assert.deepEqual(await ageRows(), []);
  };
  const ruler = '.parallel-ruler';
  await command('Emulation.setFocusEmulationEnabled', { enabled: true });
  await open('Chronology story');
  await until(query('.story-filters'));

  if (scenario.endsWith('returning')) {
    const catalog = await run('records');
    const error = expectAgeReadError('Could not load characters.');
    await checkAgeRead(() => { throw new Error('conflict'); }, error);
    await checkAgeRead(async () => ({ ...catalog, libraryId: catalog.codexLibraryId }), error);
    await checkAgeRead(async () => ({ ...catalog, codexLibraryId: catalog.libraryId }), error);

    const siv = catalog.entities.find(entity => entity.name === 'Siv').id;
    const entitiesPath = 'codices/' + catalog.libraryId + '/entities';
    for (const file of [entitiesPath, entitiesPath + '/' + siv + '.json']) {
      await checkAgeRead(async () => ({
        ...catalog,
        entities: catalog.entities.filter(entity => entity.id !== siv),
        problems: [{ file, kind: 'unreadable' }]
      }), async () => {
        await until(query(selected));
        assert.deepEqual(await ageRows(), [['Lea', '']]);
      });
    }

    await press(ageAction);
    await set(date, '2010-03-01', 'change');
    await until(query(selected));
    assert.deepEqual(await ageRows(), [['Lea', '6 years'], ['Siv', 'Age unknown']]);
    await closeAge();
    await click('⇤ Bookshelf');
    await open('Other chronology');
    await checkAgeRead(() => { throw new Error('conflict'); },
      expectAgeReadError('Det gick inte att läsa in karaktärerna.'));
    await press(ageAction);
    await set(date, '2010-03-01', 'change');
    await until(query(selected));
    assert.deepEqual(await ageRows(), [['Lea', '12 år']]);
    await closeAge();
    return;
  }

  const catalog = await run('records');
  const id = name => catalog.entities.find(entity => entity.name === name).id;
  const bookA = catalog.books.find(book => book.folderId === 'book-night').id;
  const birth = 'Lea is born';
  const firstRow = focusKey('row-menu:event:' + id('First Bell'));
  await until(`${all('.story-entry-title')}.some(title => title.textContent === ${JSON.stringify(birth)})`);
  assert.deepEqual(await evaluate(all('[data-story-filter=kinds] input') + ".map(input => input.dataset.storyFocus.split(':').at(-1))"),
    ['chapter', 'scene', 'event']);
  assert.equal(await evaluate(query(focusKey('filter-reset')) + '.disabled'), true);
  assert.match(await text('.story-day h3'), /1970/u);

  await click('+ Add event');
  const draft = focusKey('quick-event-title');
  await set(draft, 'Keep this draft');
  await openAgeFor(firstRow);
  await until(`${query(dialog + ' [role=status]')}.textContent === 'No characters selected.'`);
  assert.deepEqual(await ageRows(), []);
  assert.equal(await evaluate('document.activeElement === ' + query(search)), true);
  await add('Lea', 'lookout');
  await add('Siv');
  await add('Early keeper');
  assert.deepEqual(await ageRows(), [['Early keeper', '1,910 years'], ['Lea', '10 years'], ['Siv', 'Age unknown']]);
  await clickAria('Remove Siv');
  assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'), 'Remove Lea');
  await add('Siv');
  await closeAge();
  assert.equal(await evaluate('document.activeElement === ' + query(firstRow)), true);
  assert.equal(await evaluate(query(draft) + '.value'), 'Keep this draft');
  await set(draft, '');
  await press(focusKey('quick-event-toggle'));

  const inheritedRow = `${all('.story-timeline-entry')}
    .find(row => row.textContent.includes('Date inherited from chapter'))?.querySelector('.timeline-row-menu-btn')`;
  await until(inheritedRow);
  const inherited = await evaluate(`(${inheritedRow}).dataset.storyFocus`);
  await openAgeFor(focusKey(inherited));
  await until(query(selected));
  assert.match(await text(dialog + ' .character-age-date'), /Feb 29, 2004/u);
  assert.deepEqual((await ageRows()).find(([name]) => name === 'Lea'), ['Lea', '4 years']);
  await capture('phase91-age-dark-en.png');
  await closeAge();

  await click('Compare timelines');
  await until(query(ruler) + '?.title');
  assert.match(await evaluate(query(ruler) + '.title'), /^196[\d]-.*201[\d]-/u);
  const marker = entry => '.parallel-marker[data-entry-key="event:' + id(entry) + '"]';
  await until(query('.parallel-marker[data-precision=cluster]'));
  assert.ok(await evaluate(all('.parallel-marker[data-precision=cluster]') + ".some(marker => marker.textContent === '2')"));
  const filter = (kind, value) => focusKey('filter-option:' + kind + ':' + value);
  const choose = async (kind, value) => {
    const menu = '[data-story-filter="' + kind + '"]';
    await pointer(menu + ' summary');
    await until(query(menu + '[open]'));
    await pointer(filter(kind, value) + ' + span');
    await until(query(filter(kind, value)) + '?.checked');
  };
  await choose('books', bookA);
  await choose('kinds', 'event');
  await choose('character', id('Lea'));
  await choose('location', id('Depot'));
  await choose('object', id('Lantern'));
  await until(`${query(ruler)}?.title === '2010-03-01 – 2010-03-01'`);
  assert.equal(await evaluate(all('.parallel-marker[data-precision=cluster]') + '.length'), 0);
  assert.equal(await evaluate(all(marker('First Bell')) + '.length'), 2);
  assert.equal(await evaluate(all('.parallel-connectors line') + '.length'), 1);
  assert.match(await text('.parallel-strip.is-empty'), /No matching entries/u);
  await evaluate(all('.parallel-undated') + '.forEach(group => { group.open = true; })');
  await until(all('.parallel-undated .relation-target') + '.length === 2');
  assert.ok(await evaluate(all('.parallel-undated .relation-target') + ".every(button => button.textContent.includes('Unsent report'))"));
  await capture('phase91-filtered-comparison.png');

  await press(marker('First Bell'));
  await press('.parallel-entry-details .parallel-entry-age');
  await until(query(selected));
  assert.match(await text(dialog + ' .character-age-date'), /Mar 1, 2010/u);
  assert.deepEqual((await ageRows()).find(([name]) => name === 'Lea'), ['Lea', '10 years']);
  await closeAge();
  assert.equal(await evaluate(query('.parallel-entry-details') + '.hidden'), false);
  assert.equal(await evaluate('document.activeElement === ' + query('.parallel-entry-details .parallel-entry-age')), true);
  await key('Escape', 27);
  await until(query('.parallel-entry-details') + '.hidden');

  await click('Back to list');
  await until(query(firstRow));
  assert.deepEqual(await evaluate(all('.story-day .story-entry-title') + '.map(entry => entry.textContent)'), ['First Bell']);
  assert.deepEqual(await evaluate(all('.story-undated .story-entry-title') + '.map(entry => entry.textContent)'), ['Unsent report']);
  assert.equal(await evaluate(all('.story-filter.is-filtered') + '.length'), 5);
  await click('Compare timelines');
  await until(`${query(ruler)}?.title === '2010-03-01 – 2010-03-01'`);
  await click('Reset filters');
  await until(`${query(ruler)}?.title.startsWith('196')`);
  assert.equal(await evaluate(all('.story-filter.is-filtered') + '.length'), 0);
  await press(ageAction);
  for (const [day, expected] of [['2000-02-28', 'Not yet born'], ['2000-02-29', '0 years'],
    ['2001-02-28', '0 years'], ['2001-03-01', '1 year']]) {
    await set(date, day, 'change');
    await until(query(selected));
    assert.deepEqual((await ageRows()).find(([name]) => name === 'Lea'), ['Lea', expected]);
  }
  await closeAge();
  await setTheme('Light', 'Follow');
  await click('⇤ Bookshelf');
  await open('Other chronology');
  await press('#codex-tab-timeline');
  await press(focusKey('timelineCompare'));
  await press(ageAction);
  await until(`${query(dialog + ' [role=status]')}.textContent === 'Inga karaktärer valda.'`);
  assert.equal(await text(dialog + ' h2'), 'Karaktärsålder');
  assert.deepEqual(await ageRows(), []);
  await set(date, '2010-03-01', 'change');
  await add('Lea', 'Lea', 'Lägg till ');
  assert.deepEqual(await ageRows(), [['Lea', '12 år']]);
  await resize(840, 620);
  await until('window.innerWidth <= 840');
  assert.equal(await evaluate(`${query(dialog)}.scrollWidth === ${query(dialog)}.clientWidth`), true);
  await capture('phase91-age-light-sv.png');
  await closeAge();
}
