import { dress, fitImage, plan } from './cover.js';
import { formatChapterLabel } from './occurrences.js';
import { parseProse } from './prose.js';
import { createWorkspace } from './workspace.js';

const $ = id => document.getElementById(id);
const content = $('content');
const status = $('status');
const catalogs = Object.fromEntries(await Promise.all(['en', 'sv'].map(async language =>
  [language, await (await fetch(`locales/${language}.json`)).json()])));
let language = navigator.languages[0]?.toLowerCase().split('-')[0];
if (!Object.hasOwn(catalogs, language)) language = 'en';
let shelf;
let setup;
let destination;
let book;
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
  document.body.classList.toggle('in-workspace', Boolean(reader || (book && codexView)));
  const activeBook = reader?.book || book;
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
  if (shelf?.sources.length) {
    const select = selectBox(shelf.sources.map(sourceOption), t('sourceLabel'));
    select.value = shelf.active;
    select.addEventListener('change', () => update('activate', select.value));
    actions.append(select, button(t('remap'), () => update('chooseSource', shelf.active)));
  }
  if (shelf?.hasCodex) actions.append(button(t('chooseSource'), () => update('chooseSource')));
  if (!shelf?.recovery && (!shelf || shelf.hasCodex)) {
    actions.append(button(t('chooseCodex'), () => update('chooseCodex')));
  }
}

function titleOf(item) {
  return item.title || t('untitled');
}

function tile(item) {
  const title = titleOf(item);
  const card = node('article', '', 'book-card');
  const cover = item.online || item.bindingId ? button('', () => openBook(item),
    item.online ? 'tile book' : 'tile book offline') : node('div', '', 'tile book offline');
  cover.setAttribute('aria-label', title);
  const typeset = node('span', '', 'b-text fallback-type');
  typeset.append(node('span', title, 'b-title'), node('span', item.author, 'b-author'));
  typeset.setAttribute('aria-hidden', 'true');
  cover.append(typeset);
  card.append(cover);
  if (item.online) {
    renderCover(cover, typeset, item).catch(() => { cover.title = t('coverIssue'); });
  } else {
    card.append(node('small', t('offline')));
  }
  if (!item.online && shelf.relinkTargets.length) {
    const select = selectBox(shelf.relinkTargets.map(book => [book.id, titleOf(book)]), t('replacement'));
    const controls = node('div', '', 'relink');
    controls.append(select, button(t('relink'), () => update('relink', item.bindingId, select.value)));
    card.append(controls);
  } else if (item.canBind) {
    card.append(button(t('keepBook'), () => update('bind', item.id)));
  }
  return card;
}

