import { entityMentionMatcher, excerpt } from './occurrences.js';
import { parseProse } from './prose.js';

const newRecordLabels = { character: 'newCharacter', location: 'newLocation', object: 'newObject' };

export function createWorkspace({ book, shelf, node, button, selectBox, t, invoke, chapterLabel,
  titleOf, isVisible, refresh, openReader, goHome, setStatus }) {
  let catalog;
  let loadError;
  let type = 'character';
  let selected;
  let allBooks = false;
  let query = '';
  let categoryFilter = 'all';
  let draft;
  let managingCategories = false;
  let categoryDraft;
  let relationshipDraft;
  let writing = false;
  let search;
  let occurrencePanel;

  const labelForBook = binding => {
    const current = shelf.books.find(item => item.bindingId === binding.id);
    const title = titleOf({ title: current?.title || binding.lastKnownTitle });
    return current?.online === false || !binding.mapped ? title + ' · ' + t('offline') : title;
  };
  const missing = id => t('unresolvedReference', { id });
  const sortBy = (items, title) => [...items].sort((a, b) => title(a).localeCompare(title(b), document.documentElement.lang));
  const controls = (...items) => {
    const line = node('div', '', 'workspace-actions');
    line.append(...items);
    return line;
  };

  function field(label, input) {
    const wrapper = node('label', label, 'record-field');
    wrapper.append(input);
    return wrapper;
  }

  function input(value, onChange, { multiline = false, required = false, max = 512 } = {}) {
    const element = node(multiline ? 'textarea' : 'input');
    element.value = value;
    element.required = required;
    element.maxLength = max;
    element.addEventListener('input', () => onChange(element.value));
    return element;
  }

  function form(action, ...items) {
    const panel = node('form', '', 'record-form');
    const save = button(t('saveRecord'), () => {}, 'record-primary');
    save.type = 'submit';
    save.disabled ||= writing;
    panel.append(...items, controls(save, button(t('cancel'), () => {
      draft = categoryDraft = relationshipDraft = undefined;
      redraw();
    })));
    panel.addEventListener('submit', event => {
      event.preventDefault();
      if (!writing) action();
    });
    return panel;
  }

  function redraw() {
    if (isVisible()) refresh();
  }

  async function load() {
    try {
      catalog = await invoke('records');
      loadError = undefined;
      if (categoryFilter && categoryFilter !== 'all' && !catalog.categories.some(item => item.id === categoryFilter)) {
        categoryFilter = 'all';
      }
    } catch (error) {
      loadError = error.message;
    }
  }

  async function change(collection, existing, fields, done = () => {}) {
    if (writing) return;
    writing = true;
    setStatus(t('loading'));
    redraw();
    try {
      const id = await invoke('changeRecord', catalog.libraryId, collection,
        existing?.id ?? null, existing?.revision ?? null, fields);
      await load();
      done(id);
      setStatus('');
    } catch (error) {
      setStatus(t(error.message));
    } finally {
      writing = false;
      redraw();
    }
  }

  function confirmDelete(collection, record, question, done) {
    if (window.confirm(t(question))) change(collection, record, null, done);
  }

  function changeView(nextType) {
    type = nextType;
    selected = draft = search = relationshipDraft = undefined;
    managingCategories = false;
    query = '';
    categoryFilter = 'all';
    redraw();
  }

  function pick(entity, keepFilter = false) {
    type = entity.type;
    selected = entity.id;
    draft = search = relationshipDraft = undefined;
    if (!entity.bookIds.includes(book.bindingId)) allBooks = true;
    managingCategories = false;
    query = '';
    if (!keepFilter) categoryFilter = 'all';
    redraw();
    document.querySelector('.codex-detail h2')?.focus();
  }

  function startEdit(entity) {
    draft = entity ? { name: entity.name, aliases: entity.aliases.join('\n'),
      description: entity.description, categoryId: entity.categoryId || '' }
      : { name: '', aliases: '', description: '', categoryId: '' };
    if (!entity) {
      selected = search = relationshipDraft = undefined;
    }
    redraw();
    document.querySelector('.record-form input')?.focus();
  }

  function entityFields(entity, overrides) {
    const { version, id, revision, ...fields } = entity;
    return { ...fields, ...overrides };
  }

  function editor(entity) {
    const items = [
      field(t('recordName'), input(draft.name, name => { draft.name = name; }, { required: true })),
      field(t('aliases'), input(draft.aliases, aliases => { draft.aliases = aliases; },
        { multiline: true, max: 131_328 })),
      field(t('description'), input(draft.description, description => { draft.description = description; },
        { multiline: true, max: 250_000 }))
    ];
    if (type === 'object') {
      const categories = sortBy(catalog.categories, item => item.name).map(item => [item.id, item.name]);
      if (draft.categoryId && !categories.some(([id]) => id === draft.categoryId)) {
        categories.push([draft.categoryId, missing(draft.categoryId)]);
      }
      const select = selectBox([['', t('noCategory')], ...categories], t('category'));
      select.value = draft.categoryId;
      select.addEventListener('change', () => { draft.categoryId = select.value; });
      items.push(field(t('category'), select));
    }
    return form(() => {
      const fields = {
        type, name: draft.name, description: draft.description,
        aliases: draft.aliases.split('\n').map(alias => alias.trim()).filter(Boolean),
        bookIds: entity?.bookIds ?? [book.bindingId]
      };
      if (draft.categoryId) fields.categoryId = draft.categoryId;
      return change('entities', entity, fields, id => {
        selected = id;
        draft = search = undefined;
        if (!matchesCategory(fields)) categoryFilter = 'all';
      });
    }, ...items);
  }

  function matchesCategory(entity) {
    return entity.type !== 'object' || categoryFilter === 'all' ||
      (entity.categoryId || '') === categoryFilter;
  }

  function sidebar() {
    const nav = node('nav', '', 'codex-sidebar');
    nav.setAttribute('aria-label', t(type + 's'));
    const searchBox = input(query, value => { query = value; list(); });
    searchBox.type = 'search';
    searchBox.placeholder = t('searchEntities');
    searchBox.setAttribute('aria-label', t('searchEntities'));
    const scope = selectBox([['book', t('thisBook')], ['all', t('wholeLibrary')]], t('entityScope'));
    scope.value = allBooks ? 'all' : 'book';
    scope.addEventListener('change', () => {
      allBooks = scope.value === 'all';
      list();
    });
    const results = node('div', '', 'entity-list');
    function list() {
      results.replaceChildren();
      const fold = value => value.normalize('NFC').toLocaleLowerCase(document.documentElement.lang);
      const needle = fold(query.trim());
      const matches = catalog.entities.filter(entity => entity.type === type &&
        (allBooks || entity.bookIds.includes(book.bindingId)) &&
        matchesCategory(entity) &&
        [entity.name, ...entity.aliases].some(name => fold(name).includes(needle)));
      for (const entity of sortBy(matches, item => item.name)) {
        const item = button(entity.name, () => pick(entity, true), 'entity-list-item');
        if (entity.id === selected && !managingCategories) item.setAttribute('aria-current', 'true');
        results.append(item);
      }
      if (!matches.length) results.append(node('p', t('noEntities')));
    }
    nav.append(controls(button(t(newRecordLabels[type]),
      () => { managingCategories = false; startEdit(); })));
    if (type === 'object') {
      nav.append(button(t('manageCategories'), () => {
        managingCategories = !managingCategories;
        categoryDraft = undefined;
        redraw();
      }));
    }
    nav.append(searchBox, scope);
    if (type === 'object' && catalog.categories.length) {
      const filter = node('details');
      const label = node('summary', t('filterCategory'));
      const choices = sortBy(catalog.categories, item => item.name).map(item => [item.id, item.name]);
      const select = selectBox([['all', t('allCategories')], ['', t('noCategory')], ...choices], t('filterCategory'));
      filter.open = categoryFilter !== 'all';
      select.value = categoryFilter;
      const updateLabel = () => {
        label.textContent = categoryFilter === 'all' ? t('filterCategory') :
          t('activeCategoryFilter', { category: select.selectedOptions[0].textContent });
      };
      select.addEventListener('change', () => {
        categoryFilter = select.value;
        updateLabel();
        list();
      });
      updateLabel();
      filter.append(label, select);
      nav.append(filter);
    }
    nav.append(results);
    list();
    return nav;
  }

  function categoryEditor(panel) {
    panel.append(node('h2', t('manageCategories')));
    for (const category of sortBy(catalog.categories, item => item.name)) {
      panel.append(controls(node('span', category.name), button(t('rename'), () => {
        categoryDraft = { id: category.id, name: category.name };
        redraw();
      }), button(t('deleteCategory'), () => confirmDelete('categories', category, 'confirmCategoryDelete',
        () => { categoryDraft = undefined; }))));
    }
    panel.append(button(t('newCategory'), () => { categoryDraft = { name: '' }; redraw(); }));
    if (categoryDraft) {
      const category = catalog.categories.find(item => item.id === categoryDraft.id);
      panel.append(form(() => change('categories', category, { name: categoryDraft.name },
        () => { categoryDraft = undefined; }),
      field(t('categoryName'), input(categoryDraft.name, name => { categoryDraft.name = name; }, { required: true }))));
    }
  }

  function section(title) {
    const group = node('section', '', 'record-section');
    group.append(node('h3', title));
    return group;
  }

  function listOption(items, label, actionLabel, action) {
    const select = selectBox([['', label], ...items], label);
    const add = button(actionLabel, () => { if (select.value) action(select.value); });
    add.disabled = true;
    select.addEventListener('change', () => { add.disabled = !select.value; });
    return controls(select, add);
  }

  function associatedBooks(entity) {
    const group = section(t('associatedBooks'));
    const known = new Map(catalog.books.map(binding => [binding.id, binding]));
    const save = bookIds => change('entities', entity, entityFields(entity, { bookIds }),
      () => { search = undefined; if (!bookIds.includes(book.bindingId)) allBooks = true; });
    for (const id of entity.bookIds) {
      const binding = known.get(id);
      group.append(controls(node('span', binding ? labelForBook(binding) : missing(id)),
        button(t('removeAssociation'), () => save(entity.bookIds.filter(bookId => bookId !== id)))));
    }
    if (!entity.bookIds.length) group.append(node('p', t('noAssociations')));
    const otherBooks = sortBy(catalog.books.filter(binding => binding.id !== book.bindingId &&
      !entity.bookIds.includes(binding.id)), labelForBook);
    if (!entity.bookIds.includes(book.bindingId) && known.has(book.bindingId)) {
      group.append(button(t('associateCurrent'), () => save([...entity.bookIds, book.bindingId])));
    }
    if (otherBooks.length) {
      group.append(listOption(otherBooks.map(binding => [binding.id, labelForBook(binding)]),
        t('chooseBook'), t('associateBook'), id => save([...entity.bookIds, id])));
    }
    return group;
  }

  function relationships(entity) {
    const group = section(t('relationships'));
    const existing = catalog.relationships.filter(item => item.entityIds.includes(entity.id));
    if (!existing.length) group.append(node('p', t('noRelationships')));
    for (const relationship of existing) {
      const other = relationship.entityIds.find(id => id !== entity.id);
      const related = catalog.entities.find(item => item.id === other);
      group.append(controls(node('span', relationship.label),
        related ? button(related.name, () => pick(related)) : node('span', missing(other)),
        button(t('editRecord'), () => {
          relationshipDraft = { item: relationship, other, label: relationship.label };
          redraw();
        }),
        button(t('removeRelationship'), () => confirmDelete('relationships', relationship,
          'confirmRelationshipDelete', () => { relationshipDraft = undefined; }))));
    }
    if (!relationshipDraft) {
      const choices = catalog.entities.filter(item => item.id !== entity.id);
      if (choices.length) group.append(button(t('newRelationship'), () => {
        relationshipDraft = { other: '', label: '' };
        redraw();
      }));
      return group;
    }
    const { item } = relationshipDraft;
    const fields = [];
    if (!item) {
      const other = selectBox([['', t('chooseEntity')], ...sortBy(catalog.entities.filter(record =>
        record.id !== entity.id), record => record.name).map(record =>
        [record.id, record.name + ' · ' + t(record.type)])], t('relatedEntity'));
      other.required = true;
      other.value = relationshipDraft.other;
      other.addEventListener('change', () => { relationshipDraft.other = other.value; });
      fields.push(field(t('relatedEntity'), other));
    }
    fields.push(field(t('relationshipLabel'), input(relationshipDraft.label,
      label => { relationshipDraft.label = label; }, { required: true })));
    group.append(form(() => change('relationships', item, {
      entityIds: [entity.id, relationshipDraft.other], label: relationshipDraft.label
    }, () => { relationshipDraft = undefined; }), ...fields));
    return group;
  }

  function drawOccurrences() {
    if (!isVisible() || !occurrencePanel?.isConnected || !search) return;
    occurrencePanel.replaceChildren(node('h3', t('occurrences')));
    if (!search.results.length && !search.running) occurrencePanel.append(node('p', t('noOccurrences')));
    if (search.running) occurrencePanel.append(node('p', t('findingOccurrences')));
    for (const { title, kind } of search.issues) {
      occurrencePanel.append(node('p', t('occurrenceIssue', { title, reason: t(kind) })));
    }
    const list = node('ul', '', 'occurrence-list');
    for (const hit of search.results.slice(0, search.limit)) {
      const reference = [hit.title, chapterLabel(hit.chapter)];
      if (hit.story) reference.push(t('scene', { n: new Intl.NumberFormat(document.documentElement.lang).format(hit.scene + 1) }));
      const entry = node('li');
      const open = button(reference.join(' · '), () => openReader(hit), 'occurrence');
      const quote = node('span', hit.quote.before, 'occurrence-excerpt');
      quote.append(node('mark', hit.quote.match), document.createTextNode(hit.quote.after));
      open.append(quote);
      entry.append(open);
      list.append(entry);
    }
    occurrencePanel.append(list);
    if (search.results.length > search.limit) occurrencePanel.append(button(t('moreOccurrences'), () => {
      search.limit += 50;
      drawOccurrences();
    }));
  }

  async function findOccurrences(entity, job) {
    const matches = entityMentionMatcher(entity);
    const current = () => search === job && isVisible();
    for (const id of entity.bookIds) {
      if (!current()) return;
      const binding = catalog.books.find(item => item.id === id);
      const fallback = binding ? titleOf({ title: binding.lastKnownTitle }) : missing(id);
      let sourceBook;
      try {
        sourceBook = await invoke('boundBook', catalog.libraryId, id);
      } catch (error) {
        job.issues.push({ title: fallback, kind: error.message });
        continue;
      }
      const title = sourceBook.title || fallback;
      let incomplete = false;
      for (const chapter of sourceBook.chapters) {
        if (!current()) return;
        try {
          if (!chapter.id) { incomplete = true; continue; }
          const raw = await invoke('boundChapter', catalog.libraryId, id, chapter.id);
          if (!current()) return;
          const scenes = parseProse(raw.html, raw.sections, raw.story);
          for (const [scene, { blocks }] of scenes.entries()) {
            for (const [block, text] of blocks.entries()) {
              for (const hit of matches(text)) {
                job.results.push({ id, title, libraryId: catalog.libraryId, sourceBook, chapter, story: raw.story, scene, block,
                  text, ...hit, quote: excerpt(text, hit) });
              }
            }
          }
        } catch {
          incomplete = true;
        }
      }
      if (incomplete) job.issues.push({ title, kind: 'incompleteManuscript' });
      if (current()) drawOccurrences();
    }
    job.running = false;
    if (current()) drawOccurrences();
  }

  function detail(entity) {
    const panel = node('article', '', 'codex-detail');
    if (managingCategories) {
      categoryEditor(panel);
      return panel;
    }
    if (draft) {
      panel.append(node('h2', entity?.name || t(newRecordLabels[type])), editor(entity));
      return panel;
    }
    if (!entity) {
      panel.append(node('p', t('chooseRecord')));
      return panel;
    }
    const heading = node('h2', entity.name);
    heading.tabIndex = -1;
    panel.append(heading);
    if (entity.aliases.length) panel.append(node('p', entity.aliases.join(' · '), 'record-aliases'));
    if (entity.categoryId) panel.append(node('p', catalog.categories.find(item => item.id === entity.categoryId)?.name
      || missing(entity.categoryId), 'record-category'));
    if (entity.description) panel.append(node('p', entity.description, 'record-description'));
    panel.append(controls(button(t('editRecord'), () => startEdit(entity)),
      button(t('deleteEntity'), () => confirmDelete('entities', entity, 'confirmEntityDelete', () => {
        selected = search = relationshipDraft = undefined;
      }))), associatedBooks(entity), relationships(entity));
    occurrencePanel = section(t('occurrences'));
    panel.append(occurrencePanel);
    return panel;
  }

  function draw(container) {
    const toolbar = node('nav', '', 'codex-toolbar');
    toolbar.setAttribute('aria-label', t('bookWorkspace'));
    const tabs = controls(...Object.keys(newRecordLabels).map(kind => {
      const control = button(t(kind + 's'), () => changeView(kind), 'codex-tab');
      control.setAttribute('aria-pressed', String(kind === type));
      control.disabled ||= writing;
      return control;
    }));
    toolbar.append(button('⇤ ' + t('shelf'), goHome, 'codex-shelf-back'), tabs);
    if (book.online) toolbar.append(button(t('manuscriptReader'), () => openReader(), 'codex-tab'));
    container.replaceChildren(node('h1', titleOf(book)), toolbar);
    if (!catalog || loadError) {
      container.append(node('p', t(loadError || 'loading')));
      return;
    }
    if (catalog.problems.length) {
      const warning = node('details', '', 'notice workspace-notice');
      warning.append(node('summary', t('recordProblems')));
      const list = node('ul');
      for (const { file, kind } of catalog.problems) {
        const message = kind.startsWith('record') ? kind : 'binding_' + kind;
        list.append(node('li', file + ' · ' + t(message)));
      }
      warning.append(list);
      container.append(warning);
    }
    if (!catalog.books.some(binding => binding.id === book.bindingId)) {
      container.append(node('p', t('unboundWorkspace')));
      return;
    }
    const layout = node('div', '', 'codex-layout');
    layout.inert = writing;
    const entity = catalog.entities.find(item => item.id === selected);
    layout.append(sidebar(), detail(entity));
    container.append(layout);
    if (entity && !draft && !managingCategories) {
      if (!search) {
        search = { results: [], issues: [], running: true, limit: 50 };
        void findOccurrences(entity, search);
      }
      drawOccurrences();
    }
  }

  return { draw, load, pause() {
    if (search?.running) search = undefined;
  } };
}
