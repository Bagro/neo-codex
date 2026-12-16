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
let appLanguage = navigator.languages[0]?.toLowerCase().split('-')[0];
if (!Object.hasOwn(catalogs, appLanguage)) appLanguage = 'en';
let resolvedTheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
let manuscriptAppearance = 'follow';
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
let appSettingsModal;
let codexSettingsModal;

function finishWorking() {
  working = false;
  appSettingsModal?.refresh();
}

const effectiveLanguage = () => currentStory ? (currentStory.language || appLanguage) : appLanguage;

function formatIn(lang, key, args = {}) {
  return (catalogs[lang][key] || catalogs[lang].unreadable)
    .replace(/\{(\w+)\}/g, (_, k) => args[k] ?? '');
}

const t = (key, args = {}) => formatIn(effectiveLanguage(), key, args);
const tApp = (key, args = {}) => formatIn(appLanguage, key, args);

function node(tag, text, className) {
  const item = document.createElement(tag);
  if (text) item.textContent = text;
  if (className) item.className = className;
  return item;
}

function button(label, action, className) {
  const item = node('button', label, className);
  item.type = 'button';
  item.disabled = working === true;
  item.addEventListener('click', action);
  return item;
}

function syncMeta(value) {
  if (!value) return;
  if (value.appLanguage) appLanguage = value.appLanguage;
  else if (value.language) appLanguage = value.language;
  if (value.resolvedTheme) resolvedTheme = value.resolvedTheme;
  if (value.manuscriptAppearance) manuscriptAppearance = value.manuscriptAppearance;
}

function applyTheme() {
  const active = shelf?.resolvedTheme || resolvedTheme;
  const manuscriptTheme = shelf?.manuscriptAppearance || manuscriptAppearance;
  document.body.classList.toggle('light', active === 'light');
  document.body.classList.toggle('manuscript-dark', active === 'dark' && manuscriptTheme === 'follow');
}

function setLabels() {
  const lang = effectiveLanguage();
  document.documentElement.lang = lang;
  for (const item of document.querySelectorAll('[data-label]')) {
    item.textContent = formatIn(lang, item.dataset.label);
  }
  document.body.classList.toggle('mac-bar', navigator.platform.toLowerCase().includes('mac'));
  applyTheme();
  document.body.classList.toggle('in-workspace', Boolean(reader || codexView));
  const activeBook = reader?.book || currentStory;
  document.title = activeBook ? `${titleOf(activeBook)} — NEO Codex` : 'NEO Codex';
  $('home').setAttribute('aria-label', 'NEO Codex · ' + t('shelf'));
  $('shelf-settings').disabled = working === true;
}

async function invoke(name, ...args) {
  const response = await window.codex[name](...args);
  if (response.error) throw Object.assign(new Error(response.error), { details: response.details });
  return response.value;
}

function selectBox(items, label) {
  const select = node('select');
  select.disabled = working === true;
  select.setAttribute('aria-label', label);
  for (const [value, name] of items) {
    const option = node('option', name);
    option.value = value;
    select.append(option);
  }
  return select;
}