async function renderCover(cover, typeset, item) {
  const source = await invoke('cover', item.id);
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

function showGroup(name, books) {
  const group = node('section', '', 'shelf');
  const grid = node('div', '', 'shelf-books');
  for (const item of books) grid.append(tile(item));
  group.append(node('h2', name, 'shelf-label'), grid);
  content.append(group);
}

function sourceOption(source, index) {
  const n = new Intl.NumberFormat(language).format(index + 1);
  return [source.id, t(source.title ? 'sourceWithTitle' : 'source', { n, title: source.title })];
}

function renderSetup() {
  const intro = node('section', '', 'setup');
  if (!setup || shelf.hasCodex) {
    const preparing = !shelf.hasCodex;
    intro.append(node('h1', t('sourceHeading')), node('p', t('chooseIntro')));
    const pick = preparing ? 'pickSetupSource' : 'chooseSource';
    const useDefault = preparing ? 'prepareSource' : 'selectSource';
    if (shelf.defaultSource) {
      intro.append(node('p', shelf.defaultSource, 'location'),
        button(t('useDefault'), () => update(useDefault), 'btn-gold'));
    }
    intro.append(button(t(shelf.defaultSource ? 'chooseOtherSource' : 'chooseSource'),
      () => update(pick),
      shelf.defaultSource ? undefined : 'btn-gold'));
  } else {
    intro.append(node('h1', t('codexHeading')), node('p', t('codexIntro')),
      node('p', destination?.location || setup.codex, 'location'));
    if (destination?.sources.length) {
      const select = selectBox([
        ['', t('pickSavedSource')], ...destination.sources.map(sourceOption), ['new', t('newSource')]
      ], t('sourceLabel'));
      const open = button(t('openCodex'), () => update('configure', select.value), 'btn-gold');
      select.value = destination.sourceId || '';
      open.disabled = !select.value;
      select.addEventListener('change', () => {
        destination.sourceId = select.value;
        open.disabled = !select.value;
      });
      intro.append(node('p', t('existingCodexIntro')), select, open);
    } else {
      intro.append(button(t(destination ? 'openCodex' : 'useCodexDefault'), () => destination
        ? update('configure') : update('inspectCodex'), 'btn-gold'));
    }
    intro.append(button(t('chooseOtherCodex'), () => update('pickSetupCodex')),
      button(t('back'), () => {
        setup = destination = undefined;
        renderShelf();
      }));
  }
  content.append(intro);
}

function renderShelf() {
  content.replaceChildren();
  if (!shelf) return;
  if (shelf.recovery) {
    const { file, kind, canReset } = shelf.recovery;
    const panel = node('section', '', 'setup');
    panel.append(node('h1', t('settingsRecovery')), node('p', file, 'location'),
      node('p', t('settings_' + kind)));
    if (canReset) panel.append(button(t('resetSettings'), () => update('resetSettings'), 'btn-gold'));
    content.append(panel);
    return;
  }
  if (shelf.bindingProblems.length) {
    const details = node('details', '', 'notice');
    details.open = true;
    details.append(node('summary', t('bindingProblems')));
    const issues = node('ul');
    for (const { file, kind, folderId } of shelf.bindingProblems) {
      issues.append(node('li', file + ' · ' + t('binding_' + kind, { folderId })));
    }
    details.append(issues);
    content.append(details);
  }
  if (!shelf.active) {
    renderSetup();
    return;
  }
  content.append(node('h1', t('shelf'), 'sr-only'));
  if (!shelf.sources.find(source => source.id === shelf.active)?.mapped) {
    content.append(node('p', t('mapIntro')), button(t('remap'), () => update('chooseSource', shelf.active)));
  }
  if (shelf.warnings.length) {
    const details = node('details', '', 'notice');
    details.append(node('summary', t('partial')));
    const issues = node('ul');
    for (const warning of shelf.warnings) {
      issues.append(node('li', [warning.id, t(warning.kind)].filter(Boolean).join(' · ')));
    }
    details.append(issues);
    content.append(details);
  }
  const online = new Map(shelf.books.filter(book => book.online).map(book => [book.id, book]));
  const grouped = new Set(shelf.shelves.flatMap(group => group.bookIds));
  for (const group of shelf.shelves) {
    showGroup(group.name || t('unnamedShelf'), group.bookIds.map(id => online.get(id)));
  }
  const unshelved = shelf.books.filter(book => book.online && !grouped.has(book.id));
  const offline = shelf.books.filter(book => !book.online);
  if (unshelved.length) showGroup(t('unshelved'), unshelved);
  if (offline.length) showGroup(t('unavailableShelf'), offline);
  if (!shelf.books.length && !shelf.shelves.length && !shelf.warnings.length &&
    shelf.sources.find(source => source.id === shelf.active)?.mapped) {
    content.append(node('p', t('emptyShelf')));
  }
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
  else if (book && codexView) codexView.draw(content);
  else renderShelf();
}

function setWorking(value) {
  working = value;
  for (const control of document.querySelectorAll(
    '#library-actions :is(button, select), #content :is(button, select)'
  )) {
    control.disabled = value;
  }
}

async function update(action, ...args) {
  if (working) return;
  const refreshWorkspace = action === 'shelf' && codexView && !reader;
  if (codexView && !refreshWorkspace && !(await codexView.canLeave())) return;
  setWorking(true);
  ++request;
  status.textContent = t('loading');
  let previousBook;
  let previousChapter;
  let previousReader;
  let retainedWorkspace;
  try {
    let result = await invoke(action, ...args);
    if (action === 'pickSetupSource' || action === 'prepareSource') {
      if (result) {
        setup = result;
        destination = undefined;
      }
      return;
    }
    if (action === 'inspectCodex' && !result.sources.length) {
      result = await invoke('configure');
    } else if (action === 'inspectCodex' || action === 'pickSetupCodex') {
      if (result) destination = result;
      return;
    }
    if (!result) {
      status.textContent = '';
      return;
    }
    if (action === 'shelf' && result.active === shelf?.active) {
      previousBook = result.books.find(item => item.id === book?.id);
      previousChapter = chapter?.id;
      if (reader && (reader.bindingId === book?.bindingId || !reader.bindingId)) previousReader = true;
      if (refreshWorkspace) {
        retainedWorkspace = codexView;
        book = previousBook || book;
      }
    } else if (refreshWorkspace) {
      setWorking(false);
      if (!(await codexView.canLeave())) return;
      setWorking(true);
    }
    status.textContent = result.settingsBackup ? t('settingsBackup', { file: result.settingsBackup }) : '';
    shelf = result;
    if (shelf.hasCodex) setup = destination = undefined;
    if (result.language) language = result.language;
    if (!retainedWorkspace) book = codexView = reader = chapter = manuscript = chapterError = passage = undefined;
  } catch (error) {
    status.textContent = t(error.message);
    return;
  } finally {
    if (status.textContent === t('loading')) status.textContent = '';
    working = false;
    render();
  }
  if (retainedWorkspace) {
    await retainedWorkspace.load({ currentBook: book, currentShelf: shelf });
  } else if (previousBook) {
    await openBook(previousBook);
    if (previousReader && previousBook.online && book === previousBook) await openReader(undefined, previousChapter);
  }
}

async function openBook(item) {
  if (working) return;
  ++request;
  if (!book) shelfScroll = $('bookshelf-view').scrollTop;
  book = item;
  reader = chapter = manuscript = chapterError = passage = undefined;
  const view = createWorkspace({
    book, shelf, node, button, selectBox, t, invoke, chapterLabel, titleOf, goHome, openReader,
    isVisible: () => codexView === view && !reader,
    refresh: render,
    setStatus: message => { if (codexView === view) status.textContent = message; }
  });
  codexView = view;
  status.textContent = '';
  render();
  $('bookshelf-view').scrollTop = 0;
  await view.load();
}

async function openReader(hit, previousChapter) {
  if (working || !book) return;
  if (codexView && !(await codexView.canLeave())) return;
  const token = ++request;
  const origin = book;
  status.textContent = t('loading');
  try {
    const sourceBook = hit?.sourceBook ?? await invoke('book', origin.id);
    if (token !== request) return;
    const detailScroll = content.querySelector('.codex-detail-scroll')?.scrollTop ?? 0;
    codexView.pause();
    reader = { book: { ...sourceBook, title: hit?.title || sourceBook.title || origin.title },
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
    const raw = reader.bindingId
      ? await invoke('boundChapter', reader.libraryId, reader.bindingId, item.id)
      : await invoke('chapter', reader.book.id, item.id);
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
  book = codexView = reader = chapter = manuscript = chapterError = passage = undefined;
  setLabels();
  renderShelf();
  $('bookshelf-view').scrollTop = shelfScroll;
  status.textContent = '';
}

$('home').addEventListener('click', goHome);
$('close-libraries').addEventListener('click', () => { $('library-panel').hidden = true; });
window.codex.onMenu(async (action, value) => {
  if (working) return;
  if (action === 'home') await goHome();
  if (action === 'shelf') await update('shelf');
  if (action === 'libraries') {
    const panel = $('library-panel');
    panel.hidden = !panel.hidden;
    if (!panel.hidden) $('close-libraries').focus();
  }
  if (action === 'language' || action === 'theme') {
    setWorking(true);
    try {
      await invoke(action, value);
      if (action === 'language') language = value;
      if (shelf) shelf[action] = value;
    } catch (error) {
      status.textContent = t(error.message);
    } finally {
      working = false;
      render();
    }
  }
});
render();
await update('shelf');
