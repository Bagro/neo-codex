import { abstractCover } from './cover.js';
import { parseProse } from './prose.js';

const $ = id => document.getElementById(id);
const content = $('content');
const status = $('status');
const catalogs = Object.fromEntries(await Promise.all(['en', 'sv'].map(async language =>
  [language, await (await fetch(`locales/${language}.json`)).json()])));
let language = navigator.languages[0]?.toLowerCase().split('-')[0];
if (!Object.hasOwn(catalogs, language)) language = 'en';
let shelf;
let book;
let chapter;
let manuscript;
let chapterError;
let request = 0;
let working = false;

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
  $('language').value = language;
  document.documentElement.lang = language;
  for (const item of document.querySelectorAll('[data-label]')) {
    item.textContent = t(item.dataset.label);
  }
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
    const select = selectBox(shelf.sources.map((source, index) => {
      const n = new Intl.NumberFormat(language).format(index + 1);
      return [source.id, t(source.title ? 'sourceWithTitle' : 'source', { n, title: source.title })];
    }), t('sourceLabel'));
    select.value = shelf.active;
    select.addEventListener('change', () => update('activate', select.value));
    actions.append(select, button(t('remap'), () => update('chooseSource', shelf.active)));
  }
  actions.append(button(t('chooseSource'), () => update('chooseSource')),
    button(t('chooseCodex'), () => update('chooseCodex')));
}

function titleOf(item) {
  return item.title || t('untitled');
}

function tile(item) {
  const title = titleOf(item);
  const card = node('article', '', 'book-card');
  const cover = node('span', '', 'cover');
  const typeset = node('span', '', 'cover-type');
  typeset.append(node('span', title, 'cover-title'), node('span', item.author, 'cover-author'));
  typeset.setAttribute('aria-hidden', 'true');
  cover.append(typeset);
  const label = node('span', title, 'book-title');
  const tile = item.online ? button('', () => openBook(item.id), 'tile') : node('div', '', 'tile offline');
  tile.append(cover, label);
  if (item.online) {
    invoke('cover', item.id).then(plan => {
      if (!tile.isConnected) return;
      if (plan.mode === 'abstract') cover.prepend(abstractCover(plan.seed));
      if (plan.url) {
        const image = node('img');
        image.alt = '';
        image.addEventListener('load', () => {
          if (plan.mode === 'image') typeset.hidden = true;
        });
        image.addEventListener('error', () => {
          image.remove();
          cover.title = t('coverIssue');
        });
        image.src = plan.url;
        cover.prepend(image);
      } else if (plan.issue) {
        cover.title = t(plan.issue);
      }
    }).catch(() => { cover.title = t('coverIssue'); });
  } else {
    tile.append(node('small', t('offline')));
  }
  card.append(tile);
  if (!item.online && shelf.relinkTargets.length) {
    const select = selectBox(shelf.relinkTargets.map(book => [book.id, titleOf(book)]), t('replacement'));
    const controls = node('div', '', 'relink');
    controls.append(select, button(t('relink'), () => update('relink', item.bindingId, select.value)));
    card.append(controls);
  } else if (item.online && !item.bindingId) {
    card.append(button(t('keepBook'), () => update('bind', item.id)));
  }
  return card;
}

function renderShelf() {
  content.replaceChildren(node('h1', t('shelf')));
  if (!shelf?.active) {
    const intro = node('div', '', 'intro');
    intro.append(node('p', t('chooseIntro')),
      button(t('chooseSource'), () => update('chooseSource'), 'primary'));
    if (shelf?.hasDefaultSource) intro.append(button(t('useDefault'), () => update('defaultSource')));
    content.append(intro);
    return;
  }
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
  if (shelf.books.length) {
    const grid = node('div', '', 'shelf');
    for (const item of shelf.books) grid.append(tile(item));
    content.append(grid);
  } else if (!shelf.warnings.length && shelf.sources.find(source => source.id === shelf.active)?.mapped) {
    content.append(node('p', t('emptyShelf')));
  }
}

function chapterLabel(item) {
  if (item.issue) return t(item.issue);
  if (item.kind === 'unnumbered' && item.title) return item.title;
  const n = item.number ? new Intl.NumberFormat(language).format(item.number) : '';
  return [t(item.kind, { n }), item.title].filter(Boolean).join(' · ');
}

