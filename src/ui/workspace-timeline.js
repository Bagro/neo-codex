import { displayDate } from './story-date.js';
import { agesForEntry, filterTimeline, timelineEntries, timelineTypes } from './timeline.js';

export function storySelect(node, label, options, value, change) {
  const field = node('label', '', 'story-select');
  const select = node('select');
  field.append(node('span', label, 'meta-label'), select);
  for (const [value, text] of options) {
    const option = node('option', text);
    option.value = value;
    select.append(option);
  }
  select.value = value;
  select.addEventListener('change', () => change(select.value));
  return { field, select };
}

export function renderTimeline({
  node, button, t, lang, catalog, indexes, references, busy, filters, labelForBook, labelForEntry,
  showStructure, pick, redraw, bookId
}) {
  const panel = node('section', '', 'story-panel');
  const head = node('header', '', 'section-head');
  head.append(node('h2', t('timeline')));
  if (bookId) head.append(button(t('manuscriptStructure'), () => showStructure(bookId), 'section-action'));
  panel.append(head);
  const controls = node('details', '', 'story-filters');
  controls.open = filters.expanded;
  controls.addEventListener('toggle', () => {
    if (controls.isConnected) filters.expanded = controls.open;
  });
  const selected = catalog.entities.filter(entity => filters.entities[entity.type] === entity.id);
  const filterCount = selected.length + Number(!!filters.kind) + Number(!!filters.bookIds.size);
  controls.append(node('summary', t('timelineFilters') + (filterCount ? ' · ' + filterCount : '')));
  const books = node('fieldset', '', 'story-books-filter');
  books.append(node('legend', t('associatedBooks')));
  const all = button(t('allTimelineBooks'), () => { filters.bookIds.clear(); redraw(); }, 'section-action');
  all.setAttribute('aria-pressed', String(!filters.bookIds.size));
  books.append(all);
  const known = new Set(catalog.books.map(book => book.id));
  const bookIds = [...new Set([...known, ...catalog.manuscript.map(record => record.target.bookId),
    ...catalog.entities.flatMap(entity => entity.bookIds)])];
  for (const id of bookIds) {
    const label = node('label');
    const check = node('input');
    check.type = 'checkbox';
    check.dataset.storyFocus = 'filter-book:' + id;
    check.checked = filters.bookIds.has(id);
    check.addEventListener('change', () => {
      if (check.checked) filters.bookIds.add(id);
      else filters.bookIds.delete(id);
      redraw();
    });
    label.append(check, node('span', labelForBook(id)));
    books.append(label);
  }
  controls.append(books);
  const choices = node('div', '', 'story-selects');
  const entryType = storySelect(node, t('entryType'),
    [['', t('allEntries')], ...timelineTypes.map(kind => [kind, t('timeline_' + kind)])],
    filters.kind, kind => { filters.kind = kind; redraw(); });
  entryType.select.dataset.storyFocus = 'filter-entry-type';
  choices.append(entryType.field);
  for (const type of ['character', 'location', 'object']) {
    const matches = catalog.entities.filter(entity => entity.type === type)
      .sort((a, b) => a.name.localeCompare(b.name, lang()));
    const choice = storySelect(node, t(type), [['', t('anyEntity')], ...matches.map(item => [item.id, item.name])],
      filters.entities[type] || '', id => { filters.entities[type] = id; redraw(); });
    choice.select.dataset.storyFocus = 'filter-' + type;
    choices.append(choice.field);
  }
  controls.append(choices);
  panel.append(controls);
  if (busy) panel.append(node('p', t('loading'), 'story-secondary'));
  if ([...indexes.values()].some(index => index.incomplete)) {
    panel.append(node('p', t('incompleteTimeline'), 'story-secondary'));
  }

  const entries = timelineEntries(catalog, indexes, references);
  const { dated, undated } = filterTimeline(entries, { ...filters, entities: selected });
  const character = selected.find(entity => entity.type === 'character');
  const characters = catalog.entities.filter(entity => entity.type === 'character' && entity.birthDate);
  function entryRow(entry) {
    const row = node('li', '', 'story-timeline-entry');
    const { chapter, scene, record, entity, inherited, status } = entry;
    if (entry.moment) {
      const time = node('span', entry.moment.time || t('dateOnly'), 'story-time');
      row.append(time);
    }
    const body = node('div');
    const title = entity ? (entry.kind === 'birth' ? t('birthEntry', { name: entity.name }) : entity.name)
      : chapter ? labelForEntry(chapter, scene) : labelForEntry(undefined, undefined, record);
    body.append(button(title, () => {
      if (entity) void pick(entity);
      else void showStructure(entry.bookIds[0], { chapter, scene, record });
    }, 'relation-target'));
    const meta = [t('timeline_' + entry.kind), ...entry.bookIds.map(labelForBook)];
    if (inherited) meta.push(t('inheritedDate'));
    if (status) meta.push(t('reference_' + status));
    if (record?.sceneTime && !entry.moment) meta.push(t('sceneTimeWithoutDate', { time: record.sceneTime }));
    if (selected.length && chapter) meta.push(t('textualMentions'));
    body.append(node('span', meta.join(' · '), 'story-secondary'));
    for (const { entity, age, birthday } of agesForEntry(entry, characters, character)) {
      const number = new Intl.NumberFormat(lang()).format(age);
      body.append(node('span', t(birthday ? 'ageBirthday' : 'ageAtEntry', { name: entity.name, age: number }),
        'story-secondary'));
    }
    row.append(body);
    return row;
  }

  if (!dated.length && !busy) panel.append(node('p', t('noDatedEntries'), 'story-secondary'));
  let currentDate;
  let list;
  for (const entry of dated) {
    if (currentDate !== entry.moment.date) {
      currentDate = entry.moment.date;
      const group = node('section', '', 'story-day');
      group.append(node('h3', displayDate(currentDate, lang())));
      list = node('ol', '', 'story-timeline-list');
      group.append(list);
      panel.append(group);
    }
    list.append(entryRow(entry));
  }
  if (undated.length) {
    const group = node('details', '', 'story-undated');
    group.open = filters.undated;
    group.addEventListener('toggle', () => {
      if (group.isConnected) filters.undated = group.open;
    });
    group.append(node('summary', t('undatedEntries', { n: new Intl.NumberFormat(lang()).format(undated.length) })));
    const list = node('ul', '', 'story-timeline-list');
    for (const entry of undated) list.append(entryRow(entry));
    group.append(list);
    panel.append(group);
  }
  return panel;
}
