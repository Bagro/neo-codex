import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { documentBytes } from '../src/main/documents.js';

const hostile = [
  '# Heading', '', 'Some *emphasis*, **strong**, ~~struck~~ and `inline <b>`.', '', '> Quoted', '', '---', '',
  '1. One', '2. Two', '', '- Bullet', '', '| Left | Right |', '|:-----|------:|', '| a | b |', '',
  '```html', '<script>globalThis.codexExecuted = true</script>', '```', '',
  '<script>globalThis.codexExecuted = true</script>', '',
  '<img src="https://invalid.example/raw" onerror="globalThis.codexExecuted = true">', '',
  '![remote](https://invalid.example/image.png) ![local](file:///etc/passwd) ![data](data:image/png;base64,iVBORw0KGgo=)', '',
  '[web](https://invalid.example/page) [script](javascript:globalThis.codexExecuted=true) [file](file:///etc/passwd)', '',
  '<https://invalid.example/auto>', '', '[reference]', '', '[reference]: https://invalid.example/reference'
].join('\n');

export async function checkDocumentation({ scenario, evaluate, until, click, clickAria, menu, setTheme, setLanguage, run, window, resize }) {
  await resize(1060, 760);
  const command = (method, params) => window.webContents.debugger.sendCommand(method, params);
  await command('Emulation.setFocusEmulationEnabled', { enabled: true });
  await clickAria('Documentation story');
  await until("document.getElementById('codex-tab-documentation')");

  const catalog = await run('records');
  const directory = path.join(process.env.NEO_CODEX_TEST_DOCUMENTATION, 'codices', catalog.libraryId, 'documents');
  const stored = async () => (await run('documents', catalog.libraryId)).documents;
  const named = async title => (await stored()).find(item => item.title === title);
  const file = id => path.join(directory, id + '.md');
  const waitFor = async (predicate, label) => {
    for (let attempt = 0; attempt < 120; attempt++) {
      if (await predicate()) return;
      await delay(50);
    }
    throw new Error('Documentation did not reach expected state: ' + label);
  };

  const editor = "document.querySelector('.document-editor')";
  const preview = "document.querySelector('.document-preview')";
  const title = "document.querySelector('.document-pane .entry-name-input')";
  const feedback = "document.querySelector('.document-pane .entry-feedback')";
  const dialog = "document.querySelector('.modal-backdrop:last-child .codex-modal')";
  const tab = async name => {
    await until(`document.getElementById('codex-tab-${name}')?.disabled === false`);
    await evaluate(`document.getElementById('codex-tab-${name}').click()`);
    await until(`document.getElementById('codex-tab-${name}')?.getAttribute('aria-selected') === 'true'`);
  };
  const type = async text => command('Input.insertText', { text });
  const setValue = (expression, value, event = 'input') => evaluate(`(() => {
    const field = ${expression};
    field.value = ${JSON.stringify(value)};
    field.dispatchEvent(new Event(${JSON.stringify(event)}, { bubbles: true }));
  })()`);
  const focusEnd = expression => evaluate(`(() => {
    const field = ${expression};
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  })()`);
  const inDialog = async label => {
    const found = `[...(${dialog}?.querySelectorAll('button') ?? [])].find(item => item.textContent.trim() === ${JSON.stringify(label)})`;
    await until(found);
    await evaluate(`(${found}).click()`);
  };
  const menuItem = async label => {
    const found = `[...document.querySelectorAll('.pop-menu button')].find(item => item.textContent === ${JSON.stringify(label)})`;
    await until(found);
    await evaluate(`(${found}).click()`);
  };
  const open = async name => {
    const found = `[...document.querySelectorAll('.document-layout .entity-list-item')]
      .find(item => item.textContent === ${JSON.stringify(name)})`;
    await until(found);
    await evaluate(`(${found}).click()`);
    await until(`${title} && document.querySelector('.document-layout [aria-current="true"]')?.textContent === ${JSON.stringify(name)}`);
  };
  const mode = async name => {
    await evaluate(`document.querySelector('.document-mode[data-mode="${name}"]').click()`);
    await until(`document.querySelector('.document-content').dataset.mode === '${name}'`);
  };
  const newDocument = async () => {
    await clickAria('New document');
    await until(`${title} && document.activeElement === ${title}`);
  };
  const chooseAssociation = async label => {
    await click('+ Add');
    await menuItem(label);
  };
  const screenshot = async name => {
    const target = process.env.NEO_CODEX_TEST_SCREENSHOTS;
    if (!target) return;
    await mkdir(target, { recursive: true });
    await evaluate('document.fonts.ready.then(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))');
    // The first capture after a change can still hold the previous frame.
    await window.webContents.capturePage();
    await delay(400);
    await writeFile(path.join(target, name + '.png'), (await window.webContents.capturePage()).toPNG());
  };
  const rows = () => evaluate(`[...document.querySelectorAll('.story-timeline-entry')].map(row => ({
    kind: row.querySelector('.story-kind-tag').dataset.kind,
    title: row.querySelector('.story-entry-title').textContent,
    meta: row.querySelector('.story-entry-meta').textContent,
    links: [...row.querySelectorAll('.story-document-links button')].map(link => link.textContent)
  }))`);

  await tab('documentation');
  assert.ok(await evaluate("(title => title.scrollWidth <= title.clientWidth)(document.querySelector('.codex-book-title'))"),
    'the story title stays readable beside the tabs');

  if (scenario === 'documentation-writing') {
    await until("document.querySelector('.document-empty')");
    await newDocument();
    await assert.rejects(readdir(directory), { code: 'ENOENT' }, 'a blank draft writes nothing');
    await type('Bridge history');
    await evaluate(`${title}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
    assert.equal(await evaluate(`document.activeElement === ${editor}`), true);
    await type('The bridge fell. ');
    await waitFor(async () => (await named('Bridge history'))?.body === 'The bridge fell. ', 'first autosave');
    const document = await named('Bridge history');
    assert.deepEqual([document.bookIds, document.chronology], [[], []], 'no automatic associations');

    // Keystrokes closer together than the pause delay still reach disk within the limit.
    const saved = document.revision;
    const started = Date.now();
    let writtenAfter;
    let typed = '';
    while (Date.now() - started < 6500) {
      await type('w ');
      typed += 'w ';
      await delay(120);
      if (!writtenAfter && (await named('Bridge history')).revision !== saved) writtenAfter = Date.now() - started;
    }
    assert.ok(writtenAfter > 3500 && writtenAfter < 6200, 'saved during continuous writing after ' + writtenAfter + ' ms');
    const expected = 'The bridge fell. ' + typed;
    await waitFor(async () => (await named('Bridge history')).body === expected, 'final autosave');
    assert.deepEqual(await evaluate(`[document.activeElement === ${editor}, ${editor}.selectionStart, ${editor}.value.length]`),
      [true, expected.length, expected.length], 'saving keeps focus and caret');
    await evaluate("document.execCommand('undo')");
    assert.ok((await evaluate(`${editor}.value.length`)) < expected.length, 'undo history survives saves');
    await evaluate("document.execCommand('redo')");

    // Leaving with a pending edit saves it without a prompt.
    await type('Leaving.');
    await tab('character');
    await waitFor(async () => (await named('Bridge history')).body.endsWith('Leaving.'), 'save on leave');
    assert.equal(await evaluate("Boolean(document.querySelector('.codex-modal'))"), false);
    await tab('documentation');
    await until(`${editor}?.value.endsWith('Leaving.')`);

    // Untitled documents are valid.
    await newDocument();
    await evaluate(`${editor}.focus()`);
    await type('A stray thought about winter.');
    await waitFor(async () => (await stored()).length === 2, 'untitled document');
    assert.equal((await named('')).body, 'A stray thought about winter.');
    await until(`[...document.querySelectorAll('.document-layout .entity-list-name')]
      .some(item => item.textContent === 'Untitled document')`);
    // Rename, then search by title and by text.
    await setValue(title, 'Winter customs');
    await waitFor(async () => Boolean(await named('Winter customs')), 'rename');
    assert.equal((await readdir(directory)).length, 2);
    const listed = () => evaluate("[...document.querySelectorAll('.document-layout .entity-list-name')].map(item => item.textContent)");
    await setValue("document.querySelector('.document-layout .sidebar-search')", 'STRAY thought');
    assert.deepEqual(await listed(), ['Winter customs']);
    await setValue("document.querySelector('.document-layout .sidebar-search')", 'bridge hist');
    assert.deepEqual(await listed(), ['Bridge history']);
    await setValue("document.querySelector('.document-layout .sidebar-search')", '');
    // Delete requires confirmation.
    await clickAria('More actions');
    await menuItem('Delete document');
    await inDialog('Cancel');
    assert.equal((await stored()).length, 2);
    await clickAria('More actions');
    await menuItem('Delete document');
    await inDialog('Delete');
    await waitFor(async () => (await stored()).length === 1, 'delete');
    await until("document.querySelector('.document-empty')");
    await newDocument();
    await type('Winter customs');
    await waitFor(async () => (await stored()).length === 2, 'second document');
    await open('Bridge history');
    return;
  }

  if (scenario === 'documentation-returning') {
    await until(`${title}?.value === 'Bridge history'`);
    assert.equal(await evaluate("document.querySelector('.document-content').dataset.mode"), 'split');
    assert.ok(await evaluate(`${editor}.value.startsWith('# Heading') && Boolean(${preview}.querySelector('h1'))`));
    return;
  }

  if (scenario === 'documentation-preview') {
    await open('Bridge history');
    await setValue(editor, hostile);
    await mode('preview');
    await waitFor(async () => (await named('Bridge history')).body === hostile, 'hostile body saved');
    await until(`${preview}.querySelector('table')`);
    const counts = await evaluate(`Object.fromEntries(['h1', 'em', 'strong', 's', 'blockquote', 'hr', 'ol', 'ul', 'table', 'pre',
      'script', 'img', 'a', 'iframe', 'b', '[href]', '[src]', '[onerror]', '[style]']
      .map(selector => [selector, ${preview}.querySelectorAll(selector).length]))`);
    for (const tag of ['h1', 'em', 'strong', 's', 'blockquote', 'hr', 'ol', 'ul', 'table', 'pre']) {
      assert.ok(counts[tag] >= 1, tag);
    }
    for (const forbidden of ['script', 'img', 'a', 'iframe', 'b', '[href]', '[src]', '[onerror]', '[style]']) {
      assert.equal(counts[forbidden], 0, forbidden);
    }
    const text = await evaluate(`${preview}.textContent`);
    for (const visible of ['<script>', '<img src=', 'javascript:globalThis', 'file:///etc/passwd', '[Image: remote]',
      'https://invalid.example/reference']) assert.ok(text.includes(visible), visible);
    assert.equal(await evaluate('globalThis.codexExecuted'), undefined);
    await evaluate(`${preview}.querySelector('.markdown-link').click()`);
    assert.equal(await evaluate('location.href'), 'codex://app/index.html');
    assert.equal(await evaluate(`getComputedStyle(${editor}).display`), 'none');

    await mode('edit');
    assert.equal(await evaluate(`getComputedStyle(${preview}).display`), 'none');
    await mode('split');
    const boxes = () => evaluate(`[${editor}, ${preview}].map(item => item.getBoundingClientRect().toJSON())`);
    let [left, right] = await boxes();
    assert.ok(left.right <= right.left && Math.abs(left.top - right.top) < 2, 'side by side');
    await setValue(editor, hostile + '\n\n## Live addition');
    await until(`${preview}.querySelector('h2')?.textContent === 'Live addition'`);
    await setValue(editor, '# Heading\n\n## Established\n\nThe bridge is still in ruins when the later books open.\n\n' +
      '| Year | State |\n|:-----|------:|\n| 380 | Standing |\n| 412 | Fallen |\n\n> Nobody rebuilds it.\n\n- The guild refuses to pay.\n');
    await waitFor(async () => (await named('Bridge history')).body.startsWith('# Heading\n\n## Established'), 'prose');
    await screenshot('documentation-split');
    await setTheme('Light');
    await screenshot('documentation-split-light');
    await resize(700, 760);
    await until(`${editor}.getBoundingClientRect().bottom <= ${preview}.getBoundingClientRect().top`);
    await resize(400, 470);
    assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"), 'no page overflow at the minimum size');
    await evaluate("document.getElementById('codex-tab-documentation').scrollIntoView()");
    assert.ok(await evaluate(`${editor}.getBoundingClientRect().height >= 150`), 'editor stays usable');
    await resize(1060, 760);
    await setTheme('Dark');
    await setLanguage('sv');
    await until("document.getElementById('codex-tab-documentation').textContent === 'Dokumentation'");
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.document-mode')].map(item => item.textContent)"),
      ['Redigera', 'Förhandsgranska', 'Delad']);
    await screenshot('documentation-swedish');
    await setLanguage('en');
    return;
  }

  if (scenario === 'documentation-timeline') {
    await open('Bridge history');
    await mode('edit');
    await click('+ Link book');
    await menuItem('Natt över sjön');
    await waitFor(async () => (await named('Bridge history')).bookIds.length === 1, 'book link');

    const setDates = values => evaluate(`(() => {
      const inputs = [...${dialog}.querySelectorAll('input[type=date]')];
      ${JSON.stringify(values)}.forEach((value, i) => {
        inputs[i].value = value;
        inputs[i].dispatchEvent(new Event('change', { bubbles: true }));
      });
    })()`);
    const chooseTimeline = name => evaluate(`[...${dialog}.querySelectorAll('.timeline-choice')]
      .find(item => item.textContent === ${JSON.stringify(name)}).querySelector('input').click()`);
    await chooseAssociation('Period');
    await setDates(['0412-01-01', '0380-01-01']);
    await inDialog('Save');
    await until(`${dialog}.querySelector('.story-form-error:not([hidden])')`);
    await setDates(['0380-01-01', '0412-12-31']);
    assert.equal(await evaluate(`${dialog}.querySelector('.story-form-error').hidden`), true);
    await chooseTimeline('World history');
    await screenshot('documentation-period-dialog');
    await inDialog('Save');
    await chooseAssociation('Date');
    await setDates(['0412-03-05']);
    await inDialog('Save');
    await chooseAssociation('Event');
    await inDialog('Fall of the bridge · Mar 5, 412');
    await waitFor(async () => (await named('Bridge history')).chronology.length === 3, 'three associations');
    assert.deepEqual((await named('Bridge history')).chronology.map(item => item.kind), ['event', 'moment', 'period']);
    await screenshot('documentation-associations');

    // The date chip opens its Main Timeline row.
    await evaluate(`[...document.querySelectorAll('.document-chip-label')]
      .find(item => item.textContent === 'Mar 5, 412').click()`);
    await until("document.activeElement?.classList.contains('story-entry-title')");
    let shown = await rows();
    assert.deepEqual(shown.map(row => row.kind), ['document', 'event', 'document']);
    assert.ok(shown[0].meta.includes('Jan 1, 380 – Dec 31, 412'));
    assert.deepEqual(shown[1].links, ['▤ Bridge history']);
    await screenshot('documentation-main-timeline');

    const select = "document.querySelector('[data-story-focus=timeline-select]')";
    const chooseView = async name => {
      await setValue(select, await evaluate(`[...${select}.options].find(o => o.textContent === ${JSON.stringify(name)}).value`), 'change');
      await until(`${select}.selectedOptions[0].textContent === ${JSON.stringify(name)}`);
    };
    await chooseView('World history');
    shown = await rows();
    assert.deepEqual(shown.map(row => row.kind), ['document', 'event'], 'only chosen dates, plus the member event');
    assert.deepEqual(shown[1].links, ['▤ Bridge history']);
    await chooseView('Ivo');
    shown = await rows();
    assert.ok(!shown.some(row => row.kind === 'document'), 'entity timelines gain no documents');
    await chooseView('Main Timeline');

    // Entity filters hide document rows and keep the event with its link.
    await evaluate(`document.querySelector('[data-story-filter=character] summary').click()`);
    await evaluate(`document.querySelector('[data-story-filter=character] input').click()`);
    await until("!document.querySelector('.story-kind-tag[data-kind=document]')");
    assert.deepEqual((await rows()).map(row => row.links.length), [1]);
    await click('Reset filters');
    await until("document.querySelectorAll('.story-kind-tag[data-kind=document]').length === 2");

    await click('Compare timelines');
    await until("document.querySelector('.parallel-track-picker')");
    await evaluate("document.querySelector('.parallel-track-picker').open = true");
    for (const name of ['Main Timeline', 'World history']) {
      await evaluate(`(() => {
        const input = [...document.querySelectorAll('.parallel-track-option label')]
          .find(item => item.textContent === ${JSON.stringify(name)}).querySelector('input');
        if (!input.checked) input.click();
      })()`);
    }
    await until("document.querySelectorAll('.parallel-track.has-periods').length === 2 && document.querySelectorAll('.parallel-period').length === 2");
    await evaluate("document.querySelector('.parallel-track-picker').open = false");
    assert.ok(await evaluate("[...document.querySelectorAll('.parallel-period')].every(bar => bar.getBoundingClientRect().width > 50)"));
    await screenshot('documentation-comparison');
    // A period stays visible when it starts left of the viewport.
    await evaluate("document.querySelector('[data-story-focus=parallel-date]').value = '0400-06-01'");
    await click('Go to date');
    await until(`document.querySelectorAll('.parallel-period').length === 2 &&
      !document.querySelector('.parallel-marker')`);
    await evaluate("document.querySelector('.parallel-period').click()");
    await until("document.querySelector('.parallel-entry-details:not([hidden]) .relation-target')");
    await evaluate("document.querySelector('.parallel-entry-details .relation-target').click()");
    await until(`${title}?.value === 'Bridge history'`);
    await evaluate(`[...document.querySelectorAll('.document-chip-label')]
      .find(item => item.textContent.startsWith('Fall of the bridge')).click()`);
    await until("document.querySelector('.event-documents button')");
    await evaluate("document.querySelector('.event-documents button').click()");
    await until(`${title}?.value === 'Bridge history'`);

    // Removing the targets leaves removable, unavailable references.
    let records = await run('records');
    const timeline = records.timelines.find(item => item.name === 'World history');
    const event = records.entities.find(item => item.type === 'event');
    const before = await readFile(file((await named('Bridge history')).id));
    await run('changeRecord', records.libraryId, 'timelines', timeline.id, timeline.revision, null);
    await run('changeRecord', records.libraryId, 'entities', event.id, event.revision, null);
    menu('View', 'Refresh');
    await until("document.querySelectorAll('.document-chip.is-unavailable').length === 2");
    assert.deepEqual(await readFile(file((await named('Bridge history')).id)), before);
    await clickAria(`Remove association: Unavailable record (${event.id})`);
    await waitFor(async () => (await named('Bridge history')).chronology.length === 2, 'removed');
    records = await run('records');
    assert.equal(records.entities.filter(item => item.type === 'event').length, 0);
    return;
  }

  if (scenario === 'documentation-conflicts') {
    const external = async (name, body) => {
      const document = await named(name);
      const text = await readFile(file(document.id), 'utf8');
      await writeFile(file(document.id), text.slice(0, text.indexOf('\n---\n') + 6) + body + '\n');
      return document.id;
    };
    await open('Bridge history');
    await mode('edit');
    const conflict = async (localText, externalText) => {
      await external('Bridge history', externalText);
      await setValue(editor, localText);
      await until(`!${feedback}.hidden`);
      assert.equal(await evaluate(`${editor}.value`), localText);
      assert.equal((await named('Bridge history')).body, externalText, 'the external file is not overwritten');
      await click('Review conflict');
      await until(dialog);
    };
    await conflict('mine one', 'theirs one');
    await inDialog('Continue editing');
    assert.equal(await evaluate(`${editor}.value`), 'mine one');
    await click('Review conflict');
    await inDialog('Use external version');
    await until(`${editor}.value === 'theirs one' && ${feedback}.hidden`);

    await conflict('mine two', 'theirs two');
    await inDialog('Keep local changes');
    await waitFor(async () => (await named('Bridge history')).body === 'mine two', 'keep local');
    await until(`${feedback}.hidden`);

    await conflict('mine three', 'theirs three');
    await inDialog('Save mine as new document');
    await waitFor(async () => (await stored()).filter(item => item.title === 'Bridge history').length === 2, 'copy');
    assert.deepEqual((await stored()).filter(item => item.title === 'Bridge history').map(item => item.body).sort(),
      ['mine three', 'theirs three']);

    // A clean document follows an external change on Refresh.
    const id = await evaluate("document.querySelector('.document-layout [aria-current=true]').dataset.documentId");
    const text = await readFile(file(id), 'utf8');
    await writeFile(file(id), text.replace('mine three', 'edited elsewhere'));
    menu('View', 'Refresh');
    await until(`${editor}.value === 'edited elsewhere'`);

    // External removal keeps the text and offers a replacement.
    await unlink(file(id));
    menu('View', 'Refresh');
    await until(`!${feedback}.hidden`);
    assert.equal(await evaluate(`${editor}.value`), 'edited elsewhere');
    await click('Review conflict');
    await inDialog('Create replacement');
    await waitFor(async () => (await stored()).some(item => item.body === 'edited elsewhere' && item.id !== id), 'replacement');

    // A failed write keeps the draft, and leaving asks before discarding it.
    await until(`${feedback}.hidden`);
    await setValue(editor, 'x'.repeat(1_000_001));
    await until(`!${feedback}.hidden`);
    await evaluate("document.getElementById('codex-tab-character').click()");
    await until(dialog);
    await inDialog('Cancel');
    assert.equal(await evaluate("document.getElementById('codex-tab-documentation').getAttribute('aria-selected')"), 'true');
    await setValue(editor, 'recovered');
    await waitFor(async () => (await stored()).some(item => item.body === 'recovered'), 'recovered after failure');
    return;
  }

  if (scenario === 'documentation-long') {
    // Textarea cost grows with the number of lines, so measure prose and a line-dense text separately.
    const prose = '## Heading\n\n' + 'A *synthetic* sentence about the harbour and its long, slow history. '.repeat(8) + '\n\n';
    const dense = '- one short line\n';
    const fill = (unit, size) => unit.repeat(Math.floor(size / unit.length));
    const texts = { Chronicle: fill(prose, 999_000), Ledger: fill(dense, 100_000) };
    const add = (title, body) => {
      const id = randomUUID();
      return writeFile(file(id), documentBytes(id, catalog.libraryId, { title, body, bookIds: [], chronology: [] }));
    };
    for (let i = 0; i < 500; i++) await add('Note ' + String(i).padStart(3, '0'), fill(prose, 2000));
    for (const [name, body] of Object.entries(texts)) await add(name, body);
    let started = Date.now();
    menu('View', 'Refresh');
    await until("document.querySelectorAll('.document-layout .entity-list-item').length >= 502");
    const listMs = Date.now() - started;
    const searchMs = await evaluate(`(() => {
      const search = document.querySelector('.document-layout .sidebar-search');
      const start = performance.now();
      search.value = 'slow history';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      const elapsed = performance.now() - start;
      search.value = '';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      return Math.round(elapsed);
    })()`);
    const measured = { documents: 502, listMs, searchMs };
    for (const [name, body] of Object.entries(texts)) {
      started = Date.now();
      await open(name);
      await mode('edit');
      const openMs = Date.now() - started;
      await focusEnd(editor);
      await evaluate(`${editor}.scrollTop = ${editor}.scrollHeight`);
      const top = await evaluate(`${editor}.scrollTop`);
      const times = [];
      for (let i = 0; i < 9; i++) {
        started = Date.now();
        await type('k');
        times.push(Date.now() - started);
      }
      times.sort((a, b) => a - b);
      await waitFor(async () => (await named(name)).body.endsWith('k'.repeat(9)), 'long save');
      assert.equal(await evaluate(`${editor}.selectionStart`), body.length + 9);
      assert.ok(Math.abs((await evaluate(`${editor}.scrollTop`)) - top) < 60, 'saving keeps the scroll position');
      started = Date.now();
      await mode('preview');
      await until(`${preview}.querySelector("h2, ul")`);
      measured[name] = { characters: body.length, lines: body.split('\n').length, openMs,
        keystrokeMedianMs: times[4], keystrokeMaxMs: times.at(-1), previewMs: Date.now() - started };
      await mode('edit');
      assert.ok(times[4] < 500, name + ' typing stays usable: ' + times[4] + ' ms');
    }
    console.log('MEASURE documentation ' + JSON.stringify(measured));
    return;
  }

  // Closing the window during a pending edit saves it first.
  await open('Winter customs');
  await focusEnd(editor);
  await type(' Saved on close.');
  const closed = once(window, 'closed');
  window.close();
  await closed;
}