function renderManuscript() {
  const page = $('manuscript');
  page.replaceChildren();
  if (!chapter) {
    page.append(node('p', t(book.chapters.length ? 'pickChapter' : 'emptyBook')));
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
    for (const block of scene.blocks) section.append(node('p', block, 'prose'));
    page.append(section);
  }
}

function renderBook() {
  content.replaceChildren(node('h1', titleOf(book)));
  const layout = node('div', '', 'reader');
  const nav = node('nav');
  nav.setAttribute('aria-label', t('chapters'));
  nav.append(node('h2', t('chapters')));
  for (const item of book.chapters) {
    if (item.issue) {
      nav.append(node('p', t(item.issue)));
      continue;
    }
    const control = button(chapterLabel(item), () => openChapter(item));
    if (item.id === chapter?.id) control.setAttribute('aria-current', 'true');
    control.dataset.chapter = item.id;
    nav.append(control);
  }
  const page = node('article', '', 'manuscript');
  page.id = 'manuscript';
  layout.append(nav, page);
  content.append(layout);
  renderManuscript();
}

function render() {
  setLabels();
  renderLibraries();
  if (book) renderBook(); else renderShelf();
}

function setWorking(value) {
  working = value;
  for (const control of document.querySelectorAll(
    '#refresh, #language, #library-actions :is(button, select), #content :is(button, select)'
  )) {
    control.disabled = value;
  }
}

async function update(action, ...args) {
  if (working) return;
  setWorking(true);
  ++request;
  status.textContent = t('loading');
  let previousBook;
  let previousChapter;
  try {
    const result = await invoke(action, ...args);
    if (!result) {
      status.textContent = '';
      return;
    }
    if (action === 'shelf' && result.books.some(item => item.online && item.id === book?.id)) {
      previousBook = book.id;
      previousChapter = chapter?.id;
    }
    shelf = result;
    if (result.language) language = result.language;
    book = chapter = manuscript = chapterError = undefined;
    render();
    status.textContent = '';
  } catch (error) {
    status.textContent = t(error.message);
    render();
    return;
  } finally {
    setWorking(false);
  }
  if (previousBook) await openBook(previousBook, previousChapter);
}

async function openBook(id, previousChapter) {
  if (working) return;
  const token = ++request;
  status.textContent = t('loading');
  try {
    const next = await invoke('book', id);
    if (token !== request) return;
    book = { ...next, title: next.title || shelf?.books.find(item => item.id === id)?.title };
    chapter = manuscript = chapterError = undefined;
    renderBook();
    status.textContent = '';
    const choice = book.chapters.find(item => item.id === previousChapter && item.id);
    if (choice) await openChapter(choice);
  } catch (error) {
    if (token === request) status.textContent = t(error.message);
  }
}

async function openChapter(item) {
  if (working) return;
  const token = ++request;
  chapter = item;
  manuscript = chapterError = undefined;
  for (const control of content.querySelectorAll('[data-chapter]')) {
    if (control.dataset.chapter === item.id) control.setAttribute('aria-current', 'true');
    else control.removeAttribute('aria-current');
  }
  renderManuscript();
  status.textContent = t('loading');
  try {
    const raw = await invoke('chapter', book.id, item.id);
    if (token !== request) return;
    manuscript = { story: raw.story, scenes: parseProse(raw.html, raw.sections, raw.story) };
  } catch (error) {
    if (token !== request) return;
    chapterError = error.message;
  }
  status.textContent = '';
  renderManuscript();
}

$('home').addEventListener('click', () => {
  ++request;
  book = chapter = manuscript = chapterError = undefined;
  renderShelf();
  if (!working) status.textContent = '';
});
$('refresh').addEventListener('click', () => update('shelf'));
$('libraries').addEventListener('click', () => {
  const panel = $('library-panel');
  panel.hidden = !panel.hidden;
  $('libraries').setAttribute('aria-expanded', String(!panel.hidden));
});
$('language').addEventListener('change', async event => {
  try {
    await invoke('language', event.target.value);
    language = event.target.value;
    if (shelf) shelf.language = language;
    status.textContent = '';
  } catch (error) {
    status.textContent = t(error.message);
  }
  render();
});
render();
await update('shelf');