function svgIcon(paths, circle) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '15');
  svg.setAttribute('height', '15');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  if (circle) {
    const c = document.createElementNS(ns, 'circle');
    for (const [k, v] of Object.entries(circle)) c.setAttribute(k, v);
    svg.append(c);
  }
  for (const d of paths) {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

const appSettingsIcon = () => svgIcon(
  ['M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z'],
  { cx: '12', cy: '12', r: '3' }
);

const codexSettingsIcon = () => svgIcon([
  'M4 7h10', 'M18 7h2', 'M14 5v4',
  'M4 12h4', 'M12 12h8', 'M8 10v4',
  'M4 17h12', 'M20 17h0', 'M16 15v4'
]);

function titleOf(item) {
  return item.title || t('untitled');
}

const confirm = options => confirmWorkspaceModal({ node, button, t, ...options });
const confirmApp = options => confirmWorkspaceModal({ node, button, t: tApp, ...options });
const { openMenuAt } = createWorkspaceMenu(node);

function formatCount(count, oneKey, manyKey, lang = effectiveLanguage()) {
  const value = count || 0;
  const formatted = new Intl.NumberFormat(lang).format(value);
  const key = new Intl.PluralRules(lang).select(value) === 'one' ? oneKey : manyKey;
  return formatIn(lang, key, { n: formatted });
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

function sourceSummary(source, index, lang) {
  const n = new Intl.NumberFormat(lang).format(index + 1);
  const name = source.folderName || (source.sampleTitles?.length
    ? source.sampleTitles.slice(0, 2).join(', ')
    : formatIn(lang, 'source', { n }));
  const count = source.bookCount
    ? formatCount(source.bookCount, 'bookCountOne', 'bookCountMany', lang) +
      (source.sampleTitles?.length ? ' · ' + source.sampleTitles.join(', ') : '')
    : '';
  return { name, count };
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
      finishWorking();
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

function editCodex() {
  const { modal, close } = openWorkspaceModal(node, t('newStoryCodex'));
  const input = node('input', '', 'inline-text-input');
  input.type = 'text';
  input.value = '';
  input.maxLength = 512;
  input.setAttribute('aria-label', t('recordName'));
  const actions = node('div', '', 'codex-modal-actions');
  const save = button(t('saveRecord'), async () => {
    if (!input.value.trim()) return;
    const name = input.value;
    close();
    try {
      const id = await invoke('changeCodex', null, name, { language: appLanguage });
      await update('shelf');
      await openStory(shelf.stories.find(story => story.id === id));
    } catch (error) {
      status.textContent = t(error.message);
    }
  }, 'btn-gold');
  save.disabled = true;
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

async function renderLayoutMigration(panel) {
  const heading = node('h1', t('layoutHeading'));
  const intro = node('p', t('layoutIntro'));
  panel.append(heading, intro);
  const feedback = node('p', '', 'story-form-error');
  feedback.setAttribute('role', 'alert');
  const data = await invoke('layoutPreview').catch(error => {
    feedback.textContent = t(error.message, error.details);
  });
  if (!panel.isConnected) return;
  if (!data) {
    panel.append(feedback, node('p', t('layoutRecoveryGuide')));
    return;
  }
  if (data.committed) {
    heading.textContent = t('layoutCleanupHeading');
    intro.textContent = t('layoutCleanupIntro');
  }
  showProblems(panel, data.problems);
  if (data.problems.length) {
    panel.append(node('p', t('layoutRecoveryGuide')));
    return;
  }
  panel.append(node('p', t('layoutCodices', data)), node('p', t('layoutBooks', data)),
    node('p', t('layoutRecords', { ...data.records, images: data.images })),
    node('p', t('layoutUnresolved', data)), node('p', t(data.verified ? 'layoutBackup' :
      data.resuming ? 'layoutPendingBackup' : 'layoutBackupFolder')),
    node('p', data.backup, 'location'));
  if (data.normalizedRecords) panel.append(node('p', t('layoutNormalized', { count: data.normalizedRecords,
    fields: Object.entries(data.normalizedFields).map(([field, count]) => field + ' (' + count + ')').join(', ') })));
  if (data.resuming) panel.append(node('p', t('layoutRecoveryGuide')));
  const action = data.resuming ? 'layoutResume' : 'migrateAction';
  const submit = button(t(action), async () => {
    if (working || closing || !await confirm({ title: t(action),
      message: t(data.committed ? 'layoutCleanupConfirm' : 'layoutConfirm'), confirmLabel: t(action) })) return;
    if (working || closing || !panel.isConnected) return;
    working = 'layout-migration';
    submit.disabled = true;
    feedback.textContent = t('layoutWorking');
    try {
      shelf = await invoke('migrateLayout', { revision: data.revision, confirmed: true });
      status.textContent = t('layoutComplete', { backup: shelf.layoutBackup });
      render();
    } catch (error) {
      feedback.textContent = t(error.message, error.details) + ' ' + t('layoutRetry');
    } finally {
      submit.disabled = false;
      finishWorking();
    }
  }, 'btn-gold');
  panel.append(submit, feedback);
}

function applyTileTone(tile, id) {
  const coverTone = codexCoverStyle(id);
  tile.style.setProperty('--codex-hue', String(coverTone.hue));
  tile.style.setProperty('--codex-sat', coverTone.sat + '%');
  tile.style.setProperty('--codex-lit-dark', coverTone.litDark + '%');
  tile.style.setProperty('--codex-lit-light', coverTone.litLight + '%');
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

function showCover(item, tile, frame, icon, title, onUnavailable) {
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
    if (onUnavailable) onUnavailable();
    else frame.parentElement?.querySelector('.codex-card-caption')?.append(node('span', t('coverUnavailable'), 'cover-unavailable'));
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

function openAppSettings() {
  if (closing) return;
  if (appSettingsModal) {
    appSettingsModal.focus();
    return;
  }
  if (document.querySelector('.codex-modal:not(.relationship-map, .image-preview)')) return;

  let busy = false;
  let errorMsg = '';
  const { modal, heading, close } = openWorkspaceModal(node, tApp('settings'), {
    onClose: () => { appSettingsModal = undefined; },
    canClose: () => !busy,
    fallbackFocus: () => document.getElementById('app-settings-btn') || document.getElementById('shelf-settings')
  });
  modal.classList.add('settings-modal');

  function segButton(label, pressed, focusKey, action, disabled = false) {
    const item = button(label, action, 'settings-seg-btn');
    item.setAttribute('aria-pressed', String(Boolean(pressed)));
    item.dataset.settingsFocus = focusKey;
    item.disabled = busy || working || disabled;
    return item;
  }

  async function runAction(focusKey, task) {
    if (busy || working) return;
    busy = true;
    errorMsg = '';
    renderBody(focusKey);
    try {
      await task();
    } catch (error) {
      errorMsg = tApp(error.message) + (error.details?.cleanup
        ? ' ' + tApp('imageCleanup', { file: error.details.cleanup }) : '');
    } finally {
      busy = false;
      if (modal.isConnected) renderBody(focusKey);
    }
  }

  function renderBody(focusKey) {
    const lang = appLanguage;
    const activeTheme = shelf?.theme || 'system';
    const activeManuscript = shelf?.manuscriptAppearance || manuscriptAppearance;
    const currentResolved = shelf?.resolvedTheme || resolvedTheme;
    const recoveryMode = Boolean(shelf?.recovery);

    heading.textContent = tApp('settings');
    modal.lang = lang;
    modal.replaceChildren(heading);

    if (errorMsg) {
      const alert = node('div', '', 'settings-feedback');
      alert.setAttribute('role', 'alert');
      alert.append(node('span', errorMsg));
      modal.append(alert);
    }

    const general = node('section', '', 'settings-section');
    general.append(node('h3', tApp('settingsGeneral'), 'settings-section-title'));
    const langRow = node('div', '', 'settings-field-row');
    langRow.append(node('span', tApp('appLanguage'), 'settings-label'));
    const langGroup = node('div', '', 'settings-segmented');
    langGroup.setAttribute('role', 'group');
    langGroup.setAttribute('aria-label', tApp('appLanguage'));
    for (const [code, label] of [['en', 'English'], ['sv', 'Svenska']]) {
      langGroup.append(segButton(label, appLanguage === code, 'lang:' + code, () => {
        if (appLanguage === code) return;
        void runAction('lang:' + code, async () => {
          await invoke('language', code);
          appLanguage = code;
          if (shelf) shelf.language = code;
          if (!currentStory) {
            setLabels();
            renderShelf();
          } else if (!currentStory.language) {
            setLabels();
            if (reader) renderReader();
            else codexView?.draw(content);
          }
        });
      }, recoveryMode));
    }
    langRow.append(langGroup);
    general.append(langRow);
    modal.append(general);

    const appearance = node('section', '', 'settings-section');
    appearance.append(node('h3', tApp('settingsAppearance'), 'settings-section-title'));
    const themeRow = node('div', '', 'settings-field');
    const themeHeader = node('div', '', 'settings-field-row');
    themeHeader.append(node('span', tApp('appTheme'), 'settings-label'));
    const themeGroup = node('div', '', 'settings-segmented');
    themeGroup.setAttribute('role', 'group');
    themeGroup.setAttribute('aria-label', tApp('appTheme'));
    for (const [value, key] of [['system', 'themeSystem'], ['dark', 'themeDark'], ['light', 'themeLight']]) {
      themeGroup.append(segButton(tApp(key), activeTheme === value, 'theme:' + value, () => {
        if (activeTheme === value) return;
        void runAction('theme:' + value, async () => {
          const updated = await invoke('theme', value);
          syncMeta(updated);
          if (shelf) {
            shelf.theme = updated.theme;
            shelf.resolvedTheme = updated.resolvedTheme;
            shelf.manuscriptAppearance = updated.manuscriptAppearance;
          }
          applyTheme();
        });
      }, recoveryMode));
    }
    themeHeader.append(themeGroup);
    themeRow.append(themeHeader);
    if (activeTheme === 'system') {
      const resolvedKey = currentResolved === 'light' ? 'themeLight' : 'themeDark';
      themeRow.append(node('p', tApp('themeSystemDetail', { resolved: tApp(resolvedKey) }), 'settings-note'));
    }
    appearance.append(themeRow);

    const manuscriptRow = node('div', '', 'settings-field-row');
    manuscriptRow.append(node('span', tApp('manuscriptAppearance'), 'settings-label'));
    const manuscriptGroup = node('div', '', 'settings-segmented');
    manuscriptGroup.setAttribute('role', 'group');
    manuscriptGroup.setAttribute('aria-label', tApp('manuscriptAppearance'));
    for (const [value, key] of [['follow', 'manuscriptFollow'], ['paper', 'manuscriptPaper']]) {
      manuscriptGroup.append(segButton(tApp(key), activeManuscript === value, 'manuscript:' + value, () => {
        if (activeManuscript === value) return;
        void runAction('manuscript:' + value, async () => {
          const updated = await invoke('manuscriptAppearance', value);
          syncMeta(updated);
          if (shelf) {
            shelf.theme = updated.theme;
            shelf.resolvedTheme = updated.resolvedTheme;
            shelf.manuscriptAppearance = updated.manuscriptAppearance;
          }
          applyTheme();
        });
      }, recoveryMode));
    }
    manuscriptRow.append(manuscriptGroup);
    appearance.append(manuscriptRow);
    modal.append(appearance);

    const libraries = node('section', '', 'settings-section');
    libraries.append(node('h3', tApp('libraries'), 'settings-section-title'));
    if (recoveryMode) {
      libraries.append(
        node('p', tApp('settings_' + shelf.recovery.kind), 'settings-note'),
        node('p', shelf.recovery.file, 'settings-path')
      );
    } else {
      const codexCard = node('div', '', 'settings-library-card');
      const codexHead = node('div', '', 'settings-library-head');
      codexHead.append(node('span', tApp('codexLibraryLabel'), 'settings-label'));
      const chooseCodexBtn = button(tApp('chooseCodex'), () => {
        void runAction('choose-codex', async () => {
          if (codexView) {
            codexView.closeMap?.();
            if (!(await codexView.canLeave())) return;
          }
          const next = await invoke('chooseCodex');
          if (!next) return;
          ++request;
          currentStory = codexView = reader = chapter = manuscript = chapterError = passage = undefined;
          shelf = next;
          syncMeta(next);
          status.textContent = '';
          render();
        });
      }, 'btn-quiet');
      chooseCodexBtn.dataset.settingsFocus = 'choose-codex';
      chooseCodexBtn.disabled = busy || working;
      codexHead.append(chooseCodexBtn);
      codexCard.append(codexHead, node('p', shelf?.hasCodex ? shelf.codexLocation : tApp('noCodexLibrary'), 'settings-path'));
      libraries.append(codexCard);
      if (shelf?.hasCodex && shelf.layoutBackupFolder) {
        libraries.append(node('p', tApp('layoutBackupLocation'), 'settings-note'),
          node('p', shelf.layoutBackupFolder, 'settings-path'));
      }

      if (shelf?.hasCodex && !shelf.needsMigration) {
        const neoHead = node('div', '', 'settings-library-head');
        neoHead.append(node('span', tApp('neoLibrariesLabel'), 'settings-label'));
        const addSourceBtn = button(tApp('chooseSource'), () => {
          void runAction('choose-source', async () => {
            const next = await invoke('chooseSource');
            if (!next) return;
            shelf = next;
            syncMeta(next);
            if (codexView) await refreshOpenWorkspaceAfterSourceChange();
            else renderShelf();
          });
        }, 'btn-quiet');
        addSourceBtn.dataset.settingsFocus = 'choose-source';
        addSourceBtn.disabled = busy || working;
        neoHead.append(addSourceBtn);
        libraries.append(neoHead);

        if (!shelf.sources.length) {
          libraries.append(node('p', tApp('noNeoLibraries'), 'settings-note'));
        } else {
          const list = node('div', '', 'settings-source-list');
          for (const [index, source] of shelf.sources.entries()) {
            const { name, count } = sourceSummary(source, index, lang);
            const row = node('div', '', 'settings-source-item');
            const top = node('div', '', 'settings-source-top');
            const titleWrap = node('span', '', 'settings-source-name');
            titleWrap.append(node('span', name));
            if (source.id === shelf.active) titleWrap.append(node('span', tApp('activeSourceBadge'), 'settings-badge'));
            const actions = node('div', '', 'settings-source-actions');
            if (source.mapped && source.id !== shelf.active) {
              const activateBtn = button(tApp('setActiveSource'), () => {
                void runAction('locate:' + source.id, async () => {
                  const next = await invoke('activate', source.id);
                  if (!next) return;
                  shelf = next;
                  if (codexView) await refreshOpenWorkspaceAfterSourceChange();
                  else renderShelf();
                });
              }, 'btn-quiet');
              activateBtn.setAttribute('aria-label', tApp('setActiveSourceFor', { name }));
              activateBtn.dataset.settingsFocus = 'activate:' + source.id;
              activateBtn.disabled = busy || working;
              actions.append(activateBtn);
            }
            const locateBtn = button(tApp('locateSource'), async () => {
              if (!await confirmApp({
                title: tApp('remap'),
                message: tApp('remapSourceDetail'),
                confirmLabel: tApp('remap')
              })) return;
              void runAction('locate:' + source.id, async () => {
                const next = await invoke('chooseSource', source.id);
                if (!next) return;
                shelf = next;
                if (codexView) await refreshOpenWorkspaceAfterSourceChange();
                else renderShelf();
              });
            }, 'btn-quiet');
            locateBtn.setAttribute('aria-label', tApp('locateSourceFor', { name }));
            locateBtn.dataset.settingsFocus = 'locate:' + source.id;
            locateBtn.disabled = busy || working;
            actions.append(locateBtn);
            top.append(titleWrap, actions);
            row.append(top, node('p', source.mapped ? source.location : tApp('sourceNotLocated'), 'settings-path'));
            if (count) row.append(node('p', count, 'settings-note'));
            list.append(row);
          }
          libraries.append(list);
        }
      }
    }
    modal.append(libraries);

    const footer = node('div', '', 'codex-modal-actions');
    const doneBtn = button(tApp('done'), () => close(), 'btn-gold compact');
    doneBtn.dataset.settingsFocus = 'done';
    doneBtn.disabled = busy;
    footer.append(doneBtn);
    modal.append(footer);

    if (focusKey) {
      (modal.querySelector(`[data-settings-focus="${CSS.escape(focusKey)}"]`) || modal).focus({ preventScroll: true });
    }
  }

  appSettingsModal = {
    focus: () => modal.focus({ preventScroll: true }),
    refresh: () => {
      if (busy) return;
      const focused = modal.contains(document.activeElement) ? document.activeElement.dataset.settingsFocus : undefined;
      renderBody(focused);
    }
  };
  renderBody('done');
}

async function openCodexSettings(storyId) {
  if (closing || working || codexSettingsModal || document.querySelector('.codex-modal')) return;
  // Guard competing actions without disabling controls rebuilt during this read.
  working = 'codex-settings';
  try {
    const latest = await invoke('shelf');
    shelf = latest;
    syncMeta(latest);
  } catch (error) {
    status.textContent = t(error.message);
    return;
  } finally {
    finishWorking();
  }
  if (closing || document.querySelector('.codex-modal')) return;

  let codex = shelf?.stories.find(item => item.id === storyId);
  if (!codex) {
    render();
    return;
  }
  let currentRevision = codex.revision;
  let draftName = codex.title;
  let busy = false;
  let errorMsg = '';
  let isConflict = false;
  let coverStatus = '';

  const codexLang = () => codex.language || appLanguage;
  const tc = (key, args = {}) => formatIn(codexLang(), key, args);

  const { modal, heading, close } = openWorkspaceModal(node, tc('codexSettings'), {
    onClose: () => { codexSettingsModal = undefined; },
    canClose: () => !busy,
    fallbackFocus: () => document.getElementById('codex-settings-btn') || document.getElementById('cover-menu-' + storyId)
  });
  modal.classList.add('settings-modal');
  codexSettingsModal = { focus: () => modal.focus({ preventScroll: true }) };

  async function refreshMetadata() {
    const latest = await invoke('shelf');
    shelf = latest;
    syncMeta(latest);
    const found = latest.stories.find(item => item.id === storyId);
    if (!found) {
      close();
      if (currentStory?.id === storyId) await goHome();
      else renderShelf();
      return false;
    }
    codex = found;
    currentRevision = found.revision;
    if (currentStory?.id === storyId) {
      const langChanged = (currentStory.language || appLanguage) !== (found.language || appLanguage);
      Object.assign(currentStory, found);
      if (!found.language) delete currentStory.language;
      if (!found.cover) delete currentStory.cover;
      if (langChanged) {
        setLabels();
        codexView?.draw(content);
      } else {
        setLabels();
        codexView?.updateTitle();
      }
    }
    return true;
  }

  async function runCodexAction(focusKey, task) {
    if (busy || working) return;
    busy = true;
    errorMsg = '';
    coverStatus = '';
    isConflict = false;
    renderBody(focusKey);
    try {
      await task();
    } catch (error) {
      isConflict = error.message === 'conflict';
      errorMsg = tc(error.message) + (error.details?.cleanup
        ? ' ' + tc('imageCleanup', { file: error.details.cleanup }) : '');
    } finally {
      busy = false;
      if (modal.isConnected) renderBody(focusKey);
    }
  }

  function renderBody(focusKey) {
    const lang = codexLang();
    heading.textContent = tc('codexSettings');
    modal.lang = lang;
    modal.replaceChildren(heading);

    if (errorMsg) {
      const alert = node('div', '', 'settings-feedback');
      alert.setAttribute('role', 'alert');
      alert.append(node('span', errorMsg));
      if (isConflict) {
        const refreshBtn = button(tc('refresh'), () => {
          void runCodexAction('name-input', async () => {
            if (await refreshMetadata()) draftName = codex.title;
          });
        }, 'btn-quiet');
        refreshBtn.dataset.settingsFocus = 'conflict-refresh';
        refreshBtn.disabled = busy;
        alert.append(refreshBtn);
      }
      modal.append(alert);
    }

    const nameSection = node('section', '', 'settings-section');
    nameSection.append(node('label', tc('recordName'), 'settings-label'));
    const nameRow = node('div', '', 'settings-name-row');
    const nameInput = node('input', '', 'inline-text-input');
    nameInput.type = 'text';
    nameInput.value = draftName;
    nameInput.maxLength = 512;
    nameInput.disabled = busy;
    nameInput.dataset.settingsFocus = 'name-input';
    nameInput.setAttribute('aria-label', tc('recordName'));
    const saveNameBtn = button(tc('saveRecord'), () => {
      if (!draftName.trim()) {
        errorMsg = tc('nameRequired');
        renderBody('name-input');
        return;
      }
      void runCodexAction('name-input', async () => {
        await invoke('changeCodex', codex.id, draftName.trim(), { expected: currentRevision });
        if (await refreshMetadata()) {
          draftName = codex.title;
          if (!currentStory) renderShelf();
        }
      });
    }, 'btn-gold compact');
    saveNameBtn.dataset.settingsFocus = 'save-name';
    const syncSaveState = () => {
      saveNameBtn.disabled = busy || !draftName.trim() || draftName.trim() === codex.title;
    };
    syncSaveState();
    nameInput.addEventListener('input', () => {
      draftName = nameInput.value;
      syncSaveState();
    });
    nameInput.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !saveNameBtn.disabled) {
        event.preventDefault();
        saveNameBtn.click();
      }
    });
    nameRow.append(nameInput, saveNameBtn);
    nameSection.append(nameRow);
    modal.append(nameSection);

    const langSection = node('section', '', 'settings-section');
    const langRow = node('div', '', 'settings-field-row');
    langRow.append(node('span', tc('language'), 'settings-label'));
    const langGroup = node('div', '', 'settings-segmented');
    langGroup.setAttribute('role', 'group');
    langGroup.setAttribute('aria-label', tc('language'));
    for (const [code, label] of [['en', 'English'], ['sv', 'Svenska']]) {
      const btn = button(label, () => {
        if (codex.language === code) return;
        void runCodexAction('codex-lang:' + code, async () => {
          await invoke('changeCodex', codex.id, undefined, { language: code, expected: currentRevision });
          if (await refreshMetadata() && !currentStory) renderShelf();
        });
      }, 'settings-seg-btn');
      btn.setAttribute('aria-pressed', String(lang === code));
      btn.dataset.settingsFocus = 'codex-lang:' + code;
      btn.disabled = busy;
      langGroup.append(btn);
    }
    langRow.append(langGroup);
    langSection.append(langRow);
    if (!codex.language) {
      langSection.append(node('p', tc('codexLanguageInherited'), 'settings-note'));
    }
    modal.append(langSection);

    const coverSection = node('section', '', 'settings-section');
    coverSection.append(node('h3', tc('codexCoverHeading'), 'settings-section-title'));
    const coverRow = node('div', '', 'codex-settings-cover-row');
    const previewFrame = node('div', '', 'codex-card-frame codex-settings-cover-preview');
    const previewTile = node('div', '', 'tile codex-tile');
    applyTileTone(previewTile, codex.id);
    const previewIcon = bookIcon();
    const previewTitle = node('span', codex.title, 'codex-tile-title');
    previewTile.append(previewIcon, previewTitle);
    previewTile.setAttribute('aria-hidden', 'true');
    previewFrame.append(previewTile);
    if (codex.cover) {
      showCover(codex, previewTile, previewFrame, previewIcon, previewTitle, () => {
        coverStatus = tc('coverUnavailable');
        const note = coverSection.querySelector('.settings-cover-status');
        if (note) {
          note.textContent = coverStatus;
          note.hidden = false;
        }
      });
    }

    const controls = node('div', '', 'codex-settings-cover-controls');
    const btnRow = node('div', '', 'settings-btn-row');
    const coverAction = (action, focus) => runCodexAction(focus, async () => {
      const result = await invoke('changeImage', shelf.libraryId, codex.id, null, currentRevision, action);
      if (!result) return;
      await refreshMetadata();
      if (!currentStory) renderShelf();
      if (result.cleanup) errorMsg = tc('imageCleanup', { file: result.cleanup });
    });
    const importBtn = button(tc(codex.cover ? 'replaceCover' : 'addCover'), () => {
      void coverAction('import', 'cover-import');
    }, 'btn-quiet');
    importBtn.dataset.settingsFocus = 'cover-import';
    importBtn.disabled = busy;
    btnRow.append(importBtn);
    if (codex.cover) {
      const removeBtn = button(tc('removeCover'), () => {
        void coverAction('remove', 'cover-import');
      }, 'btn-quiet');
      removeBtn.dataset.settingsFocus = 'cover-remove';
      removeBtn.disabled = busy;
      btnRow.append(removeBtn);
    }
    controls.append(btnRow);

    const checks = node('div', '', 'settings-checks');
    for (const [action, key, checked] of [
      ['name', 'coverShowName', codex.cover ? codex.cover.showName : true],
      ['icon', 'coverShowIcon', codex.cover ? codex.cover.showIcon : false]
    ]) {
      const labelEl = node('label', '', 'settings-check');
      const box = node('input');
      box.type = 'checkbox';
      box.checked = Boolean(checked);
      box.disabled = busy || !codex.cover;
      box.dataset.settingsFocus = 'cover-' + action;
      box.addEventListener('change', () => {
        void coverAction(action, 'cover-' + action);
      });
      labelEl.append(box, node('span', tc(key)));
      checks.append(labelEl);
    }
    controls.append(checks);
    const statusNote = node('p', coverStatus, 'settings-note settings-cover-status');
    statusNote.hidden = !coverStatus;
    controls.append(statusNote);
    coverRow.append(previewFrame, controls);
    coverSection.append(coverRow);
    modal.append(coverSection);

    const footer = node('div', '', 'codex-modal-actions');
    const closeBtn = button(tc('close'), () => close(), 'btn-quiet');
    closeBtn.dataset.settingsFocus = 'close';
    closeBtn.disabled = busy;
    footer.append(closeBtn);
    modal.append(footer);

    if (focusKey) {
      (modal.querySelector(`[data-settings-focus="${CSS.escape(focusKey)}"]`) || modal).focus({ preventScroll: true });
    }
  }

  renderBody('name-input');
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
    void (shelf.needsMigration === 'legacy' ? renderMigration(panel) : renderLayoutMigration(panel));
    return;
  }
  content.append(node('h1', t('shelf'), 'sr-only'));
  showProblems(content, shelf.bindingProblems);
  const stories = [...shelf.stories].sort((a, b) => a.title.localeCompare(b.title, effectiveLanguage()));
  const shelfSection = node('section', '', 'shelf codex-shelf');
  const shelfGrid = node('div', '', 'shelf-books codex-shelf-books');
  for (const item of stories) {
    const card = node('article', '', 'book-card codex-card codex-cover');
    const frame = node('div', '', 'codex-card-frame');
    const tile = button('', () => openStory(item), 'tile codex-tile');
    applyTileTone(tile, item.id);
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
          { label: t('codexSettings'), value: 'settings' },
          '-',
          { label: t('delete'), value: 'delete', danger: true }
        ], item.title);
        if (chosen === 'settings') await openCodexSettings(item.id);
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
  return formatChapterLabel(item, { t, catalogs, language: effectiveLanguage() });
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
      section.append(node('h3', t('scene', { n: new Intl.NumberFormat(effectiveLanguage()).format(index + 1) })));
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
  const previousScroll = content.querySelector('.reader-scroll')?.scrollTop;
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
  const right = node('div', '', 'codex-topbar-right');
  const appBtn = button('', () => openAppSettings(), 'topbar-icon-btn');
  appBtn.id = 'app-settings-btn';
  appBtn.setAttribute('aria-label', t('settings'));
  appBtn.title = t('settings');
  appBtn.append(appSettingsIcon());
  right.append(appBtn);
  bar.append(left, right);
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
  if (previousScroll !== undefined) scrollWrap.scrollTop = previousScroll;
}

function render() {
  setLabels();
  if (reader) renderReader();
  else if (codexView) codexView.draw(content);
  else renderShelf();
}

async function refreshOpenWorkspaceAfterSourceChange() {
  if (codexView) await codexView.load({ refreshSource: true });
  if (!reader) return;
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

async function update(action, leave = false, ...args) {
  if (working) return;
  if (leave && codexView && !(await codexView.canLeave())) return;
  working = true;
  for (const control of document.querySelectorAll('#shelf-settings, #content :is(button, select)')) {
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
    syncMeta(result);
    status.textContent = result.settingsBackup ? t('settingsBackup', { file: result.settingsBackup }) : '';
  } catch (error) {
    status.textContent = t(error.message);
  } finally {
    if (status.textContent === t('loading')) status.textContent = '';
    finishWorking();
    render();
  }
  if (['shelf', 'chooseSource', 'activate'].includes(action)) {
    await refreshOpenWorkspaceAfterSourceChange();
  }
}

async function openStory(item) {
  if (working || !item) return;
  working = true;
  let view;
  try {
    const { libraryId, preferences, codex, revision } = await invoke('openStory', item.id);
    shelfScroll = $('bookshelf-view').scrollTop;
    currentStory = codex;
    if (shelf) {
      const story = shelf.stories.find(story => story.id === item.id);
      if (story) story.revision = revision;
    }
    view = createWorkspace({
      codex: currentStory, libraryId, preferences, node, button, selectBox, t, invoke, chapterLabel, titleOf, goHome, openReader, drawBooks: showBooks,
      isVisible: () => codexView === view && !reader,
      refresh: render,
      setStatus: message => { if (codexView === view) status.textContent = message; },
      openAppSettings,
      openCodexSettings: () => { void openCodexSettings(currentStory.id); },
      appSettingsIcon,
      codexSettingsIcon
    });
    codexView = view;
    status.textContent = '';
  } catch (error) {
    status.textContent = t(error.message);
    return;
  } finally {
    finishWorking();
  }
  try {
    render();
    $('bookshelf-view').scrollTop = 0;
    await view.load();
  } catch (error) {
    status.textContent = t(error.message);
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
    syncMeta(shelf);
    status.textContent = '';
  } catch (error) {
    status.textContent = t(error.message);
  } finally {
    finishWorking();
    setLabels();
    renderShelf();
    $('bookshelf-view').scrollTop = shelfScroll;
  }
}

$('home').addEventListener('click', goHome);
$('shelf-settings').addEventListener('click', () => openAppSettings());
window.codex.onMenu(async action => {
  if (closing) return;
  if (action === 'home') await goHome();
  if (action === 'shelf') await update('shelf');
  if (action === 'settings') openAppSettings();
});
window.codex.onAppearance(({ theme, resolvedTheme: nextResolved, manuscriptAppearance: nextManuscript }) => {
  resolvedTheme = nextResolved;
  if (nextManuscript) manuscriptAppearance = nextManuscript;
  if (shelf) {
    shelf.theme = theme;
    shelf.resolvedTheme = nextResolved;
    if (nextManuscript) shelf.manuscriptAppearance = nextManuscript;
  }
  applyTheme();
  appSettingsModal?.refresh();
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
