import { dress, fitImage, plan } from './cover.js';
import { formatChapterLabel } from './occurrences.js';
import { parseProse } from './prose.js';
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
  if (response.error) throw new Error(response.error);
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

function coverTile(item, action, className = '') {
  const title = titleOf(item);
  const card = node('article', '', 'book-card ' + className);
  const cover = action ? button('', action, 'tile book') : node('div', '', 'tile book');
  cover.classList.toggle('offline', item.online === false);
  cover.setAttribute('aria-label', title);
  if (!action) cover.setAttribute('role', 'img');
  const typeset = node('span', '', 'b-text fallback-type');
  typeset.append(node('span', title, 'b-title'), node('span', item.author, 'b-author'));
  typeset.setAttribute('aria-hidden', 'true');
  cover.append(typeset);
  card.append(cover);
  return { card, cover, typeset };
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

function showGroup(container, name, items, tile) {
  if (!items.length) return;
  const group = node('section', '', 'shelf');
  const grid = node('div', '', 'shelf-books');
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
  const actions = node('div', '', 'codex-actions');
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
  if (picker) actions.append(button(t('backToBooks'), () => loadBooks(), 'btn-quiet'));
  else if (state.configured) actions.append(button('+ ' + t('addCodexBooks'), () => loadBooks(true), 'btn-quiet'));
  else actions.append(button(t('chooseSource'), () => update('chooseSource'), 'btn-gold'));
  if (!state.configured) panel.append(node('p', t('booksIntegrationIntro')));
  panel.append(actions);
  showProblems(panel, state.bindingProblems);
  if (state.warnings.length) panel.append(node('p', t('partial'), 'notice'));
  if (state.configured && !state.books.length) panel.append(node('p', t(picker ? 'emptyShelf' : 'noCodexBooks')));
  const online = new Map(state.books.filter(book => book.online).map(book => [book.id, book]));
  const grouped = new Set(state.shelves.flatMap(group => group.bookIds));
  const tile = item => {
    const { card, cover, typeset } = coverTile(item, picker ? undefined : () => select(item.bindingId));
    if (item.online) renderCover(cover, typeset, item, picker).catch(() => { cover.title = t('coverIssue'); });
    else card.append(node('small', t('offline')));
    if (picker && item.otherCodex) card.append(node('small', t('alreadyInCodex', { name: item.otherCodex })));
    else if (picker && item.member) card.append(node('small', t('bookIsMember')));
    else if (picker) card.append(button(t('addBookToCodex'), () => perform('addBook', item.id), 'btn-quiet'));
    else card.append(button(t('removeCodexBook'), async () => {
      if (await confirm({ title: t('removeCodexBook'), message: t('confirmRemoveCodexBook', { name: titleOf(item) }),
        confirmLabel: t('remove'), danger: true })) await perform('removeBook', item.bindingId);
    }, 'btn-quiet'));
    return card;
  };
  for (const group of state.shelves) {
    showGroup(panel, group.name || t('unnamedShelf'), group.bookIds.map(id => online.get(id)).filter(Boolean), tile);
  }
  showGroup(panel, t('unshelved'), state.books.filter(book => book.online && !grouped.has(book.id)), tile);
  showGroup(panel, t('unavailableShelf'), state.books.filter(book => !book.online), tile);
  if (picker && state.relinkTargets.length && state.relinkable?.length) {
    const controls = node('details');
    controls.append(node('summary', t('relink')));
    for (const item of state.relinkable) {
      const replacement = selectBox(state.relinkTargets.map(book => [book.id, titleOf(book)]), t('replacement'));
      controls.append(node('p', titleOf(item)), replacement, button(t('relink'), async () => {
        if (await confirm({ title: t('relink'), message: t('confirmRelinkBook', { name: titleOf(item) }),
          confirmLabel: t('relink') })) await perform('relink', item.bindingId, replacement.value);
      }));
    }
    panel.append(controls);
  }
}

function editCodex(item) {
  const { modal, close } = openWorkspaceModal(node, t(item ? 'renameStoryCodex' : 'newStoryCodex'));
  const input = node('input');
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
  const bookNames = new Map(data.books.map(item => [item.id, item.lastKnownTitle]));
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
    for (const item of data.books) row(titleOf({ title: item.lastKnownTitle }) + ' · ' + item.id, item, books, false);
    for (const collection of ['entities', 'categories', 'relationships', 'manuscript']) {
      if (!data[collection].length) continue;
      const title = { entities: 'migrationEntities', categories: 'category', relationships: 'relationships',
        manuscript: 'manuscriptReferences' }[collection];
      assignmentRows.append(node('h2', t(title)));
      for (const item of data[collection]) {
        const label = item.name || item.entityIds?.map(id => entityNames.get(id) || id).join(' ↔ ') ||
          [bookNames.get(item.target.bookId) || item.target.bookId, item.target.chapterId].join(' · ');
        row(label + ' · ' + item.id, item, records, true);
      }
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
  actions.append(button(t('newStoryCodex'), addName, 'btn-quiet'),
    button(t('migrationUseOne'), () => {
      names.splice(1);
      while (nameRows.children.length > 1) nameRows.lastElementChild.remove();
      for (const map of [books, records]) for (const id of Object.keys(map)) delete map[id];
      assignments();
    }, 'btn-quiet'),
    button(t('migrateAction'), async () => {
      const plan = { revision: data.revision, names: names.map(input => input.value), books, records };
      if (plan.names.some(name => !name.trim())) {
        status.textContent = t('nameRequired');
        return;
      }
      if (!await confirm({ title: t('migrateAction'), message: t('confirmMigration'), confirmLabel: t('migrateAction') })) return;
      try {
        shelf = await invoke('migrate', plan);
        status.textContent = '';
        render();
      } catch (error) {
        status.textContent = t(error.message);
      }
    }, 'btn-gold'));
  panel.append(nameRows, actions, assignmentRows);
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
  content.append(node('h1', t('shelf'), 'sr-only'),
    button('+ ' + t('newStoryCodex'), () => editCodex(), 'btn-quiet'));
  showProblems(content, shelf.bindingProblems);
  showGroup(content, '', [...shelf.stories].sort((a, b) => a.title.localeCompare(b.title, language)), item => {
    const { card } = coverTile(item, () => openStory(item), 'codex-cover');
    const controls = node('div', '', 'codex-actions');
    controls.append(button(t('rename'), () => editCodex(item), 'btn-quiet'),
      button(t('delete'), async () => {
        if (!await confirm({ title: t('deleteStoryCodex'), message: t('confirmDeleteStoryCodex', { name: item.title }),
          confirmLabel: t('delete'), danger: true })) return;
        try {
          await invoke('changeCodex', item.id, null);
          await update('shelf');
        } catch (error) {
          status.textContent = t(error.message);
        }
      }, 'btn-quiet'));
    card.append(controls);
    return card;
  });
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
  ++request;
  await invoke('closeStory');
  currentStory = codexView = reader = chapter = manuscript = chapterError = passage = undefined;
  setLabels();
  renderShelf();
  $('bookshelf-view').scrollTop = shelfScroll;
  status.textContent = '';
}

$('home').addEventListener('click', goHome);
$('close-libraries').addEventListener('click', () => { $('library-panel').hidden = true; });
window.codex.onMenu(async (action, value) => {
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
render();
await update('shelf');
