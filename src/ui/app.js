import { dress, fitImage, plan } from './cover.js';
import { formatChapterLabel } from './occurrences.js';
import { parseProse } from './prose.js';
import { createWorkspaceMenu } from './workspace-menu.js';
import { openWorkspaceModal, confirmWorkspaceModal } from './workspace-modal.js';
import { createWorkspace } from './workspace.js';

const $ = id => document.getElementById(id);
const content = $('content');
const status = $('status');
const catalogs = Object.fromEntries(await Promise.all(['en', 'sv'].map(async language =>
  [language, await (await fetch(`locales/${language}.json`)).json()])));
let language = navigator.languages[0]?.toLowerCase().split('-')[0];
if (!Object.hasOwn(catalogs, language)) language = 'en';
let shelf;
let currentStory;
let codexView;
let reader;
let passage;
let chapter;
let manuscript;
let chapterError;
let request = 0;
let working = false;
let closing = false;
let shelfScroll = 0;

function t(key, args = {}) {
  return (catalogs[language][key] || catalogs[language].unreadable)
    .replace(/\{(\w+)\}/g, (_, key) => args[key] ?? '');
}

function node(tag, text, className) {
  const item = document.createElement(tag);
  if (text) item.textContent = text;
  if (className) item.className = className;
  return item;
}

function button(label, action, className) {
  const item = node('button', label, className);
  item.type = 'button';
  item.disabled = working;
  item.addEventListener('click', action);
  return item;
}

function setLabels() {
  document.documentElement.lang = language;
  for (const item of document.querySelectorAll('[data-label]')) {
    item.textContent = t(item.dataset.label);
  }
  document.body.classList.toggle('mac-bar', navigator.platform.toLowerCase().includes('mac'));
  document.body.classList.toggle('light', shelf?.theme === 'light');
  document.body.classList.toggle('night', shelf?.theme === 'night');
  document.body.classList.toggle('in-workspace', Boolean(reader || codexView));
  const activeBook = reader?.book || currentStory;
  document.title = activeBook ? `${titleOf(activeBook)} — NEO Codex` : 'NEO Codex';
  $('home').setAttribute('aria-label', 'NEO Codex · ' + t('shelf'));
}

async function invoke(name, ...args) {
  const response = await window.codex[name](...args);
  if (response.error) throw Object.assign(new Error(response.error), { details: response.details });
  return response.value;
}

function selectBox(items, label) {
  const select = node('select');
  select.disabled = working;
  select.setAttribute('aria-label', label);
  for (const [value, name] of items) {
    const option = node('option', name);
    option.value = value;
    select.append(option);
  }
  return select;
}

function renderLibraries() {
  const actions = $('library-actions');
  actions.replaceChildren();
  if (shelf?.recovery) return;
  actions.append(button(t('chooseCodex'), () => update('chooseCodex', true)));
  if (!shelf?.hasCodex || shelf.needsMigration) return;
  actions.append(button(t('chooseSource'), () => update('chooseSource')));
  if (shelf.sources.length) {
    const select = selectBox(shelf.sources.map(sourceOption), t('sourceLabel'));
    if (shelf.active) select.value = shelf.active;
    actions.append(select, button(t('remap'), async () => {
      if (await confirm({ title: t('remap'), message: t('remapSourceDetail'), confirmLabel: t('remap') })) {
        await update('chooseSource', false, select.value);
      }
    }));
  }
}

function titleOf(item) {
  return item.title || t('untitled');
}

const confirm = options => confirmWorkspaceModal({ node, button, t, ...options });
const { openMenuAt } = createWorkspaceMenu(node);

function formatCount(count, oneKey, manyKey) {
  const value = count || 0;
  const formatted = new Intl.NumberFormat(language).format(value);
  const key = new Intl.PluralRules(language).select(value) === 'one' ? oneKey : manyKey;
  return t(key, { n: formatted });
}

function codexCoverStyle(id) {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return {
    hue: h % 360,
    sat: 16 + ((h >>> 9) % 10),
    litDark: 16 + ((h >>> 14) % 5),
    litLight: 81 + ((h >>> 14) % 5)
  };
}

function bookIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '22');
  svg.setAttribute('height', '22');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.65');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'codex-book-icon');
  for (const d of [
    'M12 6.5C10.4 5.2 8.2 4.7 5.5 4.9C4.6 5 4 5.6 4 6.5V17.4C4 18.2 4.7 18.8 5.5 18.7C8.2 18.5 10.4 19 12 20.3',
    'M12 6.5C13.6 5.2 15.8 4.7 18.5 4.9C19.4 5 20 5.6 20 6.5V17.4C20 18.2 19.3 18.8 18.5 18.7C15.8 18.5 13.6 19 12 20.3',
    'M12 6.5V20.3'
  ]) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

