import { displayDate } from './story-date.js';
import { agesForEntry, filterTimeline, timelineTypes } from './timeline.js';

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
  const menu = node('details', '', 'story-filter' + (chosen.size ? ' is-filtered' : ''));
  menu.dataset.storyFilter = id;
  const selectedLabels = options.filter(([value]) => chosen.has(value)).map(([, text]) => text);
  const summaryText = !selectedLabels.length ? label
    : selectedLabels.length === 1 ? label + ': ' + selectedLabels[0]
      : label + ': ' + selectedLabels[0] + ' +' + new Intl.NumberFormat(lang()).format(selectedLabels.length - 1);
  const summary = node('summary');
  summary.append(node('span', summaryText, 'story-filter-label'), node('span', '▾', 'story-filter-caret'));
  summary.lastChild.setAttribute('aria-hidden', 'true');
  summary.title = selectedLabels.length ? label + ': ' + selectedLabels.join(', ') : label;
  summary.dataset.storyFocus = 'filter:' + id;
  const choices = node('div', '', 'story-filter-choices');
  choices.setAttribute('role', 'group');
  choices.setAttribute('aria-label', label);
  const all = button(t('allFilterOptions'), () => {
    chosen.clear();
    changed();
  }, 'story-filter-all');
  all.setAttribute('aria-pressed', String(!chosen.size));
  all.dataset.storyFocus = 'filter-all:' + id;
  choices.append(all, node('div', '', 'pm-sep'));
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
  menu.addEventListener('toggle', () => {
    choices.classList.remove('align-end');
    if (menu.open && choices.getBoundingClientRect().right > window.innerWidth - 12) {
      choices.classList.add('align-end');
    }
  });
  menu.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !menu.open) return;
    event.preventDefault();
    menu.open = false;
    summary.focus();
  });
  menu.addEventListener('focusout', event => {
    // Pressing a label or blank space can blur the summary without a new focus target.
    // Closing here hides the hit target before Chromium finishes processing the press.
    if (event.relatedTarget && !menu.contains(event.relatedTarget)) menu.open = false;
  });
  menu.append(summary, choices);
  return menu;
}

export function renderTimeline({
  node, button, t, lang, catalog, entries, membership, showMembershipOrigin = false, busy, incomplete, filters,
  labelForBook, entryTitle, openEntry, entryActions, renderQuickEntry, redraw, persist
}) {
  const panel = node('section', '', 'story-panel');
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
  function resetFilters() {
    for (const [, , , chosen] of dimensions) chosen.clear();
    for (const menu of controls.querySelectorAll('details[open]')) menu.open = false;
    changed();
  }
  const reset = button(t('resetTimelineFilters'), resetFilters, 'section-action story-filter-reset');
  reset.dataset.storyFocus = 'filter-reset';
  reset.disabled = !dimensions.some(([, , , chosen]) => chosen.size);
  controls.append(reset);
  panel.append(controls);
  panel.addEventListener('click', event => {
    for (const menu of controls.querySelectorAll('details[open]')) {
      if (!menu.contains(event.target)) menu.open = false;
    }
  });

  const selected = catalog.entities.filter(entity => filters.entities[entity.type]?.has(entity.id));
  const { dated, undated } = filterTimeline(entries, { ...filters, entities: selected, membership });
  const quickEl = renderQuickEntry?.({ dated, undated, resetFilters });
  if (quickEl) panel.append(quickEl);

  if (busy) panel.append(node('p', t('loading'), 'story-secondary'));
  if (incomplete) {
    panel.append(node('p', t('incompleteTimeline'), 'story-secondary'));
  }

  const selectedCharacters = selected.filter(entity => entity.type === 'character');
  const characters = catalog.entities.filter(entity => entity.type === 'character' && entity.birthDate);
  function entryRow(entry) {
    const row = node('li', '', 'story-timeline-entry' + (entry.moment ? '' : ' is-undated'));
    const { chapter, record, inherited, status } = entry;
    if (entry.moment) {
      const time = node('span', entry.moment.time || t('dateOnly'),
        'story-time ' + (entry.moment.time ? 'has-time' : 'is-date-only'));
      row.append(time);
    }
    const body = node('div', '', 'story-entry-body');
    const title = entryTitle(entry);
    if (entry.missingId || (!entry.entity && !entry.bookIds.length)) {
      body.append(node('span', title, 'story-entry-title'));
    } else {
      body.append(button(title, () => { void openEntry(entry); }, 'relation-target story-entry-title'));
    }
    const metaRow = node('div', '', 'story-entry-meta');
    const kindTag = node('span', t('timeline_' + entry.kind), 'story-kind-tag');
    kindTag.dataset.kind = entry.kind;
    metaRow.append(kindTag);
    const meta = [...entry.bookIds.map(labelForBook)];
    if (inherited) meta.push(t('inheritedDate'));
    if (record?.sceneTime && !entry.moment) meta.push(t('sceneTimeWithoutDate', { time: record.sceneTime }));
    const included = membership?.get(entry);
    if (included?.automatic && chapter) meta.push(t('textualMentions'));
    else if (selected.length && chapter) meta.push(t('textualMentions'));
    if (showMembershipOrigin) {
      if (included?.automatic) meta.push(t('timelineAutomatic'));
      if (included?.manual) meta.push(t('timelineManualMember'));
    }
    if (meta.length) metaRow.append(node('span', meta.join(' · '), 'story-secondary'));
    if (status) metaRow.append(node('span', t('reference_' + status), 'story-status-tag is-warning'));
    body.append(metaRow);
    const ages = agesForEntry(entry, characters, selectedCharacters);
    if (ages.length) {
      const agesRow = node('div', '', 'story-ages');
      for (const { entity, age, birthday } of ages) {
        const number = new Intl.NumberFormat(lang()).format(age);
        agesRow.append(node('span', t(birthday ? 'ageBirthday' : 'ageAtEntry', { name: entity.name, age: number }),
          'story-age-chip' + (birthday ? ' is-birthday' : '')));
      }
      body.append(agesRow);
    }
    row.append(body);
    entryActions(row, body, entry, included);
    return row;
  }

  if (!dated.length && !busy) panel.append(node('p', t('noDatedEntries'), 'story-empty'));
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
    const summary = node('summary');
    const arrow = node('span', '▸', 'disclosure-arrow');
    arrow.setAttribute('aria-hidden', 'true');
    summary.append(arrow, node('span', t('undatedEntries', { n: new Intl.NumberFormat(lang()).format(undated.length) })));
    group.append(summary);
    const list = node('ul', '', 'story-timeline-list');
    for (const entry of undated) list.append(entryRow(entry));
    group.append(list);
    panel.append(group);
  }
  return panel;
}
