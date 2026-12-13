import assert from 'node:assert/strict';
import { once } from 'node:events';
import { app } from 'electron';

export async function checkShutdown({ scenario, evaluate, until, click, clickAria, run, window, setDispatch }) {
  await window.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
  await clickAria('The Salt Archive');
  const dialog = "document.querySelector('.modal-backdrop:last-child .codex-modal')";
  const discard = dialog + "?.querySelector('.btn-danger')";
  const setTitle = (selector, value) => evaluate(`(() => {
    const input = document.querySelector(${JSON.stringify(selector)});
    input.focus();
    input.value = ${JSON.stringify(value)};
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  const cancel = async () => {
    await evaluate(dialog + ".querySelector('.btn-quiet').click()");
    await until(`!${dialog} && !document.getElementById('bookshelf-view').inert`);
    assert.equal(window.isDestroyed(), false);
  };

  if (scenario === 'shutdown-window') {
    await click('Characters');
    await clickAria('New character');
    const name = 'Lantern apprentice';
    await setTitle('.entry-name-input', name);
    window.close();
    await until(discard);
    assert.equal(await evaluate(discard + '.textContent'), 'Discard');
    await cancel();
    assert.equal(await evaluate("document.activeElement.value"), name);
    assert.ok(!(await run('records')).entities.some(item => item.name === name));

    const started = Promise.withResolvers();
    const publish = Promise.withResolvers();
    setDispatch(async (operation, dispatch) => {
      if (operation === 'saveEntity') {
        started.resolve();
        await publish.promise;
      }
      return dispatch();
    });
    try {
      await click('Save');
      await started.promise;
      const closed = once(window, 'closed');
      let quitRequested = false;
      app.once('before-quit', () => { quitRequested = true; });
      window.close();
      await until("document.getElementById('bookshelf-view').inert");
      assert.equal(window.isDestroyed(), false);
      assert.ok(!(await run('records')).entities.some(item => item.name === name));
      publish.resolve();
      await closed;
      if (process.platform === 'darwin') assert.equal(quitRequested, false);
      assert.equal((await run('records')).entities.filter(item => item.name === name).length, 1);
    } finally {
      publish.resolve();
      setDispatch(undefined);
    }
    return;
  }

  if (scenario === 'shutdown-timeline-writes') {
    await click('Timeline');
    await until("document.querySelector('[data-story-focus=timeline-select]')?.value === 'main'");
    const { entities } = await run('records');
    const event = entities.find(item => item.name === 'First beacon');
    const action = `[...document.querySelectorAll('.story-timeline-entry')]
      .find(row => row.querySelector('.story-entry-title').textContent === 'First beacon')
      .querySelector('.timeline-row-menu-btn')`;
    await evaluate(`(${action}).click()`);
    await click('Add to timeline');
    await until(`${dialog}?.querySelector('.timeline-choice input')`);
    const destinations = ['Dynasties', 'Council and envoys'];
    await evaluate(`[...${dialog}.querySelectorAll('.timeline-choice')]
      .filter(label => ${JSON.stringify(destinations)}.includes(label.textContent))
      .forEach(label => label.querySelector('input').click())`);

    const started = destinations.map(() => Promise.withResolvers());
    const publish = destinations.map(() => Promise.withResolvers());
    let writes = 0;
    setDispatch(async (operation, dispatch, args) => {
      if (operation === 'changeRecord' && args[1] === 'timelines') {
        const index = writes++;
        started[index].resolve();
        await publish[index].promise;
      }
      return dispatch();
    });
    try {
      await click('Add');
      await started[0].promise;
      const closed = once(window, 'closed');
      window.close();
      // Keep the first write pending while Chromium processes the close request.
      await evaluate('document.readyState');
      publish[0].resolve();
      await Promise.race([started[1].promise, closed.then(() => assert.fail('Closed before the second membership write'))]);
      assert.equal(window.isDestroyed(), false);
      publish[1].resolve();
      await closed;
      const { timelines } = await run('records');
      for (const name of destinations) assert.ok(timelines.find(item => item.name === name).entryIds.includes(event.id));
      assert.equal(writes, 2);
    } finally {
      publish.forEach(gate => gate.resolve());
      setDispatch(undefined);
    }
    return;
  }

  await click('Timeline');
  const timeline = (await run('records')).timelines.find(item => item.name === 'Foundations');
  await evaluate(`(() => {
    const selector = document.querySelector('[data-story-focus="timeline-select"]');
    selector.value = ${JSON.stringify(timeline.id)};
    selector.dispatchEvent(new Event('change'));
  })()`);
  await click('+ Add event');
  const name = 'A fog bell sounds';
  await setTitle('.timeline-quick-title', name);
  app.quit();
  await until(discard);
  assert.equal(await evaluate(discard + '.textContent'), 'Discard');
  await cancel();
  assert.equal(await evaluate("document.activeElement.value"), name);
  assert.ok(!(await run('records')).entities.some(item => item.name === name));

  setDispatch((operation, dispatch) => {
    if (operation === 'changeRecord') {
      throw Object.assign(new Error('Synthetic shutdown membership failure'), { code: 'conflict' });
    }
    return dispatch();
  });
  try {
    await click('Add');
    await until("document.querySelector('.timeline-quick-feedback.is-error')?.textContent.includes('timeline membership could not be saved')");
  } finally {
    setDispatch(undefined);
  }
  const saved = (await run('records')).entities.find(item => item.name === name);
  assert.ok(saved);
  app.quit();
  await until(discard);
  assert.equal(await evaluate(discard + '.textContent'), 'Leave event');
  await cancel();
  assert.equal(await evaluate("document.querySelector('.timeline-quick-title').value"), name);
  assert.equal(await evaluate("document.activeElement.textContent"), 'Retry timeline membership');

  const closed = once(window, 'closed');
  const quitting = once(app, 'will-quit');
  app.quit();
  await until(discard);
  await evaluate(discard + '.click()');
  await Promise.all([closed, quitting]);
  const catalog = await run('records');
  assert.deepEqual(catalog.entities.filter(item => item.name === name).map(item => item.id), [saved.id]);
  assert.ok(!catalog.timelines.find(item => item.id === timeline.id).entryIds.includes(saved.id));
}
