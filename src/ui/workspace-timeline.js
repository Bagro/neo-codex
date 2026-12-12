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

function filterMenu({ node, button, t, lang, id, label, options, chosen, changed }) {
  const menu = node('details', '', 'story-filter');
  menu.dataset.storyFilter = id;
  const count = chosen.size ? ' · ' + new Intl.NumberFormat(lang()).format(chosen.size) : '';
  const summary = node('summary', label + count);
  summary.dataset.storyFocus = 'filter:' + id;
  const choices = node('div', '', 'story-filter-choices');
  choices.setAttribute('role', 'group');
  choices.setAttribute('aria-label', label);
  const all = button(t('allFilterOptions'), () => {
    chosen.clear();
    changed();
  }, 'section-action');
  all.setAttribute('aria-pressed', String(!chosen.size));
  all.dataset.storyFocus = 'filter-all:' + id;
  choices.append(all);
  for (const [value, text] of options) {
    const row = node('label');
    const check = node('input');
    check.type = 'checkbox';
    check.dataset.storyFocus = 'filter-option:' + id + ':' + value;
    check.checked = chosen.has(value);
    check.addEventListener('change', () => {
      if (check.checked) chosen.add(value);
      else chosen.delete(value);
      changed();
    });
    row.append(check, node('span', text));
    choices.append(row);
  }
  menu.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !menu.open) return;
    event.preventDefault();
    menu.open = false;
    summary.focus();
  });
  menu.addEventListener('focusout', event => {
    if (!menu.contains(event.relatedTarget)) menu.open = false;
  });
  menu.append(summary, choices);
  return menu;
}

export function renderTimeline({
  node, button, t, lang, catalog, indexes, references, busy, filters, labelForBook, labelForEntry,
  showStructure, pick, redraw, persist
}) {
  const panel = node('section', '', 'story-panel');
  const head = node('header', '', 'section-head');
  head.append(node('h2', t('timeline')));
  panel.append(head);
  const controls = node('div', '', 'story-filters');
  controls.setAttribute('role', 'group');
  controls.setAttribute('aria-label', t('timelineFilters'));

  function changed() {
    persist();
    redraw();
  }
  const known = new Set(catalog.books.map(book => book.id));
  const dimensions = [
    ['books', t('associatedBooks'), [...known].map(id => [id, labelForBook(id)]), filters.bookIds],
    ['kinds', t('entryType'), timelineTypes.map(kind => [kind, t('timeline_' + kind)]), filters.kinds]
  ];
  for (const type of ['character', 'location', 'object']) {
    const options = catalog.entities.filter(entity => entity.type === type)
      .sort((a, b) => a.name.localeCompare(b.name, lang())).map(entity => [entity.id, entity.name]);
    dimensions.push([type, t(type + 's'), options, filters.entities[type]]);
  }
  for (const [id, label, options, chosen] of dimensions) {
    const menu = filterMenu({ node, button, t, lang, id, label, options, chosen, changed });
    menu.querySelector('summary').addEventListener('click', () => {
      if (!menu.open) {
        for (const other of controls.querySelectorAll('details[open]')) other.open = false;
      }
    });
    controls.append(menu);
  }
  const reset = button(t('resetTimelineFilters'), () => {
    for (const [, , , chosen] of dimensions) chosen.clear();
    for (const menu of controls.querySelectorAll('details[open]')) menu.open = false;
    changed();
  }, 'section-action story-filter-reset');
  reset.dataset.storyFocus = 'filter-reset';
  reset.disabled = !dimensions.some(([, , , chosen]) => chosen.size);
  controls.append(reset);
  panel.append(controls);
  if (busy) panel.append(node('p', t('loading'), 'story-secondary'));
  if ([...indexes.values()].some(index => index.incomplete)) {
    panel.append(node('p', t('incompleteTimeline'), 'story-secondary'));
  }

  const entries = timelineEntries({ ...catalog,
    manuscript: catalog.manuscript.filter(record => known.has(record.target.bookId))
  }, indexes, references).map(entry => ({ ...entry, bookIds: entry.bookIds.filter(id => known.has(id)) }));
  const selected = catalog.entities.filter(entity => filters.entities[entity.type]?.has(entity.id));
  const { dated, undated } = filterTimeline(entries, { ...filters, entities: selected });
  const selectedCharacters = selected.filter(entity => entity.type === 'character');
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
    for (const { entity, age, birthday } of agesForEntry(entry, characters, selectedCharacters)) {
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
      if (group.isConnected && filters.undated !== group.open) {
        filters.undated = group.open;
        persist();
      }
    });
    group.append(node('summary', t('undatedEntries', { n: new Intl.NumberFormat(lang()).format(undated.length) })));
    const list = node('ul', '', 'story-timeline-list');
    for (const entry of undated) list.append(entryRow(entry));
    group.append(list);
    panel.append(group);
  }
  return panel;
}
