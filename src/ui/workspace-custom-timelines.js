import { mainTimeline, movedTimelineOrder, orderedTimelines, timelineFields, timelineOrderBetween } from './timeline-membership.js';
import { storySelect } from './workspace-timeline.js';

export function createCustomTimelines({ node, button, t, lang, getCatalog, actionModal, writeTimeline, reload,
  confirmModal, openMenuAt, anchorEntry, missing, entryTitle, labelForBook, redraw, persist, state }) {
  let records;
  let ordered;
  let membership;
  function timelines() {
    const current = getCatalog().timelines;
    if (records !== current) {
      records = current;
      ordered = orderedTimelines(records);
      membership = new Map(ordered.map(timeline => [timeline.id, new Set(timeline.entryIds)]));
    }
    return ordered;
  }
  const eligible = entryId => timelines().filter(timeline => !membership.get(timeline.id).has(entryId));
  const choices = () => [[mainTimeline, t('mainTimeline')], ...timelines().map(item => [item.id, item.name])];
  const select = id => {
    state.selected = id;
    state.parallel = false;
    persist();
    redraw();
  };

  function definition(original) {
    const libraryId = getCatalog().libraryId;
    let base = original;
    actionModal(t(original ? 'timelineEdit' : 'timelineNew'), ({ form, submit }) => {
      const field = node('label', '', 'story-select');
      const name = node('input');
      name.required = true;
      name.maxLength = 512;
      name.value = original?.name || '';
      name.dataset.timelineName = '';
      field.append(node('span', t('timelineName'), 'meta-label'), name);
      const mode = storySelect(node, t('timelineMode'), [
        ['manual', t('timelineManual')], ['entity', t('timelineEntityBased')]
      ], original?.mode || 'manual', validate);
      const entities = getCatalog().entities.filter(item => item.type !== 'event')
        .sort((a, b) => a.name.localeCompare(b.name, lang()));
      const entityChoices = [['', t('timelineChooseEntity')],
        ...entities.map(item => [item.id, item.name + ' · ' + t(item.type + 's')])];
      if (original?.entityId && !entities.some(item => item.id === original.entityId)) {
        entityChoices.push([original.entityId, missing(original.entityId)]);
      }
      const entity = storySelect(node, t('timelineBasis'), entityChoices, original?.entityId || '', validate);
      form.append(field, mode.field, entity.field);
      name.addEventListener('input', validate);
      function validate() {
        entity.field.hidden = mode.select.value !== 'entity';
        entity.select.disabled = entity.field.hidden;
        submit.disabled = !name.value.trim() || (!entity.field.hidden && !entity.select.value);
      }
      validate();
      return () => ({ name: name.value.trim(), mode: mode.select.value,
        ...(mode.select.value === 'entity' ? { entityId: entity.select.value } : {}) });
    }, async fields => {
      const id = await writeTimeline(libraryId, base, {
        ...fields, entryIds: base?.entryIds || [], order: base?.order ?? timelineOrderBetween(timelines().at(-1))
      });
      return () => select(id);
    }, { async error(error) {
      if (error.message !== 'conflict' || !base) return error.message;
      const loaded = await reload();
      const latest = loaded && timelines().find(item => item.id === base.id);
      if (!latest || !await confirmModal({ title: t('reviewConflict'), message: t('timelineDefinitionConflict'),
        detail: node('p', latest.name + ' · ' + t(latest.mode === 'entity' ? 'timelineEntityBased' : 'timelineManual') +
          (latest.entityId ? ' · ' + (getCatalog().entities.find(item => item.id === latest.entityId)?.name || missing(latest.entityId)) : '')),
        confirmLabel: t('keepLocalChanges'), cancelLabel: t('continueEditing') })) return error.message;
      base = latest;
      return 'retryStorySave';
    } });
  }

  function adjustEntry(libraryId, timeline, entryId, add) {
    const ids = new Set(timeline.entryIds);
    if (ids.has(entryId) === add) return;
    if (add) ids.add(entryId);
    else ids.delete(entryId);
    return writeTimeline(libraryId, timeline, { ...timelineFields(timeline), entryIds: [...ids] });
  }

  function contextual(entry) {
    const libraryId = getCatalog().libraryId;
    let entryId = entry.record?.id || entry.entity?.id || entry.missingId;
    const available = eligible(entryId);
    if (!available.length) return;
    actionModal(t('timelineAddTo'), ({ form, submit }) => {
      form.append(node('p', entryTitle(entry)));
      const selected = new Set();
      submit.disabled = true;
      for (const timeline of available) {
        const label = node('label', '', 'timeline-choice');
        const input = node('input');
        input.type = 'checkbox';
        input.addEventListener('change', () => {
          if (input.checked) selected.add(timeline.id);
          else selected.delete(timeline.id);
          submit.disabled = !selected.size;
        });
        label.append(input, node('span', timeline.name));
        form.append(label);
      }
      return () => [...selected];
    }, async selected => {
      entryId ||= await anchorEntry(libraryId, entry);
      for (const id of selected) {
        const timeline = timelines().find(item => item.id === id);
        if (!timeline) throw new Error('conflict');
        await adjustEntry(libraryId, timeline, entryId, true);
      }
    }, { label: t('add'), async error(error) {
      return await reload() && error.message === 'conflict' ? 'timelineMembershipRetry' : error.message;
    } });
  }

  function addFromWorkspace(timeline, entries) {
    const libraryId = getCatalog().libraryId;
    let base = timeline;
    const anchored = new Map();
    timelines();
    const explicit = membership.get(timeline.id);
    const available = entries.filter(entry => entry.kind !== 'birth' && !entry.missingId &&
      !explicit.has(entry.record?.id || entry.entity?.id) &&
      (entry.entity || entry.canAnchor || (entry.record && entry.bookIds.length)))
      .map(entry => [entry, entryTitle(entry), entry.bookIds.map(labelForBook).join(' · ')]);
    actionModal(t('timelineAddEntries'), ({ form, submit }) => {
      let chosen;
      const search = node('input');
      search.type = 'search';
      search.placeholder = t('timelineFindEntry');
      search.setAttribute('aria-label', t('timelineFindEntry'));
      const { field, select } = storySelect(node, t('timelineEntry'), [], '', value => {
        chosen = value ? available[Number(value)]?.[0] : undefined;
        submit.disabled = !chosen;
      });
      function populate() {
        const needle = search.value.trim().toLocaleLowerCase(lang());
        select.replaceChildren();
        const prompt = node('option', t(available.length ? 'timelineChooseEntry' : 'timelineNoMatches'));
        prompt.value = '';
        select.append(prompt);
        available.forEach(([, name, books], i) => {
          const label = books ? name + ' · ' + books : name;
          if (!label.toLocaleLowerCase(lang()).includes(needle)) return;
          const option = node('option', label);
          option.value = String(i);
          select.append(option);
        });
        chosen = undefined;
        submit.disabled = true;
      }
      search.addEventListener('input', populate);
      form.append(search, field);
      populate();
      return () => chosen;
    }, async entry => {
      if (!anchored.has(entry)) anchored.set(entry, await anchorEntry(libraryId, entry));
      return void await adjustEntry(libraryId, base, anchored.get(entry), true);
    }, { label: t('add'), async error(error) {
      if (!await reload()) return error.message;
      base = timelines().find(item => item.id === timeline.id) || base;
      return 'timelineMembershipRetry';
    } });
  }

  function removeEntry(timeline, entry) {
    const libraryId = getCatalog().libraryId;
    let base = timeline;
    const id = entry.record?.id || entry.entity?.id || entry.missingId;
    actionModal(t('timelineRemoveEntry'), ({ form }) => {
      form.append(node('p', entryTitle(entry)));
      return () => id;
    }, () => adjustEntry(libraryId, base, id, false), { label: t('remove'), async error(error) {
      if (error.message !== 'conflict' || !await reload()) return error.message;
      const latest = timelines().find(item => item.id === base.id);
      if (!latest) return error.message;
      base = latest;
      return 'timelineMembershipRetry';
    } });
  }

  function navigation({ timeline, entries, startEvent, busy, quickEntry, canLeave = async () => true, onTimelineChange }) {
    const head = node('header', '', 'section-head story-panel-head custom-timeline-head');
    const actions = node('div', '', 'custom-timeline-actions');
    head.append(node('h2', t(state.parallel ? 'parallelTimelineHeading' : 'timeline')));
    if (!state.parallel) {
      const selector = storySelect(node, t('timeline'), choices(), state.selected, async id => {
        if (!(await canLeave())) {
          selector.select.value = state.selected;
          return;
        }
        onTimelineChange?.();
        select(id);
      });
      selector.select.dataset.storyFocus = 'timeline-select';
      selector.field.firstChild.classList.add('timeline-select-label');
      head.append(selector.field);
    }
    head.append(actions);
    const addAction = (labelKey, action, { prefix = '', focusKey = labelKey, className = 'section-action', disabled = false } = {}) => {
      const item = button(prefix + t(labelKey), action, className);
      item.disabled = disabled;
      item.dataset.storyFocus = focusKey;
      actions.append(item);
      return item;
    };
    if (state.parallel) {
      addAction('timelineNew', () => definition());
      addAction('timelineBackToList', () => {
        state.parallel = false;
        persist();
        redraw();
      });
      return head;
    }

    const toggleQuick = addAction('timelineAddEvent', () => quickEntry.toggle(), {
      prefix: '+ ',
      focusKey: 'quick-event-toggle',
      className: 'section-action timeline-quick-trigger' + (quickEntry.isOpen() ? ' is-active' : '')
    });
    toggleQuick.setAttribute('aria-expanded', String(Boolean(quickEntry.isOpen())));
    addAction('timelineCompare', async () => {
      if (!(await canLeave())) return;
      onTimelineChange?.();
      state.parallel = true;
      persist();
      redraw();
    });

    const more = button('⋯', async event => {
      const list = timelines();
      const up = timeline ? movedTimelineOrder(list, timeline.id, -1) : undefined;
      const down = timeline ? movedTimelineOrder(list, timeline.id, 1) : undefined;
      const menuItems = timeline ? [
        { label: t('timelineAddEntries'), value: 'addExisting', disabled: busy },
        { label: t('newEvent'), value: 'newEvent' },
        '-',
        { label: t('timelineNew'), value: 'newTimeline' },
        { label: t('timelineEdit'), value: 'edit' },
        ...(up === undefined ? [] : [{ label: t('timelineMoveUp'), value: { order: up } }]),
        ...(down === undefined ? [] : [{ label: t('timelineMoveDown'), value: { order: down } }]),
        { label: t('timelineDelete'), value: 'delete', danger: true }
      ] : [
        { label: t('newEvent'), value: 'newEvent' },
        { label: t('timelineNew'), value: 'newTimeline' }
      ];
      more.setAttribute('aria-expanded', 'true');
      const action = await openMenuAt(event, menuItems, timeline?.name || t('mainTimeline'));
      if (more.isConnected) more.removeAttribute('aria-expanded');
      if (action === 'addExisting') { addFromWorkspace(timeline, entries); return; }
      if (action === 'newEvent') {
        if (await canLeave()) startEvent(timeline?.id);
        return;
      }
      if (action === 'newTimeline') {
        if (await canLeave()) definition();
        return;
      }
      if (action === 'edit') { definition(timeline); return; }
      if (action !== 'delete' && !action?.order) return;
      if (action === 'delete' && !(await canLeave())) return;
      const libraryId = getCatalog().libraryId;
      const deleting = action === 'delete';
      actionModal(t(deleting ? 'timelineDelete' : 'timelineReorder'), ({ form }) => {
        form.append(node('p', deleting ? t('timelineConfirmDelete', { name: timeline.name }) : timeline.name));
        return () => deleting ? null : { ...timelineFields(timeline), order: action.order };
      }, async fields => {
        await writeTimeline(libraryId, timeline, fields);
        if (deleting) {
          onTimelineChange?.();
          return () => select(mainTimeline);
        }
      }, { label: t(deleting ? 'delete' : 'saveRecord') });
    }, 'entry-menu-btn');
    more.setAttribute('aria-label', t('moreActions'));
    more.setAttribute('aria-haspopup', 'menu');
    more.title = t('moreActions');
    more.dataset.storyFocus = 'moreActions';
    actions.append(more);
    return head;
  }

  return { timelines, choices, navigation, contextual, removeEntry,
    canAdd(entry) {
      const id = entry.record?.id || entry.entity?.id;
      return (entry.canAnchor || (entry.record && entry.bookIds.length) || entry.kind === 'event') &&
        timelines().some(timeline => !membership.get(timeline.id).has(id));
    }
  };
}
