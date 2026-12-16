import assert from 'node:assert/strict';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

export async function checkFinalization({ evaluate, until, click, clickAria, menu, setTheme, setLanguage, setAppLanguage, run, setDispatch, command, portable }) {
  const nameInput = '.entry-name-input';
  const description = '.entry-description';
  const key = (selector, value, shift = false) => evaluate(`
    document.querySelector(${JSON.stringify(selector)}).dispatchEvent(new KeyboardEvent('keydown', {
      key: ${JSON.stringify(value)}, shiftKey: ${shift}, bubbles: true, cancelable: true
    }))`);
  const edit = (selector, value) => evaluate(`(() => {
    const input = document.querySelector(${JSON.stringify(selector)});
    input.value = ${JSON.stringify(value)};
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  const value = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).value`);
  const text = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).textContent`);
  const hasFeedback = phrase => until(`document.querySelector('.entry-feedback')?.textContent.includes(${JSON.stringify(phrase)})`);
  const noDialog = () => until("!document.querySelector('.codex-modal')");
  const review = async () => {
    await click('Review conflict');
    await until("document.querySelector('.codex-modal')");
  };

  await setAppLanguage('en');
  await until("document.documentElement.lang === 'en'");
  await evaluate("document.querySelector('.tile[aria-label=\"Natt över sjön\"]').click()");
  await until("document.querySelector('.codex-tab')");
  if (await evaluate("document.documentElement.lang === 'sv'")) {
    await setLanguage('en');
    await until("document.documentElement.lang === 'en'");
  }
  await click('Characters');
  await until("document.querySelector('.codex-sidebar')");
  await edit('.sidebar-search', '');
  await click('Åsa Öberg');
  assert.equal(await evaluate("document.activeElement !== document.querySelector('.entry-name-input')"), true);

  // Explicit click activates inline editing on the name; Enter commits and returns to passive state.
  await command('Emulation.setFocusEmulationEnabled', { enabled: true });
  const box = await evaluate(`(() => {
    const r = document.querySelector('.entry-name-input').getBoundingClientRect();
    return { x: Math.round(r.left + Math.min(r.width / 2, 40)), y: Math.round(r.top + r.height / 2) };
  })()`);
  await command('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await command('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  assert.equal(await evaluate("document.activeElement === document.querySelector('.entry-name-input')"), true);
  await key(nameInput, 'Enter');
  assert.equal(await evaluate("document.activeElement !== document.querySelector('.entry-name-input')"), true);

  const { libraryId, entities, relationships } = await run('records');
  const character = entities.find(item => item.name === 'Åsa Öberg');
  const originalCount = entities.length;
  assert.ok(relationships.some(edge => edge.entityIds.includes(character.id)));
  const file = path.join(portable, 'codices', libraryId, 'entities', character.id + '.json');
  const read = async () => JSON.parse(await readFile(file, 'utf8'));
  const externalEdit = async fields => writeFile(file, JSON.stringify({ ...await read(), ...fields }, null, 2) + '\n');

  await externalEdit({ description: 'External notes', aliases: ['External alias'] });
  await edit(description, 'My unsaved notes');
  await hasFeedback('Review conflict');
  assert.equal((await read()).description, 'External notes');
  menu('View', 'Refresh');
  await until("document.getElementById('status').textContent === '' && document.querySelector('.entry-feedback button')?.textContent === 'Review conflict'");
  assert.equal(await value(description), 'My unsaved notes');

  await review();
  assert.match(await text('.conflict-external'), /External notes/u);
  await click('Continue editing');
  await noDialog();
  assert.equal(await value(description), 'My unsaved notes');
  await edit(description, 'My revised notes');
  await review();
  await externalEdit({ name: 'External Name', description: 'New external notes' });
  await click('Keep local changes');
  await hasFeedback('changed again');
  assert.equal(await value(description), 'My revised notes');
  assert.equal((await read()).description, 'New external notes');

  // Change the file after the UI checked the revision but before the save reaches the store.
  const dispatched = Promise.withResolvers();
  const allowSave = Promise.withResolvers();
  setDispatch(async (operation, dispatch) => {
    if (operation === 'saveEntity') {
      dispatched.resolve();
      await allowSave.promise;
    }
    return dispatch();
  });
  await review();
  await click('Keep local changes');
  await dispatched.promise;
  await externalEdit({ name: 'Newest Name' });
  allowSave.resolve();
  await hasFeedback('Review conflict');
  setDispatch(undefined);
  assert.equal((await read()).name, 'Newest Name');
  assert.equal((await read()).description, 'New external notes');

  await review();
  await click('Keep local changes');
  await until("document.querySelector('.entry-name-input')?.value === 'Newest Name'");
  assert.equal((await read()).description, 'My revised notes');
  assert.deepEqual((await read()).aliases, ['External alias']);

  await externalEdit({ description: 'Accept this disk version' });
  await edit(description, 'Draft to discard explicitly');
  await hasFeedback('Review conflict');
  await review();
  await click('Accept external changes');
  await until("document.querySelector('.entry-description')?.value === 'Accept this disk version'");

  // Edits during an in-flight save remain pending across a failed post-write read.
  const inFlight = Promise.withResolvers();
  const finishWrite = Promise.withResolvers();
  let saveRequests = 0;
  let failRead = false;
  setDispatch(async (operation, dispatch) => {
    if (operation === 'saveEntity') {
      if (++saveRequests === 1) {
        inFlight.resolve();
        await finishWrite.promise;
      }
      const result = await dispatch();
      failRead = saveRequests === 1;
      return result;
    }
    if (operation === 'records' && failRead) {
      failRead = false;
      throw Object.assign(new Error('Synthetic catalog reload failure'), { code: 'unreadable' });
    }
    return dispatch();
  });

  await edit(description, 'First write');
  await inFlight.promise;
  await edit(nameInput, 'Edited during save');
  finishWrite.resolve();
  await hasFeedback('The write succeeded');
  assert.equal((await read()).description, 'First write');
  assert.equal((await read()).name, 'Newest Name');
  assert.equal(await value(nameInput), 'Edited during save');
  await edit(description, 'Edited after reload failed');
  await key(nameInput, 'Enter');
  assert.equal(saveRequests, 1);
  await click('Retry refresh');
  await until("document.querySelector('.codex-save-state')?.textContent === 'Saved' && document.querySelector('.entry-feedback')?.hidden");
  assert.equal(await evaluate("document.activeElement !== document.querySelector('.entry-name-input')"), true);
  setDispatch(undefined);
  assert.equal(saveRequests, 2);
  assert.equal((await read()).name, 'Edited during save');
  assert.equal((await read()).description, 'Edited after reload failed');

  // An unreadable record is held in conflict, then an explicitly replaced deletion gets a new ID.
  await writeFile(file, '{');
  await edit(description, 'Preserved when original is unavailable');
  await hasFeedback('Review conflict');
  await review();
  assert.match(await text('.codex-modal'), /cannot be read/u);
  await click('Continue editing');
  assert.equal(await readFile(file, 'utf8'), '{');
  assert.equal((await run('records')).entities.length, originalCount - 1);

  await unlink(file);
  menu('View', 'Refresh');
  await hasFeedback('original record is unavailable');
  assert.equal(await value(description), 'Preserved when original is unavailable');
  await review();
  assert.match(await text('.codex-modal'), /relationships will still refer to the original/u);
  await click('Continue editing');
  await noDialog();
  assert.equal((await run('records')).entities.length, originalCount - 1);
  await review();
  await click('Create replacement');
  await until("document.querySelector('.entity-list-item[aria-current=true] .entity-list-name')?.textContent === 'Edited during save'");
  const updated = await run('records');
  const replacement = updated.entities.find(item => item.name === 'Edited during save');
  assert.equal(replacement.description, 'Preserved when original is unavailable');
  assert.notEqual(replacement.id, character.id);
  assert.equal(updated.entities.length, originalCount);
  assert.deepEqual(updated.relationships, relationships);

  // The missing endpoint stays visible as an unresolved reference on the other record.
  const connection = relationships.find(edge => edge.entityIds.includes(character.id));
  const other = updated.entities.find(item => connection.entityIds.includes(item.id));
  const typeLabel = { character: 'Characters', location: 'Locations', object: 'Objects' };
  await click(typeLabel[other.type]);
  await click(other.name);
  assert.equal(await evaluate("document.activeElement !== document.querySelector('.entry-name-input')"), true);
  await until(`[...document.querySelectorAll('.entry-section')].some(section => section.textContent.includes(${JSON.stringify(character.id)}))`);

  // Arrow keys and Home/End move focus without changing the displayed tab.
  await evaluate("document.getElementById('codex-tab-character').focus()");
  await key('#codex-tab-character', 'ArrowRight');
  assert.equal(await evaluate('document.activeElement.id'), 'codex-tab-location');
  await key('#codex-tab-location', 'End');
  assert.equal(await evaluate('document.activeElement.id'), 'codex-tab-books');
  await key('#codex-tab-books', 'Home');
  assert.equal(await evaluate('document.activeElement.id'), 'codex-tab-character');
  await key('#codex-tab-character', 'ArrowLeft');
  assert.equal(await evaluate('document.activeElement.id'), 'codex-tab-books');
  await click('Objects');
  assert.deepEqual(await evaluate(`[
    document.activeElement.id,
    document.activeElement.getAttribute('aria-selected'),
    document.getElementById(document.activeElement.getAttribute('aria-controls')).getAttribute('aria-labelledby'),
    document.querySelectorAll('[role=tabpanel]:not([hidden])').length
  ]`), ['codex-tab-object', 'true', 'codex-tab-object', 1]);
  await evaluate("document.querySelector('.entity-list-item:not([aria-current])').focus()");
  const nextObject = await evaluate("document.querySelector('.entity-list-item:not([aria-current]) .entity-list-name').textContent");
  await command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  await command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await until(`document.querySelector('.entity-list-item[aria-current=true] .entity-list-name')?.textContent === ${JSON.stringify(nextObject)}`);
  assert.equal(await evaluate("document.activeElement === document.querySelector('.entity-list-item[aria-current=true]')"), true);
  assert.equal(await evaluate("document.activeElement !== document.querySelector('.entry-name-input')"), true);

  // A typed prefix creates a new category. Arrow selection can choose a longer suggestion.
  const swordfish = await run('changeRecord', libraryId, 'categories', null, null, { name: 'Swordfish' });
  menu('View', 'Refresh');
  await until("document.getElementById('status').textContent === ''");
  await clickAria('New object');
  await edit(nameInput, 'A category test object');
  await edit(description, 'Still unsaved');
  const category = '.category-input';
  await evaluate("document.querySelector('.category-input').focus()");
  await edit(category, 'Sword');
  await key(category, 'Enter');
  await until("[...document.querySelectorAll('.combobox-option')].length === 0 || document.querySelector('.combobox-menu').hidden");
  assert.ok((await run('records')).categories.some(item => item.name === 'Sword'));
  assert.equal(await value(description), 'Still unsaved');
  await edit(category, 'Swor');
  await key(category, 'ArrowDown');
  await key(category, 'ArrowDown');
  await key(category, 'Enter');
  assert.equal(await value(category), 'Swordfish');
  await click('Save');
  await until("document.querySelector('.entity-list-item[aria-current=true] .entity-list-name')?.textContent === 'A category test object'");

  // A nested dialog disables the lower modal, wraps Tab, and returns focus on Escape.
  await clickAria('Manage categories');
  await click('Manage categories');
  await until("document.querySelector('.category-manager-list')");
  const trigger = "[...document.querySelectorAll('.category-manager-row')].find(row => row.firstChild.textContent === 'Swordfish').querySelector('.danger')";
  await evaluate(`(${trigger}).focus(); (${trigger}).click();`);
  await until("document.querySelectorAll('.codex-modal').length === 2");
  assert.equal(await evaluate("document.querySelector('.modal-backdrop').inert"), true);
  await evaluate(`(${trigger}).focus()`);
  assert.equal(await evaluate("document.activeElement.textContent"), 'Cancel');
  const cancel = '.modal-backdrop:last-child .btn-quiet';
  const confirm = '.modal-backdrop:last-child .btn-danger';
  await key(cancel, 'Tab', true);
  assert.equal(await evaluate("document.activeElement.textContent"), 'Delete');
  await key(confirm, 'Tab');
  assert.equal(await evaluate("document.activeElement.textContent"), 'Cancel');
  await key(cancel, 'Escape');
  assert.equal(await evaluate(`document.activeElement === (${trigger})`), true);
  await evaluate(`(${trigger}).click()`);
  await until("document.querySelectorAll('.codex-modal').length === 2");
  await evaluate(`document.querySelector(${JSON.stringify(confirm)}).click()`);
  await until("!document.querySelector('.category-manager-list')?.textContent.includes('Swordfish')");
  await click('Close');
  await noDialog();
  assert.equal(await evaluate("document.activeElement.getAttribute('aria-label')"), 'Manage categories');
  assert.match(await value(category), new RegExp(swordfish, 'u'));
  assert.equal((await run('records')).entities.find(item => item.name === 'A category test object').categoryId, swordfish);

  await command('DOM.enable');
  await command('CSS.enable');
  for (const [appTheme, manuscriptAppearance, cssClass] of [['Dark', 'Paper', ''], ['Dark', 'Follow', 'manuscript-dark'], ['Light', 'Follow', 'light']]) {
    const theme = `${appTheme}+${manuscriptAppearance}`;
    await setTheme(appTheme, manuscriptAppearance);
    const applied = cssClass ? `document.body.classList.contains('${cssClass}')` :
      "!document.body.classList.contains('manuscript-dark') && !document.body.classList.contains('light')";
    await until(`(${applied}) && !document.querySelector('.codex-tab:disabled')`);
    const { root } = await command('DOM.getDocument');
    for (const selector of ['.entry-name-input', '.category-input', '#codex-tab-object']) {
      const { nodeId } = await command('DOM.querySelector', { nodeId: root.nodeId, selector });
      await command('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['focus', 'focus-visible'] });
      const indicator = await evaluate(`(() => {
        const input = document.querySelector(${JSON.stringify(selector)});
        const style = getComputedStyle(input);
        return [style.outlineStyle, style.outlineWidth];
      })()`);
      assert.deepEqual(indicator, ['solid', '2px'], `${theme} ${selector} focus indicator`);
      await command('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
    }
  }
  await command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  assert.equal(await evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches"), true);
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.disclosure-arrow')).transitionDuration"), '0s');
}
