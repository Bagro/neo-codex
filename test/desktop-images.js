import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { savedCodices } from './fixture.js';
import { inspectImage, preferredBytes, storedBytes } from '../src/main/image-format.js';
import { optimizeImage } from '../src/main/image-import.js';

async function syntheticImages(evaluate, directory) {
  const fixtures = [
    ['portrait.jpg', 'image/jpeg', 620, 800, 'portrait'],
    ['harbour.png', 'image/png', 1800, 900, 'harbour'],
    ['lantern.webp', 'image/webp', 650, 540, 'lantern'],
    ['ivory.png', 'image/png', 440, 640, 'ivory'],
    ['midnight.png', 'image/png', 440, 640, 'midnight'],
    ['noise.png', 'image/png', 2000, 1500, 'noise']
  ];
  const paths = {};
  for (const [file, type, width, height, scene] of fixtures) {
    const encoded = await evaluate(`(${drawFixture})(...${JSON.stringify([type, width, height, scene])})`);
    const data = Buffer.from(encoded, 'base64');
    paths[scene] = path.join(directory, file);
    await writeFile(paths[scene], data);
  }
  return paths;
}

function drawFixture(type, width, height, scene) {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.scale(width / 600, height / 800);
  function polygon(fill, points) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.closePath();
    ctx.fill();
  }
  function disk(fill, x, y, rx, ry) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI);
    ctx.fill();
  }
  if (scene === 'noise') {
    const pixels = ctx.createImageData(width, height);
    let seed = 41;
    for (let i = 0; i < pixels.data.length; i += 4) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      pixels.data[i] = seed >>> 24;
      pixels.data[i + 1] = seed >>> 16;
      pixels.data[i + 2] = seed >>> 8;
      pixels.data[i + 3] = 255;
    }
    ctx.putImageData(pixels, 0, 0);
  } else if (scene === 'portrait') {
    polygon('#dbb98d', [[0, 0], [600, 0], [600, 800], [0, 800]]);
    disk('#e8cd9d', 300, 324, 218, 228);
    polygon('#343f4d', [[42, 800], [106, 617], [204, 566], [385, 566], [494, 617], [560, 800]]);
    disk('#523f35', 300, 330, 141, 188);
    polygon('#a5654d', [[244, 435], [353, 435], [382, 573], [299, 643], [217, 573]]);
    disk('#c48966', 300, 371, 111, 150);
    polygon('#523f35', [[170, 321], [191, 226], [299, 201], [415, 257], [423, 337], [309, 270], [239, 322]]);
    disk('#403836', 259, 365, 8, 6);
    disk('#403836', 345, 365, 8, 6);
    polygon('#90563f', [[290, 440], [323, 437], [313, 448], [292, 448]]);
    polygon('#966746', [[204, 561], [298, 643], [390, 558], [419, 580], [318, 722], [278, 722], [177, 582]]);
  } else if (scene === 'lantern') {
    disk('#ddb777', 300, 434, 230, 307);
    polygon('#4e493e', [[166, 664], [435, 664], [448, 716], [151, 716]]);
    polygon('#6c5e40', [[190, 665], [213, 301], [387, 301], [410, 665]]);
    polygon('#fbdf96', [[218, 627], [238, 323], [362, 323], [381, 627]]);
    polygon('#cd7552', [[280, 553], [268, 501], [311, 399], [329, 503], [317, 553]]);
    polygon('#4e493e', [[175, 300], [224, 230], [375, 230], [424, 300]]);
    ctx.strokeStyle = '#4e493e';
    ctx.lineWidth = 17;
    ctx.beginPath();
    ctx.arc(300, 190, 53, Math.PI, 0);
    ctx.stroke();
  } else {
    const light = scene === 'ivory' || scene === 'harbour';
    polygon(light ? '#f3e7d0' : '#212d40', [[0, 0], [600, 0], [600, 800], [0, 800]]);
    disk(light ? '#dba765' : '#dfb47a', 408, 214, 70, 76);
    polygon(light ? '#aab4a9' : '#4e6067', [[0, 485], [116, 333], [226, 479], [336, 321], [600, 546], [600, 800], [0, 800]]);
    polygon(light ? '#627d80' : '#344858', [[0, 513], [172, 463], [269, 555], [435, 501], [600, 549], [600, 800], [0, 800]]);
    polygon(light ? '#345c63' : '#172b35', [[0, 681], [143, 596], [250, 619], [368, 718], [600, 667], [600, 800], [0, 800]]);
    for (let i = 0; i < 10; i++) {
      const left = (i * 127 + 42) % 530;
      const top = 574 + (i * 23) % 188;
      polygon('#b5beb2', [[left, top], [left + 42 + i, top], [left + 33, top + 3], [left, top + 3]]);
    }
  }
  return canvas.convertToBlob({ type, quality: 0.94 }).then(async blob =>
    new Uint8Array(await blob.arrayBuffer()).toBase64());
}