function coverTile(item, action, className = '') {
  const title = titleOf(item);
  const card = node('article', '', ('book-card ' + className).trim());
  const frame = node('div', '', 'book-card-frame');
  const cover = action ? button('', action, 'tile book') : node('div', '', 'tile book');
  cover.classList.toggle('offline', item.online === false);
  cover.setAttribute('aria-label', title);
  if (action) cover.title = title;
  if (!action) cover.setAttribute('role', 'img');
  const typeset = node('span', '', 'b-text fallback-type');
  typeset.append(node('span', title, 'b-title'), node('span', item.author, 'b-author'));
  typeset.setAttribute('aria-hidden', 'true');
  cover.append(typeset);
  frame.append(cover);
  card.append(frame);
  return { card, frame, cover, typeset };
}

async function renderCover(cover, typeset, item, picker) {
  const source = await invoke('storyCover', item.id, picker ? undefined : item.bindingId);
  if (!cover.isConnected) return;
  if (source.issue) cover.title = t(source.issue);
  if (source.mode === 'title') return;
  if (source.mode === 'image') {
    const image = node('img');
    image.alt = '';
    image.src = source.url;
    await image.decode();
    typeset.hidden = true;
    cover.prepend(image);
    return;
  }
  const painting = source.mode === 'painted' ? await fitImage(source.url) : undefined;
  if (source.mode === 'painted' && !painting) cover.title = t('coverIssue');
  const title = item.title === 'Untitled' ? t('untitled') : titleOf(item);
  const composition = await plan({ id: item.id, coverSeed: source.seed, title, author: item.author }, painting);
  if (!cover.isConnected) return;
  const canvas = node('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.width = composition.canvas.width;
  canvas.height = composition.canvas.height;
  canvas.getContext('2d').drawImage(composition.canvas, 0, 0);
  cover.prepend(canvas);
  typeset.classList.remove('fallback-type');
  dress(cover, composition);
}

function showGroup(container, name, items, tile, gridClass = '') {
  if (!items.length) return;
  const group = node('section', '', 'shelf');
  const grid = node('div', '', ('shelf-books ' + gridClass).trim());
  for (const item of items) grid.append(tile(item));
  if (name) group.append(node('h2', name, 'shelf-label'));
  group.append(grid);
  container.append(group);
}

function sourceOption(source, index) {
  return [source.id, t('source', { n: new Intl.NumberFormat(language).format(index + 1) })];
}

function showProblems(panel, problems) {
  if (!problems.length) return;
  const details = node('details', '', 'notice');
  details.append(node('summary', t('bindingProblems')));
  const issues = node('ul');
  for (const { file, kind } of problems) {
    issues.append(node('li', file + ' · ' + t(kind.startsWith('record') ? kind : 'binding_' + kind)));
  }
  details.append(issues);
  panel.append(details);
}

function showBooks(panel, state, { picker, select, loadBooks, changeBook }) {
  const perform = async (action, ...args) => {
    if (working) return;
    working = true;
    try {
      await changeBook(action, ...args);
      status.textContent = '';
    } catch (error) {
      status.textContent = t(error.message);
    } finally {
      working = false;
      render();
    }
  };
  if (!state.configured && !state.books.length) {
    const empty = node('div', '', 'books-empty-state');
    empty.append(node('h2', t('books')), node('p', t('booksIntegrationIntro')),
      button(t('chooseSource'), () => update('chooseSource'), 'btn-gold'));
    panel.append(empty);
    showProblems(panel, state.bindingProblems);
    return;
  }
  const head = node('header', '', 'section-head books-head');
  head.append(node('h2', t(picker ? 'addCodexBooks' : 'books')));
  const actions = node('div', '', 'codex-actions');
  if (picker) actions.append(button(t('backToBooks'), () => loadBooks(), 'btn-quiet'));
  else if (state.configured) actions.append(button('+ ' + t('addCodexBooks'), () => loadBooks(true), 'section-action'));
  else actions.append(button(t('chooseSource'), () => update('chooseSource'), 'btn-gold compact'));
  head.append(actions);
  panel.append(head);
  if (!state.configured) panel.append(node('p', t('booksIntegrationIntro'), 'books-intro'));
  showProblems(panel, state.bindingProblems);
  if (state.warnings.length) panel.append(node('p', t('partial'), 'notice'));
  if (state.configured && !state.books.length) {
    const empty = node('div', '', 'books-empty-state');
    empty.append(node('p', t(picker ? 'emptyShelf' : 'noCodexBooks')));
    if (!picker) empty.append(button('+ ' + t('addCodexBooks'), () => loadBooks(true), 'quiet-action'));
    panel.append(empty);
    return;
  }
  const online = new Map(state.books.filter(book => book.online).map(book => [book.id, book]));
  const grouped = new Set(state.shelves.flatMap(group => group.bookIds));
  const tile = item => {
    const { card, frame, cover, typeset } = coverTile(item, picker ? undefined : () => select(item.bindingId));
    if (item.online) renderCover(cover, typeset, item, picker).catch(() => { cover.title = t('coverIssue'); });
    else cover.title = titleOf(item) + ' · ' + t('offline');
    if (!picker) {
      cover.title = titleOf(item) + ' · ' + t('manuscriptStructure');
      const openBookMenu = async event => {
        frame.classList.add('is-menu-open');
        try {
          const chosen = await openMenuAt(event, [
            { label: t('manuscriptStructure'), value: 'structure' },
            '-',
            { label: t('removeCodexBook'), value: 'remove', danger: true }
          ], titleOf(item));
          if (chosen === 'structure') select(item.bindingId);
          else if (chosen === 'remove') {
            if (await confirm({
              title: t('removeCodexBook'),
              message: t('confirmRemoveCodexBook', { name: titleOf(item) }),
              confirmLabel: t('remove'),
              danger: true
            })) await perform('removeBook', item.bindingId);
          }
        } finally {
          frame.classList.remove('is-menu-open');
        }
      };
      const menuBtn = button('⋯', openBookMenu, 'card-menu-btn');
      menuBtn.id = 'cover-menu-' + item.id;
    menuBtn.setAttribute('aria-label', t('codexCardMenu', { name: titleOf(item) }));
      menuBtn.setAttribute('aria-haspopup', 'menu');
      menuBtn.title = t('moreActions');
      frame.append(menuBtn);
      frame.addEventListener('contextmenu', openBookMenu);
    }
    const footer = node('div', '', 'book-card-footer');
    if (!item.online) footer.append(node('small', t('offline'), 'book-status is-unavailable'));
    if (picker && item.otherCodex) footer.append(node('small', t('alreadyInCodex', { name: item.otherCodex }), 'book-status is-other'));
    else if (picker && item.member) footer.append(node('small', t('bookIsMember'), 'book-status is-member'));
    else if (picker) footer.append(button(t('addBookToCodex'), () => perform('addBook', item.id), 'btn-quiet book-associate-btn'));
    if (footer.childElementCount) card.append(footer);
    return card;
  };
  for (const group of state.shelves) {
    showGroup(panel, group.name || t('unnamedShelf'), group.bookIds.map(id => online.get(id)).filter(Boolean), tile);
  }
  showGroup(panel, t('unshelved'), state.books.filter(book => book.online && !grouped.has(book.id)), tile);
  showGroup(panel, t('unavailableShelf'), state.books.filter(book => !book.online), tile);
  if (picker && state.relinkTargets.length && state.relinkable?.length) {
    const controls = node('details', '', 'books-relink');
    controls.append(node('summary', t('relink')));
    for (const item of state.relinkable) {
      const row = node('div', '', 'books-relink-row');
      const replacement = selectBox(state.relinkTargets.map(book => [book.id, titleOf(book)]), t('replacement'));
      row.append(node('span', titleOf(item)), replacement, button(t('relink'), async () => {
        if (await confirm({ title: t('relink'), message: t('confirmRelinkBook', { name: titleOf(item) }),
          confirmLabel: t('relink') })) await perform('relink', item.bindingId, replacement.value);
      }, 'btn-quiet'));
      controls.append(row);
    }
    panel.append(controls);
  }
}

function editCodex(item) {
  const { modal, close } = openWorkspaceModal(node, t(item ? 'renameStoryCodex' : 'newStoryCodex'));
  const input = node('input', '', 'inline-text-input');
  input.type = 'text';
  input.value = item?.title || '';
  input.maxLength = 512;
  input.setAttribute('aria-label', t('recordName'));
  const actions = node('div', '', 'codex-modal-actions');
  const save = button(t('saveRecord'), async () => {
    if (!input.value.trim()) return;
    const name = input.value;
    close();
    try {
      const id = await invoke('changeCodex', item?.id ?? null, name);
      await update('shelf');
      if (!item) await openStory(shelf.stories.find(story => story.id === id));
    } catch (error) {
      status.textContent = t(error.message);
    }
  }, 'btn-gold');
  save.disabled = !input.value.trim();
  input.addEventListener('input', () => { save.disabled = !input.value.trim(); });
  input.addEventListener('keydown', event => { if (event.key === 'Enter' && !save.disabled) save.click(); });
  actions.append(button(t('cancel'), () => close(), 'btn-quiet'), save);
  modal.append(input, actions);
  input.focus();
}

async function renderMigration(panel) {
  panel.append(node('h1', t('migrationHeading')), node('p', t('migrationIntro')));
  const data = await invoke('migration').catch(error => {
    panel.append(node('p', t(error.message)));
  });
  if (!data || !panel.isConnected) return;
  showProblems(panel, data.problems);
  if (data.problems.length) {
    panel.append(node('p', t('migrationBlocked')));
    return;
  }
  const names = [];
  const nameRows = node('div');
  const assignmentRows = node('div');
  const records = {};
  const books = {};
  const entityNames = new Map(data.entities.map(item => [item.id, item.name]));
  const labels = new Map(data.books.map(item => [item.id, titleOf({ title: item.lastKnownTitle })]));
  for (const item of [...data.entities, ...data.categories, ...data.relationships, ...data.manuscript]) {
    labels.set(item.id, item.name || item.entityIds?.map(id => entityNames.get(id) || id).join(' ↔ ') ||
      [labels.get(item.target.bookId) || item.target.bookId, item.target.chapterId].join(' · '));
  }
  const labelFor = id => labels.has(id) ? labels.get(id) + ' · ' + id : id;
  function assignments() {
    assignmentRows.replaceChildren();
    if (names.length === 1) return;
    const options = names.map((input, index) => [String(index), input.value.trim() || String(index + 1)]);
    function row(label, item, map, automatic) {
      const field = node('label', label);
      const select = selectBox([['', t(automatic ? 'migrationSuggest' : 'migrationChoose')], ...options], label);
      select.value = map[item.id] ?? '';
      select.addEventListener('change', () => {
        if (select.value === '') delete map[item.id];
        else map[item.id] = Number(select.value);
      });
      field.append(select);
      assignmentRows.append(field);
    }
    for (const item of data.books) row(labelFor(item.id), item, books, false);
    for (const collection of ['entities', 'categories', 'relationships', 'manuscript']) {
      if (!data[collection].length) continue;
      const title = { entities: 'migrationEntities', categories: 'category', relationships: 'relationships',
        manuscript: 'manuscriptReferences' }[collection];
      assignmentRows.append(node('h2', t(title)));
      for (const item of data[collection]) row(labelFor(item.id), item, records, true);
    }
  }
  function addName() {
    const input = node('input');
    const field = node('label', t('migrationCodexName', { n: names.length + 1 }));
    input.maxLength = 512;
    input.addEventListener('change', assignments);
    names.push(input);
    field.append(input);
    nameRows.append(field);
    assignments();
  }
  addName();
  const actions = node('div', '', 'codex-actions');
  const feedback = node('p', '', 'story-form-error');
  feedback.setAttribute('role', 'alert');
  const submit = button(t('migrateAction'), async () => {
    const plan = { revision: data.revision, names: names.map(input => input.value), books: { ...books }, records: { ...records } };
    if (plan.names.some(name => !name.trim())) {
      feedback.textContent = t('nameRequired');
      return;
    }
    if (!await confirm({ title: t('migrateAction'), message: t('confirmMigration'), confirmLabel: t('migrateAction') })) return;
    submit.disabled = true;
    try {
      shelf = await invoke('migrate', plan);
      status.textContent = '';
      render();
    } catch (error) {
      const { record, linked } = error.details || {};
      feedback.textContent = t(error.message, { record: labelFor(record), linked: labelFor(linked) });
    } finally {
      submit.disabled = false;
    }
  }, 'btn-gold');
  actions.append(button(t('newStoryCodex'), addName, 'btn-quiet'),
    button(t('migrationUseOne'), () => {
      names.splice(1);
      while (nameRows.children.length > 1) nameRows.lastElementChild.remove();
      for (const map of [books, records]) for (const id of Object.keys(map)) delete map[id];
      assignments();
    }, 'btn-quiet'), submit);
  panel.append(nameRows, actions, feedback, assignmentRows);
}

async function changeCover(item, action) {
  if (working || closing || codexView) return;
  const scroll = $('bookshelf-view').scrollTop;
  const focus = document.activeElement?.classList.contains('card-menu-btn');
  working = true;
  render();
  try {
    const result = await invoke('changeImage', shelf.libraryId, item.id, null, shelf.revision, action);
    if (result) {
      status.textContent = result.cleanup ? t('imageCleanup', { file: result.cleanup }) : '';
      shelf = await invoke('shelf');
    }
  } catch (error) {
    status.textContent = t(error.message) + (error.details?.cleanup
      ? ' ' + t('imageCleanup', { file: error.details.cleanup }) : '');
    if (error.message === 'conflict') shelf = await invoke('shelf').catch(() => shelf);
  } finally {
    working = false;
    render();
    $('bookshelf-view').scrollTop = scroll;
    if (focus && !closing) document.getElementById('cover-menu-' + item.id)?.focus({ preventScroll: true });
  }
}

function coverInk(image, tile) {
  const w = 44, h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = getComputedStyle(tile).backgroundColor || '#191919';
  ctx.fillRect(0, 0, w, h);
  const iw = image.naturalWidth || w;
  const ih = image.naturalHeight || h;
  const scale = Math.max(w / iw, h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(image, (w - dw) / 2, (h - dh) / 2, dw, dh);
  const x0 = Math.floor(w * 0.12), y0 = Math.floor(h * 0.26);
  const x1 = Math.ceil(w * 0.88), y1 = Math.ceil(h * 0.74);
  const d = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
  let sum = 0, sumSq = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) {
    const l = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
    sum += l;
    sumSq += l * l;
    n++;
  }
  const mean = sum / Math.max(n, 1);
  const sd = Math.sqrt(Math.max(0, sumSq / Math.max(n, 1) - mean * mean));
  return {
    light: mean < 0.56,
    scrim: Math.abs(mean - 0.5) < 0.24 || sd > 0.14
  };
}

function showCover(item, tile, frame, icon, title) {
  const image = node('img', '', 'codex-cover-image');
  image.alt = '';
  image.setAttribute('aria-hidden', 'true');
  const unavailable = () => {
    if (!frame.isConnected) return;
    frame.classList.remove('has-custom-cover');
    tile.classList.remove('is-cover-light', 'is-cover-dark', 'has-cover-scrim', 'has-cover-overlay');
    image.remove();
    icon.removeAttribute('hidden');
    title.hidden = false;
    const caption = frame.parentElement.querySelector('.codex-card-caption');
    caption.append(node('span', t('coverUnavailable'), 'cover-unavailable'));
  };
  image.hidden = true;
  tile.prepend(image);
  void invoke('managedImage', shelf.libraryId, item.id, null, item.cover.imageId).then(async src => {
    if (!frame.isConnected) return;
    image.src = src;
    await image.decode();
    if (!frame.isConnected) return;
    const ink = coverInk(image, tile);
    frame.classList.add('has-custom-cover');
    tile.classList.toggle('is-cover-light', ink.light);
    tile.classList.toggle('is-cover-dark', !ink.light);
    tile.classList.toggle('has-cover-scrim', ink.scrim);
    tile.classList.toggle('has-cover-overlay', Boolean(item.cover.showIcon || item.cover.showName));
    image.hidden = false;
    icon.toggleAttribute('hidden', !item.cover.showIcon);
    title.hidden = !item.cover.showName;
  }).catch(unavailable);
}

function renderShelf() {
  content.replaceChildren();
  if (!shelf) return;
  if (shelf.recovery) {
    const { file, kind, canReset } = shelf.recovery;
    const panel = node('section', '', 'setup');
    panel.append(node('h1', t('settingsRecovery')), node('p', file, 'location'), node('p', t('settings_' + kind)));
    if (canReset) panel.append(button(t('resetSettings'), () => update('resetSettings'), 'btn-gold'));
    content.append(panel);
    return;
  }
  if (!shelf.hasCodex) {
    const panel = node('section', '', 'setup');
    panel.append(node('h1', t('codexHeading')), node('p', t('standaloneSetupIntro')),
      node('p', shelf.suggestedCodex, 'location'),
      button(t('useCodexDefault'), () => update('setupDefault', true), 'btn-gold'),
      button(t('chooseOtherCodex'), () => update('chooseCodex', true)));
    content.append(panel);
    return;
  }
  if (shelf.needsMigration) {
    const panel = node('section', '', 'setup codex-migration');
    content.append(panel);
    void renderMigration(panel);
    return;
  }
  content.append(node('h1', t('shelf'), 'sr-only'));
  showProblems(content, shelf.bindingProblems);
  const stories = [...shelf.stories].sort((a, b) => a.title.localeCompare(b.title, language));
  const shelfSection = node('section', '', 'shelf codex-shelf');
  const shelfGrid = node('div', '', 'shelf-books codex-shelf-books');
  for (const item of stories) {
    const card = node('article', '', 'book-card codex-card codex-cover');
    const frame = node('div', '', 'codex-card-frame');
    const tile = button('', () => openStory(item), 'tile codex-tile');
    const coverTone = codexCoverStyle(item.id);
    tile.style.setProperty('--codex-hue', String(coverTone.hue));
    tile.style.setProperty('--codex-sat', coverTone.sat + '%');
    tile.style.setProperty('--codex-lit-dark', coverTone.litDark + '%');
    tile.style.setProperty('--codex-lit-light', coverTone.litLight + '%');
    tile.setAttribute('aria-label', item.title);
    tile.title = item.title;
    const icon = bookIcon();
    const title = node('span', item.title, 'codex-tile-title');
    tile.append(icon, title);
    if (item.cover) showCover(item, tile, frame, icon, title);
    const openCodexMenu = async event => {
      if (working || closing) return;
      frame.classList.add('is-menu-open');
      try {
        const chosen = await openMenuAt(event, [
          { label: t('rename'), value: 'rename' },
          '-',
          { label: t(item.cover ? 'replaceCover' : 'addCover'), value: 'import' },
          ...(item.cover ? [
            { label: t('removeCover'), value: 'remove' },
            { label: t('coverShowName'), value: 'name', checked: item.cover.showName, toggle: true },
            { label: t('coverShowIcon'), value: 'icon', checked: item.cover.showIcon, toggle: true }
          ] : []),
          '-',
          { label: t('delete'), value: 'delete', danger: true }
        ], item.title);
        if (['import', 'remove', 'name', 'icon'].includes(chosen)) await changeCover(item, chosen);
        else if (chosen === 'rename') editCodex(item);
        else if (chosen === 'delete') {
          if (!await confirm({
            title: t('deleteStoryCodex'),
            message: t('confirmDeleteStoryCodex', { name: item.title }),
            confirmLabel: t('delete'),
            danger: true
          })) return;
          try {
            await invoke('changeCodex', item.id, null);
            await update('shelf');
          } catch (error) {
            status.textContent = t(error.message);
          }
        }
      } finally {
        frame.classList.remove('is-menu-open');
      }
    };
    const menuBtn = button('⋯', openCodexMenu, 'card-menu-btn');
    menuBtn.id = 'cover-menu-' + item.id;
    menuBtn.setAttribute('aria-label', t('codexCardMenu', { name: item.title }));
    menuBtn.setAttribute('aria-haspopup', 'menu');
    menuBtn.title = t('moreActions');
    frame.append(tile, menuBtn);
    frame.addEventListener('contextmenu', openCodexMenu);
    card.append(frame, node('p', formatCount(item.bookCount, 'bookCountOne', 'bookCountMany'), 'codex-card-caption'));
    shelfGrid.append(card);
  }
  const newCard = node('article', '', 'book-card codex-card codex-card-new');
  const newFrame = node('div', '', 'codex-card-frame');
  const newTile = button('', () => editCodex(), 'tile codex-tile codex-new-tile');
  newTile.setAttribute('aria-label', t('newStoryCodex'));
  newTile.append(node('span', '+', 'codex-new-plus'));
  newTile.firstChild.setAttribute('aria-hidden', 'true');
  newFrame.append(newTile);
  newCard.append(newFrame, node('p', t('newStoryCodex'), 'codex-card-caption'));
  shelfGrid.append(newCard);
  shelfSection.append(shelfGrid);
  content.append(shelfSection);
}

function chapterLabel(item) {
  return formatChapterLabel(item, { t, catalogs, language });
}

function renderManuscript() {
  const page = $('manuscript');
  page.replaceChildren();
  if (!chapter) {
    page.append(node('p', t(reader.book.chapters.length ? 'pickChapter' : 'emptyBook')));
    return;
  }
  page.append(node('h2', chapterLabel(chapter)));
  if (chapterError) {
    page.append(node('p', t(chapterError)));
    return;
  }
  if (!manuscript) return;
  if (!manuscript.scenes.some(scene => scene.blocks.length)) {
    page.append(node('p', t('emptyChapter')));
    return;
  }
  for (const [index, scene] of manuscript.scenes.entries()) {
    const section = node('section', '', 'scene');
    if (manuscript.story) {
      section.append(node('h3', t('scene', { n: new Intl.NumberFormat(language).format(index + 1) })));
    }
    for (const [blockIndex, block] of scene.blocks.entries()) {
      const paragraph = node('p', block, 'prose');
      if (passage?.scene === index && passage.block === blockIndex && passage.text === block) {
        const match = node('mark', block.slice(passage.start, passage.end), 'passage-match');
        match.tabIndex = -1;
        paragraph.replaceChildren(document.createTextNode(block.slice(0, passage.start)), match,
          document.createTextNode(block.slice(passage.end)));
      }
      section.append(paragraph);
    }
    page.append(section);
  }
}

function renderReader() {
  const bar = node('header', '', 'codex-topbar');
  bar.setAttribute('aria-label', t('manuscriptReader'));
  const left = node('div', '', 'codex-topbar-left');
  left.append(button('⇤ ' + t('backToCodex'), () => {
    ++request;
    const detailScroll = reader.detailScroll;
    reader = chapter = manuscript = chapterError = passage = undefined;
    status.textContent = '';
    render();
    const scroller = content.querySelector('.codex-detail-scroll');
    if (scroller && detailScroll !== undefined) scroller.scrollTop = detailScroll;
  }, 'codex-shelf-back'), node('span', '·', 'codex-topbar-sep'),
  node('span', titleOf(reader.book), 'codex-book-title'));
  bar.append(left);
  content.replaceChildren(bar);
  const layout = node('div', '', 'reader');
  const nav = node('nav');
  nav.setAttribute('aria-label', t('chapters'));
  nav.append(node('h2', t('chapters')));
  for (const item of reader.book.chapters) {
    if (item.issue) {
      nav.append(node('p', t(item.issue)));
      continue;
    }
    const control = button(chapterLabel(item), () => openChapter(item));
    if (item.id === chapter?.id) control.setAttribute('aria-current', 'true');
    control.dataset.chapter = item.id;
    nav.append(control);
  }
  const scrollWrap = node('div', '', 'reader-scroll');
  const page = node('article', '', 'manuscript');
  page.id = 'manuscript';
  scrollWrap.append(page);
  layout.append(nav, scrollWrap);
  content.append(layout);
  renderManuscript();
}

function render() {
  setLabels();
  renderLibraries();
  if (reader) renderReader();
  else if (codexView) codexView.draw(content);
  else renderShelf();
}

async function update(action, leave = false, ...args) {
  if (working) return;
  if (leave && codexView && !(await codexView.canLeave())) return;
  working = true;
  for (const control of document.querySelectorAll('#library-actions :is(button, select), #content :is(button, select)')) {
    if (control.disabled) continue;
    control.disabled = true;
  }
  status.textContent = t('loading');
  try {
    const result = await invoke(action, ...args);
    if (!result) return;
    if (leave) {
      ++request;
      currentStory = codexView = reader = chapter = manuscript = chapterError = passage = undefined;
    }
    shelf = result;
    if (result.language) language = result.language;
    status.textContent = result.settingsBackup ? t('settingsBackup', { file: result.settingsBackup }) : '';
  } catch (error) {
    status.textContent = t(error.message);
  } finally {
    if (status.textContent === t('loading')) status.textContent = '';
    working = false;
    render();
  }
  if (codexView) await codexView.load({ refreshSource: true });
  if (reader && ['shelf', 'chooseSource'].includes(action)) {
    const current = reader;
    try {
      const updated = await invoke('boundBook', reader.libraryId, reader.bindingId);
      if (current !== reader) return;
      const next = updated.chapters.find(item => item.id === chapter?.id && !item.issue);
      reader.book = updated;
      renderReader();
      if (next) await openChapter(next, passage);
      else {
        chapter = manuscript = chapterError = passage = undefined;
        renderManuscript();
      }
    } catch (error) {
      if (current === reader) {
        chapterError = error.message;
        manuscript = undefined;
        renderManuscript();
      }
    }
  }
}

async function openStory(item) {
  if (working || !item) return;
  working = true;
  try {
    const { libraryId, preferences } = await invoke('openStory', item.id);
    shelfScroll = $('bookshelf-view').scrollTop;
    currentStory = item;
    const view = createWorkspace({
      codex: item, libraryId, preferences, node, button, selectBox, t, invoke, chapterLabel, titleOf, goHome, openReader, drawBooks: showBooks,
      isVisible: () => codexView === view && !reader,
      refresh: render,
      setStatus: message => { if (codexView === view) status.textContent = message; }
    });
    codexView = view;
    status.textContent = '';
    working = false;
    render();
    $('bookshelf-view').scrollTop = 0;
    await view.load();
  } catch (error) {
    status.textContent = t(error.message);
  } finally {
    working = false;
  }
}

async function openReader(hit, previousChapter) {
  if (working || !codexView || !hit) return;
  if (codexView && !(await codexView.canLeave())) return;
  const token = ++request;
  status.textContent = t('loading');
  try {
    const sourceBook = hit.sourceBook ?? await invoke('boundBook', hit.libraryId, hit.id);
    if (token !== request) return;
    const detailScroll = content.querySelector('.codex-detail-scroll')?.scrollTop ?? 0;
    codexView.pause();
    reader = { book: { ...sourceBook, title: hit.title || sourceBook.title },
      bindingId: hit?.id, libraryId: hit?.libraryId, detailScroll };
    chapter = manuscript = chapterError = passage = undefined;
    renderReader();
    status.textContent = '';
    const choice = sourceBook.chapters.find(item => item.id && item.id === (hit?.chapter.id || previousChapter));
    if (choice) await openChapter(choice, Number.isInteger(hit?.block) ? hit : undefined);
  } catch (error) {
    if (token === request) status.textContent = t(error.message);
  }
}

async function openChapter(item, hit) {
  if (working) return;
  const token = ++request;
  chapter = item;
  passage = hit;
  manuscript = chapterError = undefined;
  for (const control of content.querySelectorAll('[data-chapter]')) {
    if (control.dataset.chapter === item.id) control.setAttribute('aria-current', 'true');
    else control.removeAttribute('aria-current');
  }
  renderManuscript();
  status.textContent = t('loading');
  try {
    const raw = await invoke('boundChapter', reader.libraryId, reader.bindingId, item.id);
    if (token !== request) return;
    manuscript = { story: raw.story, scenes: parseProse(raw.html, raw.sections, raw.story) };
  } catch (error) {
    if (token !== request) return;
    chapterError = error.message;
  }
  status.textContent = '';
  renderManuscript();
  if (hit && !chapterError) {
    const match = content.querySelector('.passage-match');
    if (match) {
      match.focus({ preventScroll: true });
      match.scrollIntoView({ block: 'center' });
    } else {
      status.textContent = t('passageChanged');
    }
  }
}

async function goHome() {
  if (working) return;
  if (codexView && !(await codexView.canLeave())) return;
  working = true;
  ++request;
  try {
    await invoke('closeStory');
    codexView?.pause();
    currentStory = codexView = reader = chapter = manuscript = chapterError = passage = undefined;
    shelf = await invoke('shelf');
    status.textContent = '';
  } catch (error) {
    status.textContent = t(error.message);
  } finally {
    working = false;
    setLabels();
    renderShelf();
    $('bookshelf-view').scrollTop = shelfScroll;
  }
}

$('home').addEventListener('click', goHome);
$('close-libraries').addEventListener('click', () => { $('library-panel').hidden = true; });
window.codex.onMenu(async (action, value) => {
  if (closing) return;
  if (action === 'home') await goHome();
  if (action === 'shelf') await update('shelf');
  if (action === 'chooseSource' && shelf?.hasCodex && !shelf.needsMigration) await update('chooseSource');
  if (action === 'libraries') {
    const panel = $('library-panel');
    panel.hidden = !panel.hidden;
    if (!panel.hidden) $('close-libraries').focus();
  }
  if (action === 'language' || action === 'theme') {
    try {
      await invoke(action, value);
      if (action === 'language') language = value;
      if (shelf) shelf[action] = value;
    } catch (error) {
      status.textContent = t(error.message);
    } finally {
      render();
    }
  }
});
await window.codex.onCloseRequest(async () => {
  closing = true;
  const focused = document.activeElement;
  const background = [...document.body.children].filter(element =>
    !element.inert && !element.classList.contains('modal-backdrop'));
  for (const element of background) element.inert = true;
  // Commit blur-driven edits (such as an alias) before checking the draft.
  if (!focused?.closest('.modal-backdrop')) focused?.blur();
  let accepted = false;
  try {
    accepted = !codexView || await codexView.prepareClose();
    return accepted;
  } finally {
    if (!accepted) {
      for (const element of background) element.inert = false;
      focused?.focus({ preventScroll: true });
      closing = false;
    }
  }
});
render();
await update('shelf');