export async function checkImages({ scenario, evaluate, until, click, clickAria, menu, setTheme, setLanguage, setAppLanguage, run, window, resize, setPicker }) {
  const debug = window.webContents.debugger;
  await debug.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
  const press = async (key, code, windowsVirtualKeyCode) => {
    for (const type of ['keyDown', 'keyUp']) {
      await debug.sendCommand('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode });
    }
  };
  const profile = process.env.NEO_CODEX_TEST_PROFILE;
  const { codex: root } = JSON.parse(await readFile(path.join(profile, 'settings.json')));
  const { id: libraryId } = JSON.parse(await readFile(path.join(root, 'library.json'), 'utf8'));
  const { id } = (await savedCodices(root)).find(item => item.name === 'Copper Coast');
  const codexDirectory = path.join(root, 'codices', id);
  const state = async () => JSON.parse(await readFile(path.join(codexDirectory, 'codex.json'), 'utf8'));
  const managed = path.join(codexDirectory, 'images');
  const entityFile = (entityId, imageId) => path.join(managed, `${id}.${entityId}.${imageId}.webp`);
  const jq = selector => `document.querySelector(${JSON.stringify(selector)})`;
  const select = label => click(label);
  const name = jq('.entry-name-input');
  const reference = jq('.entry-reference-image img');
  const openCoast = () => clickAria('Copper Coast');
  const entity = async name => (await run('records')).entities.find(record => record.name === name);
  const shot = async file => {
    const directory = process.env.NEO_CODEX_TEST_SCREENSHOTS;
    if (!directory) return;
    await mkdir(directory, { recursive: true });
    await evaluate('document.fonts.ready.then(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))');
    const capture = await window.webContents.capturePage();
    assert.ok(!capture.isEmpty());
    await writeFile(path.join(directory, 'phase8-' + file + '.png'), capture.toPNG());
  };

  if (scenario === 'phase8-returning') {
    await until(`${jq('.has-custom-cover')} && document.documentElement.lang === 'en'`);
    await openCoast();
    await select('Characters');
    await select('Mira Vale');
    await until(`${reference}?.naturalWidth === 620`);
    const record = await entity('Mira Vale');
    const original = await readFile(entityFile(record.id, record.imageId));
    assert.deepEqual(inspectImage(original, { managed: true }), { type: 'image/webp', width: 620, height: 800 });

    // Hold the real image operation inside the picker while requesting orderly close.
    const started = Promise.withResolvers();
    const allow = Promise.withResolvers();
    setPicker(async () => {
      started.resolve();
      await allow.promise;
      return { filePaths: [path.join(profile, 'synthetic', 'ivory.png')] };
    });
    try {
      await evaluate(jq('.entry-menu-btn') + '.click()');
      await select('Replace image');
      await started.promise;
      const closed = once(window, 'closed');
      window.close();
      await until(`${jq('#bookshelf-view')}.inert`);
      assert.equal(window.isDestroyed(), false);
      assert.deepEqual(await readFile(entityFile(record.id, record.imageId)), original);
      allow.resolve();
      await closed;
      const saved = await entity('Mira Vale');
      assert.notEqual(saved.imageId, record.imageId);
      await assert.rejects(readFile(entityFile(record.id, record.imageId)), { code: 'ENOENT' });
      assert.equal(inspectImage(await readFile(entityFile(record.id, saved.imageId)), { managed: true }).width, 440);
    } finally {
      allow.resolve();
    }
    return;
  }

  await until(jq('.codex-tile[aria-label="Copper Coast"]'));
  const directory = path.join(profile, 'synthetic');
  await mkdir(directory);
  const paths = await syntheticImages(evaluate, directory);
  const originals = new Map(await Promise.all(Object.values(paths).map(async file => [file, await readFile(file)])));
  const mislabeled = path.join(directory, 'rotated.png');
  const exif = Buffer.from('ffe1002245786966000049492a0008000000010012010300010000000600000000000000', 'hex');
  const jpeg = originals.get(paths.portrait);
  await writeFile(mislabeled, Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)]));
  const oriented = await optimizeImage(mislabeled);
  assert.deepEqual(inspectImage(oriented, { managed: true }), { type: 'image/webp', width: 800, height: 620 });
  assert.doesNotMatch(oriented.toString('latin1'), /EXIF|GPS|ICCP|XMP /u);
  const corrupt = path.join(directory, 'corrupt.jpg');
  await writeFile(corrupt, jpeg.subarray(0, 200));
  await assert.rejects(optimizeImage(corrupt), { code: 'imageInvalid' });
  const corruptPng = path.join(directory, 'corrupt.png');
  const malformedPixels = Buffer.from(originals.get(paths.harbour));
  const idat = malformedPixels.indexOf('IDAT');
  assert.ok(idat >= 12);
  malformedPixels.fill(0, idat + 4, idat + 4 + malformedPixels.readUInt32BE(idat - 4));
  assert.equal(inspectImage(malformedPixels).type, 'image/png');
  await writeFile(corruptPng, malformedPixels);
  await assert.rejects(optimizeImage(corruptPng), { code: 'imageInvalid' });

  const noise = await optimizeImage(paths.noise);
  assert.ok(noise.length <= storedBytes);
  const noiseSize = inspectImage(noise, { managed: true });
  assert.equal(noiseSize.width / noiseSize.height, 4 / 3);
  assert.ok(noiseSize.width <= 1600);
  const initialNoise = await evaluate(`(async () => {
    const bytes = Uint8Array.fromBase64(${JSON.stringify(originals.get(paths.noise).toString('base64'))});
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(1600, 1200);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, 1600, 1200);
    bitmap.close();
    return (await canvas.convertToBlob({ type: 'image/webp', quality: 0.85 })).size;
  })()`);
  assert.ok(initialNoise > preferredBytes && noise.length < initialNoise);
  console.log(`Phase 8 optimization: high-entropy PNG ${originals.get(paths.noise).length} B, first WebP ${initialNoise} B, stored ${noise.length} B (${noiseSize.width}×${noiseSize.height}); oriented JPEG ${oriented.length} B`);

  let fileToPick;
  setPicker(async options => {
    assert.ok(options.properties.includes('openFile'));
    return fileToPick ? { filePaths: [fileToPick] } : { canceled: true, filePaths: [] };
  });
  const imageAction = async (label, file) => {
    fileToPick = file;
    await evaluate(jq('.entry-menu-btn') + '.click()');
    await select(label);
  };
  const rendered = width => until(`${reference}?.naturalWidth === ${width} && !${jq('.entry-reference-image')}.hidden`);
  await openCoast();
  await select('Characters');
  await select('Mira Vale');
  await until(`${name}?.value === 'Mira Vale'`);
  assert.equal(await evaluate(`!${jq('.entry-reference-image')} && document.activeElement !== ${name}`), true);
  await shot('character-plain');
  await imageAction('Add image');
  await until(`!${jq('.codex-layout')}.inert`);
  assert.equal((await entity('Mira Vale')).imageId, undefined);
  await assert.rejects(readdir(managed), { code: 'ENOENT' });

  for (const [tab, title, first, final, width, capture] of [
    ['Characters', 'Mira Vale', paths.ivory, paths.portrait, 620, 'character'],
    ['Locations', 'Copper Inlet', paths.midnight, paths.harbour, 1600, 'location'],
    ['Objects', 'Signal Lantern', paths.portrait, paths.lantern, 650, 'object']
  ]) {
    await select(tab);
    await select(title);
    await until(`${name}.value === ${JSON.stringify(title)}`);
    await imageAction('Add image', first);
    await until(`${reference}?.naturalWidth > 0`);
    const previous = await entity(title);
    const previousFile = entityFile(previous.id, previous.imageId);
    await imageAction('Replace image', final);
    await rendered(width);
    const replacement = await entity(title);
    await assert.rejects(readFile(previousFile), { code: 'ENOENT' });
    const optimized = await readFile(entityFile(replacement.id, replacement.imageId));
    const { width: storedWidth, height: storedHeight } = inspectImage(optimized, { managed: true });
    const input = originals.get(final);
    const { width: inputWidth, height: inputHeight } = inspectImage(input);
    assert.ok(Math.abs(storedWidth / storedHeight - inputWidth / inputHeight) < 0.002);
    assert.ok(storedWidth <= inputWidth && storedHeight <= inputHeight);
    console.log(`Phase 8 ${capture}: ${input.length} B → ${optimized.length} B (${storedWidth}×${storedHeight})`);
    const layout = await evaluate(`(() => {
      const header = document.querySelector('.entry-header');
      const nameEl = document.querySelector('.entry-name-input');
      const metaEl = document.querySelector('.entry-meta');
      const menuEl = document.querySelector('.entry-menu-btn');
      const wrap = document.querySelector('.entry-reference-image');
      const img = wrap.querySelector('img');
      const desc = document.querySelector('.entry-description-wrap');
      return {
        inHeader: header.contains(wrap),
        header: header.getBoundingClientRect().toJSON(),
        name: nameEl.getBoundingClientRect().toJSON(),
        meta: metaEl.getBoundingClientRect().toJSON(),
        menu: menuEl.getBoundingClientRect().toJSON(),
        img: img.getBoundingClientRect().toJSON(),
        desc: desc.getBoundingClientRect().toJSON()
      };
    })()`);
    assert.equal(layout.inHeader, true);
    assert.ok(layout.img.width >= 150 && layout.img.width <= 200);
    assert.ok(Math.abs(layout.img.width / layout.img.height - storedWidth / storedHeight) < 0.02);
    assert.ok(layout.img.left >= layout.menu.right);
    assert.ok(layout.name.right <= layout.menu.left);
    assert.ok(layout.meta.top - layout.name.bottom <= 20);
    assert.ok(layout.desc.top >= layout.header.bottom);
    assert.ok(layout.desc.width >= layout.header.width - 2);
    await shot(capture);
    await imageAction('Remove image');
    await until(`!${jq('.entry-reference-image')}`);
    await assert.rejects(readFile(entityFile(replacement.id, replacement.imageId)), { code: 'ENOENT' });
    await imageAction('Add image', final);
    await rendered(width);
  }

  const alpha = await evaluate(`(async () => {
    const canvas = new OffscreenCanvas(1,1);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(${reference}, 0, 0);
    return ctx.getImageData(0,0,1,1).data[3];
  })()`);
  assert.equal(alpha, 0);
  const lantern = await entity('Signal Lantern');
  const file = entityFile(lantern.id, lantern.imageId);
  const held = file + '.held';
  await rename(file, held);
  await select('Locations');
  await select('Objects');
  await until(`${name}.value === 'Signal Lantern' && ${jq('.entry-reference-image')}.textContent.includes('unavailable')`);
  const description = jq('.entry-description');
  await evaluate(`${description}.value = 'Edited while file was missing';
    ${description}.dispatchEvent(new Event('input')); ${description}.dispatchEvent(new Event('blur'))`);
  await until(`${jq('.entry-description')}.value === 'Edited while file was missing'`);
  await writeFile(file, 'invalid image');
  await select('Retry');
  await until(`${jq('.entry-reference-image')}.textContent.includes('unavailable')`);
  await rename(held, file);
  await select('Retry');
  await rendered(650);
  assert.equal((await entity('Signal Lantern')).description, 'Edited while file was missing');

  await select('Characters');
  await select('Mira Vale');
  await rendered(620);
  await evaluate(`(() => {
    const input = document.querySelector('.entry-name-input');
    input.value = 'Mira Margareta Alexandra Vale of the Copper Signal Station';
  })()`);
  const longLayout = await evaluate(`(() => ({
    name: document.querySelector('.entry-name-input').getBoundingClientRect().toJSON(),
    menu: document.querySelector('.entry-menu-btn').getBoundingClientRect().toJSON(),
    img: document.querySelector('.entry-reference-image img').getBoundingClientRect().toJSON(),
    meta: document.querySelector('.entry-meta').getBoundingClientRect().toJSON()
  }))()`);
  assert.ok(longLayout.name.height > 44);
  assert.ok(longLayout.name.right <= longLayout.menu.left);
  assert.ok(longLayout.menu.right <= longLayout.img.left);
  assert.ok(longLayout.meta.top >= longLayout.name.bottom);
  await resize(440, 720);
  await until('window.innerWidth <= 460');
  const narrowLayout = await evaluate(`(() => {
    const scroll = document.querySelector('.codex-detail-scroll');
    const header = document.querySelector('.entry-header');
    const nameEl = document.querySelector('.entry-name-input');
    const img = document.querySelector('.entry-reference-image img');
    const desc = document.querySelector('.entry-description-wrap');
    return {
      overflow: scroll.scrollWidth > scroll.clientWidth + 1,
      header: header.getBoundingClientRect().toJSON(),
      name: nameEl.getBoundingClientRect().toJSON(),
      img: img.getBoundingClientRect().toJSON(),
      desc: desc.getBoundingClientRect().toJSON()
    };
  })()`);
  assert.equal(narrowLayout.overflow, false);
  assert.ok(narrowLayout.img.top >= narrowLayout.name.bottom);
  assert.ok(narrowLayout.desc.top >= narrowLayout.header.bottom);
  assert.ok(narrowLayout.img.width <= 180);
  await resize(1060, 760);
  await until('window.innerWidth >= 1000');
  await evaluate(`(() => {
    const input = document.querySelector('.entry-name-input');
    input.value = 'Mira Vale';
  })()`);
  await evaluate(jq('.reference-image-trigger') + '.focus()');
  assert.ok(await evaluate(`document.activeElement === ${jq('.reference-image-trigger')}`));
  await press(' ', 'Space', 32);
  await until(`${jq('.image-preview img')}?.naturalWidth === 620`);
  assert.ok(await evaluate(`${jq('.image-preview img')}.height > ${reference}.height`));
  await shot('preview');
  const previewFocus = await evaluate(`(() => {
    const focused = document.activeElement;
    focused.dataset.testPreviewFocus = 'true';
    return ${jq('.image-preview')}.contains(focused);
  })()`);
  assert.equal(previewFocus, true);
  menu(...(process.platform === 'darwin' ? ['NEO Codex', 'Settings'] : ['Edit', 'Settings']));
  await until(jq('.settings-modal'));
  assert.equal(await evaluate(`Boolean(${jq('.image-preview')}.closest('.modal-backdrop').inert)`), true);
  await press('Escape', 'Escape', 27);
  await until(`!${jq('.settings-modal')} && document.activeElement === ${jq('[data-test-preview-focus]')}`);
  await press('Escape', 'Escape', 27);
  await until(`!${jq('.image-preview')} && document.activeElement === ${jq('.reference-image-trigger')}`);

  for (const [label, appTheme, manuscriptAppearance, selector] of [
    ['paper', 'Dark', 'Paper', 'body:not(.manuscript-dark, .light)'],
    ['night', 'Dark', 'Follow', 'body.manuscript-dark'],
    ['light', 'Light', 'Follow', 'body.light']
  ]) {
    await setTheme(appTheme, manuscriptAppearance);
    await until(jq(selector));
    await rendered(620);
    await setLanguage('sv');
    await until("document.documentElement.lang === 'sv'");
    await evaluate(jq('.entry-menu-btn') + '.click()');
    await until(`[...document.querySelectorAll('.pop-menu button')].some(item => item.textContent === 'Byt bild')`);
    await evaluate(`${jq('.pop-menu')}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await shot('character-' + label + '-sv');
    await setLanguage('en');
    await until("document.documentElement.lang === 'en'");
  }

  await select('⇤ Bookshelf');
  const coverAction = async (codex, label, file) => {
    fileToPick = file;
    const frame = `${jq(`.codex-tile[aria-label="${codex}"]`)}?.parentElement`;
    await until(`${frame}?.querySelector('.card-menu-btn')?.disabled === false`);
    await evaluate(`${frame}.querySelector('.card-menu-btn').click()`);
    await select('Codex settings');
    await until("document.querySelector('.settings-modal')");
    if (['Show Codex name', 'Show book icon'].includes(label)) {
      const check = `[...document.querySelectorAll('.settings-modal .settings-check')].find(l => l.textContent === ${JSON.stringify(label)})?.querySelector('input')`;
      await until(`(${check})?.disabled === false`);
      await evaluate(`(${check}).click()`);
      await until(`(${check})?.disabled === false`);
    } else {
      await select(label);
      await until("!document.querySelector('.settings-modal .codex-modal-actions button:disabled')");
    }
    await evaluate("document.querySelector('.settings-modal .codex-modal-actions button:last-child').click()");
    await until("!document.querySelector('.settings-modal')");
  };
  const cover = jq('.codex-tile[aria-label="Copper Coast"]');
  const visibility = (name, icon, tile = cover) => until(`${tile}?.parentElement.classList.contains('has-custom-cover')
    && ${tile}.querySelector('.codex-tile-title').hidden === ${!name}
    && ${tile}.querySelector('.codex-book-icon').hasAttribute('hidden') === ${!icon}`);
  const foreign = await evaluate(`window.codex.managedImage(${JSON.stringify(libraryId)}, ${JSON.stringify(id)}, ${JSON.stringify(lantern.id)}, ${JSON.stringify(lantern.imageId)})`);
  assert.equal(foreign.error, 'conflict');
  await coverAction('Copper Coast', 'Add cover image', paths.ivory);
  await visibility(true, false);
  await coverAction('Copper Coast', 'Show book icon');
  await visibility(true, true);
  await coverAction('Copper Coast', 'Show Codex name');
  await visibility(false, true);
  await coverAction('Copper Coast', 'Show book icon');
  await visibility(false, false);
  assert.deepEqual(await evaluate(`[${cover}.getAttribute('aria-label'), ${cover}.title]`), ['Copper Coast', 'Copper Coast']);
  const before = (await state()).cover.imageId;
  await coverAction('Copper Coast', 'Replace cover image', paths.midnight);
  await until(`${cover}.querySelector('.codex-cover-image')?.naturalWidth && !${cover}.disabled`);
  await visibility(false, false);
  assert.notEqual((await state()).cover.imageId, before);
  assert.ok(!(await readdir(managed)).includes(`${id}.cover.${before}.webp`));
  await coverAction('Copper Coast', 'Remove cover image');
  await until(`${cover} && !${cover}.querySelector('.codex-cover-image') && !${cover}.disabled`);
  assert.equal(await evaluate(`${cover}.querySelector('.codex-book-icon').hasAttribute('hidden')`), false);
  await coverAction('Copper Coast', 'Add cover image', paths.ivory);
  await visibility(true, false);
  const midnight = jq('.codex-tile[aria-label="Midnight Archive"]');
  await coverAction('Midnight Archive', 'Add cover image', paths.midnight);
  await visibility(true, false, midnight);
  await coverAction('Midnight Archive', 'Show book icon');
  await visibility(true, true, midnight);
  await shot('bookshelf-both-overlays');
  await coverAction('Midnight Archive', 'Show Codex name');
  await visibility(false, true, midnight);
  await shot('bookshelf-light');
  const coverFile = path.join(managed, `${id}.cover.${(await state()).cover.imageId}.webp`);
  await rename(coverFile, coverFile + '.held');
  menu('View', 'Refresh');
  await until(`${cover}.parentElement.parentElement.textContent.includes('Cover image unavailable')`);
  assert.equal(await evaluate(`${cover}.querySelector('.codex-book-icon').hasAttribute('hidden')`), false);
  await rename(coverFile + '.held', coverFile);
  menu('View', 'Refresh');
  const checkCoverStyle = async (tileSelector, expectedClass) => {
    const styles = await evaluate(`(() => {
      const tile = document.querySelector(${JSON.stringify(tileSelector)});
      const title = tile.querySelector('.codex-tile-title');
      const rect = tile.getBoundingClientRect();
      const cs = getComputedStyle(title);
      return {
        hasClass: tile.classList.contains(${JSON.stringify(expectedClass)}),
        bg: cs.backgroundColor,
        color: cs.color,
        shadow: cs.textShadow,
        width: Math.round(rect.width),
        height: Math.round(rect.height)
      };
    })()`);
    assert.equal(styles.hasClass, true);
    assert.equal(styles.bg, 'rgba(0, 0, 0, 0)');
    assert.equal(styles.color, expectedClass === 'is-cover-light' ? 'rgb(248, 246, 241)' : 'rgb(24, 22, 19)');
    assert.notEqual(styles.shadow, 'none');
    assert.deepEqual([styles.width, styles.height], [176, 254]);
  };
  await visibility(true, false);
  await checkCoverStyle('.codex-tile[aria-label="Copper Coast"]', 'is-cover-dark');
  await checkCoverStyle('.codex-tile[aria-label="Midnight Archive"]', 'is-cover-light');
  await setTheme('Dark', 'Follow');
  await until(jq('body.manuscript-dark'));
  await visibility(true, false);
  await visibility(false, true, midnight);
  await checkCoverStyle('.codex-tile[aria-label="Copper Coast"]', 'is-cover-dark');
  await checkCoverStyle('.codex-tile[aria-label="Midnight Archive"]', 'is-cover-light');
  await shot('bookshelf-night');
  await setTheme('Dark', 'Paper');
  await until(jq('body:not(.manuscript-dark, .light)'));
  await visibility(true, false);
  await visibility(false, true, midnight);
  await checkCoverStyle('.codex-tile[aria-label="Copper Coast"]', 'is-cover-dark');
  await checkCoverStyle('.codex-tile[aria-label="Midnight Archive"]', 'is-cover-light');
  await shot('bookshelf-paper');
  await setAppLanguage('sv');
  await until("document.documentElement.lang === 'sv'");
  await visibility(true, false);
  await visibility(false, true, midnight);
  await shot('bookshelf-paper-sv');
  await setAppLanguage('en');
  await until("document.documentElement.lang === 'en'");
  for (const [source, bytes] of originals) assert.deepEqual(await readFile(source), bytes);
}
