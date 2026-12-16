import { associationKey, eventDocuments, orderedPeriod, sortAssociations } from './document-chronology.js';
import { renderMarkdown } from './markdown.js';
import { displayDate, displayMoment, isStoryMoment } from './story-date.js';
import { storyDateFields } from './story-date-fields.js';
import { orderedTimelines } from './timeline-membership.js';
import { openWorkspaceModal } from './workspace-modal.js';

export const saveDelay = 450;
export const saveLimit = 5000;
const modes = ['edit', 'preview', 'split'];
const modeLabels = { edit: 'documentEdit', preview: 'documentPreview', split: 'documentSplit' };

const emptyFields = () => ({ title: '', body: '', bookIds: [], chronology: [] });
const savedFields = ({ title, body, bookIds, chronology }) => ({ title, body, bookIds, chronology });
const draftFields = draft => ({ ...savedFields(draft), title: draft.title.trim() });
const sameList = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sameFields = (a, b) => a.title === b.title && a.body === b.body &&
  sameList(a.bookIds, b.bookIds) && sameList(a.chronology, b.chronology);
const conflictMarkers = body => /^<<<<<<< /mu.test(body) && /^>>>>>>> /mu.test(body);

// Changes to independent members merge. A field changed locally wins over the external value.
function mergeFields(base, local, latest) {
  const keyed = items => new Map(items.map(item => [associationKey(item), item]));
  const [before, mine, theirs] = [base, local, latest].map(fields => keyed(fields.chronology));
  for (const key of before.keys()) if (!mine.has(key)) theirs.delete(key);
  for (const [key, item] of mine) {
    if (!sameList(item, before.get(key))) theirs.set(key, item);
  }
  return {
    title: local.title !== base.title ? local.title : latest.title,
    body: local.body !== base.body ? local.body : latest.body,
    bookIds: [...new Set([
      ...latest.bookIds.filter(id => !base.bookIds.includes(id) || local.bookIds.includes(id)),
      ...local.bookIds.filter(id => !base.bookIds.includes(id))
    ])].sort(),
    chronology: sortAssociations([...theirs.values()])
  };
}

export function createDocumentation({ node, button, selectBox, t, lang, foldText, invoke, codexId, catalog, labelForBook,
  openMenuAt, confirmModal, redraw, persist, setSaveState, saveQueue, preferences, isActive, openEvent, showInTimeline }) {
  let documents = [];
  let problems = [];
  let loaded = false;
  let loadError;
  let selected = preferences.selected;
  let query = preferences.query;
  let bookFilter = preferences.bookFilter;
  let mode = preferences.mode;
  const scroll = { list: preferences.listScroll, editor: preferences.editorScroll, preview: preferences.previewScroll };
  let draft;
  let pauseTimer;
  let limitTimer;
  let previewTimer;
  let elements = {};
  let restore;
  const folded = new WeakMap();

  const active = () => isActive() && elements.pane?.isConnected;
  const titleOf = document => document.title.trim() || t('untitledDocument');
  const bookName = id => {
    const binding = catalog().books.find(item => item.id === id);
    return binding ? labelForBook(binding) : t('unresolvedReference', { id });
  };

  function initDraft(document) {
    clearTimers();
    const base = document ? savedFields(document) : emptyFields();
    draft = { ...base, id: document?.id ?? null, revision: document?.revision ?? null, base,
      conflict: false, missing: false, error: null };
  }

  // A new file may keep references its original had, even unavailable ones.
  const referencesOf = ({ bookIds, chronology }) => ({ bookIds, chronology });

  const isDirty = () => Boolean(draft) && !sameFields(draftFields(draft), draft.base);
  const unsaved = () => Boolean(draft) && (isDirty() || draft.conflict || Boolean(draft.error));

  function clearTimers() {
    clearTimeout(pauseTimer);
    clearTimeout(limitTimer);
    pauseTimer = limitTimer = undefined;
  }

  // Save after a pause, and at a fixed interval while the author keeps writing.
  function schedule() {
    clearTimeout(pauseTimer);
    if (!draft || draft.conflict || !isDirty()) return;
    pauseTimer = setTimeout(() => { void flush(); }, saveDelay);
    limitTimer ??= setTimeout(() => { void flush(); }, saveLimit);
  }

  function flush() {
    clearTimers();
    const target = draft;
    return saveQueue.run(async () => {
      if (!target || target !== draft) return true;
      if (target.conflict) return false;
      const sent = draftFields(target);
      if (sameFields(sent, target.base)) {
        if (target.error) {
          target.error = null;
          updateFeedback();
        }
        return true;
      }
      target.error = null;
      setSaveState('saving');
      updateFeedback();
      let result;
      try {
        result = await invoke('changeDocument', codexId, target.id, target.revision, sent, target.carried);
      } catch (error) {
        if (error.message === 'conflict') target.conflict = true;
        else target.error = error.message || 'unreadable';
        setSaveState('');
        updateFeedback();
        return false;
      }
      accept(target, sent, result);
      setSaveState(isDirty() ? '' : 'saved');
      schedule();
      return true;
    });
  }

  function accept(target, sent, result) {
    const { id, revision, ...saved } = result;
    // Adopt the stored order of associations unless they changed during the write.
    for (const key of ['bookIds', 'chronology']) {
      if (sameList(target[key], sent[key])) target[key] = saved[key];
    }
    Object.assign(target, { id, revision, base: saved, carried: undefined });
    const index = documents.findIndex(item => item.id === id);
    const document = { ...saved, id, revision };
    if (index === -1) documents.push(document);
    else documents[index] = document;
    if (selected !== id) {
      selected = id;
      persist();
    }
    if (active()) renderList();
  }

  async function read() {
    const result = await invoke('documents', codexId);
    documents = result.documents;
    problems = result.problems;
    loaded = true;
    loadError = undefined;
  }

  function reconcile() {
    if (draft?.id) {
      const latest = documents.find(item => item.id === draft.id);
      if (!latest) {
        draft.conflict = draft.missing = true;
      } else if (latest.revision !== draft.revision) {
        if (isDirty() || draft.conflict) {
          draft.conflict = true;
          draft.missing = false;
        } else initDraft(latest);
      } else draft.conflict = draft.missing = false;
    } else if (!draft && selected) {
      const latest = documents.find(item => item.id === selected);
      if (latest) initDraft(latest);
      else if (!problems.length) selected = undefined;
    }
  }

  const snapshot = () => JSON.stringify([loadError, problems, documents.map(item => [item.id, item.revision]),
    draft?.id, draft?.revision, draft?.conflict]);

  // Reports whether anything shown from the documents changed.
  function load() {
    return saveQueue.run(async () => {
      const before = loaded && snapshot();
      try {
        await read();
        reconcile();
      } catch (error) {
        loadError = error.message || 'unreadable';
      }
      return before !== snapshot();
    });
  }

  async function confirmLeave() {
    await saveQueue.idle();
    const target = draft;
    while (target && target === draft && isDirty() && !target.conflict) {
      if (!await flush()) break;
    }
    if (unsaved()) {
      const discard = await confirmModal({ title: t('confirmDiscard'), message: t('confirmDiscardDocument'),
        confirmLabel: t('discard'), danger: true });
      if (!discard) return false;
      draft = undefined;
    }
    clearTimers();
    return true;
  }

  async function select(id) {
    if (draft && draft.id === id) return true;
    if (!await confirmLeave()) return false;
    const document = documents.find(item => item.id === id);
    selected = document?.id;
    draft = undefined;
    if (document) initDraft(document);
    scroll.editor = scroll.preview = 0;
    elements = {};
    setSaveState('');
    persist();
    redraw();
    return Boolean(document);
  }

  async function create() {
    if (!await confirmLeave()) return;
    selected = undefined;
    bookFilter = '';
    query = '';
    if (mode === 'preview') mode = 'edit';
    initDraft(null);
    scroll.editor = scroll.preview = 0;
    elements = {};
    setSaveState('');
    persist();
    redraw();
    elements.title?.focus({ preventScroll: true });
  }

  async function remove() {
    const target = draft;
    if (!target) return;
    const confirmed = await confirmModal({ title: t('deleteDocument'), message: t('confirmDocumentDelete'),
      confirmLabel: t('delete'), danger: true });
    if (!confirmed || draft !== target) return;
    clearTimers();
    await saveQueue.run(async () => {
      if (draft !== target) return;
      if (target.id) {
        try {
          await invoke('changeDocument', codexId, target.id, target.revision, null);
        } catch (error) {
          if (error.message === 'conflict') target.conflict = true;
          else target.error = error.message || 'unreadable';
          updateFeedback();
          return;
        }
        documents = documents.filter(item => item.id !== target.id);
      }
      draft = selected = undefined;
      setSaveState('');
      persist();
      redraw();
    });
  }

  function replaceDraft(document) {
    initDraft(document);
    elements = {};
    redraw();
  }

  async function review() {
    const target = draft;
    if (!target?.conflict) return;
    await load();
    if (draft !== target) return;
    const latest = documents.find(item => item.id === target.id);
    if (!latest) {
      const unreadable = problems.some(({ file }) => file.endsWith('/' + target.id + '.md'));
      const chosen = await confirmModal({ title: t('reviewConflict'),
        message: t(unreadable ? 'unavailableConflictDetail' : 'missingDocumentDetail'),
        confirmLabel: t(unreadable ? 'retryRefresh' : 'createReplacement'), cancelLabel: t('continueEditing'), danger: true });
      if (!chosen || draft !== target) return;
      if (unreadable) {
        await load();
        redraw();
        return;
      }
      Object.assign(target, { id: null, revision: null, base: emptyFields(), carried: referencesOf(target.base),
        conflict: false, missing: false });
      await flush();
      redraw();
      return;
    }
    const choice = await conflictChoice(latest);
    if (!choice || draft !== target) return;
    if (choice === 'external') {
      replaceDraft(latest);
      return;
    }
    if (choice === 'copy') {
      const local = draftFields(target);
      const carried = referencesOf(target.base);
      initDraft(null);
      Object.assign(draft, local, { carried });
      selected = undefined;
    } else {
      const merged = mergeFields(target.base, draftFields(target), savedFields(latest));
      Object.assign(target, merged, { base: savedFields(latest), revision: latest.revision, conflict: false });
    }
    await flush();
    elements = {};
    redraw();
  }

  function conflictChoice(latest) {
    return new Promise(resolve => {
      const { modal, close } = openWorkspaceModal(node, t('reviewConflict'), { onClose: resolve });
      modal.append(node('p', t('documentConflictDetail')));
      const detail = node('details', '', 'conflict-external');
      detail.append(node('summary', t('externalDocument')), node('p', titleOf(latest)),
        node('pre', latest.body, 'document-external-body'));
      modal.append(detail);
      const actions = node('div', '', 'codex-modal-actions');
      const cancel = button(t('continueEditing'), () => close(false), 'btn-quiet');
      actions.append(cancel,
        button(t('documentUseExternal'), () => close('external'), 'btn-quiet'),
        button(t('documentSaveCopy'), () => close('copy'), 'btn-quiet'),
        button(t('keepLocalChanges'), () => close('mine'), 'btn-gold compact'));
      modal.append(actions);
      cancel.focus();
    });
  }

  function change(values) {
    if (!draft) return;
    Object.assign(draft, values);
    renderAssociations();
    void flush();
  }

  // ---------- Associations ----------

  const eventOf = id => catalog().entities.find(item => item.id === id && item.type === 'event');
  const timelineName = id => catalog().timelines.find(item => item.id === id)?.name ?? t('unavailableTimeline');

  function associationLabel(item) {
    if (item.kind === 'event') {
      const event = eventOf(item.eventId);
      if (!event) return t('unresolvedReference', { id: item.eventId });
      return event.name + (event.moment ? ' · ' + displayMoment(event.moment, lang()) : '');
    }
    const when = item.kind === 'moment' ? displayMoment(item.moment, lang())
      : displayMoment(item.start, lang()) + ' – ' + displayMoment(item.end, lang());
    return item.timelineIds.length ? when + ' · ' + item.timelineIds.map(timelineName).join(', ') : when;
  }

  function removeAssociation(key) {
    change({ chronology: draft.chronology.filter(item => associationKey(item) !== key) });
  }

  function putAssociation(next, previousKey) {
    const items = new Map(draft.chronology.filter(item => associationKey(item) !== previousKey)
      .map(item => [associationKey(item), item]));
    const key = associationKey(next);
    const existing = items.get(key);
    if (existing?.timelineIds) next.timelineIds = [...new Set([...existing.timelineIds, ...next.timelineIds])].sort();
    items.set(key, next);
    change({ chronology: sortAssociations([...items.values()]) });
  }

  function chip(label, { unavailable, open, remove: onRemove, edit }) {
    const element = node('span', '', 'book-chip document-chip' + (unavailable ? ' is-unavailable' : ''));
    element.append(open ? button(label, open, 'relation-target document-chip-label') : node('span', label));
    if (edit) {
      const action = button('✎', edit, 'document-chip-action');
      action.setAttribute('aria-label', `${t('editRecord')}: ${label}`);
      action.title = t('editRecord');
      element.append(action);
    }
    const action = button('×', onRemove, 'document-chip-action');
    action.setAttribute('aria-label', `${t('removeAssociation_document')}: ${label}`);
    action.title = t('removeAssociation_document');
    element.append(action);
    return element;
  }

  function associationRow(label, items, add, empty) {
    const row = node('div', '', 'document-associations');
    row.append(node('span', label, 'meta-label'));
    if (!items.length) row.append(node('span', empty, 'section-empty'));
    row.append(...items);
    if (add) row.append(add);
    return row;
  }

  function renderAssociations() {
    const container = elements.associations;
    if (!container || !draft) return;
    const focus = container.contains(document.activeElement) && document.activeElement.getAttribute('aria-label');
    const books = draft.bookIds.map(id => chip(bookName(id), {
      unavailable: !catalog().books.find(item => item.id === id)?.mapped,
      remove: () => change({ bookIds: draft.bookIds.filter(value => value !== id) })
    }));
    const others = catalog().books.filter(binding => !draft.bookIds.includes(binding.id));
    let linkBook;
    if (others.length) {
      linkBook = button('+ ' + t('linkBook'), async event => {
        const chosen = await openMenuAt(event, others.map(binding => ({ label: labelForBook(binding), value: binding.id })),
          t('associatedBooks'));
        if (chosen) change({ bookIds: [...draft.bookIds, chosen].sort() });
      }, 'section-action');
    }
    const chronology = draft.chronology.map(item => {
      const key = associationKey(item);
      const event = item.kind === 'event' && eventOf(item.eventId);
      return chip(associationLabel(item), {
        unavailable: item.kind === 'event' ? !event
          : item.timelineIds.some(id => !catalog().timelines.some(timeline => timeline.id === id)),
        open: item.kind === 'event' ? event && (() => openEvent(event.id))
          : () => showInTimeline(draft.id, item),
        edit: item.kind === 'event' ? undefined : () => dateDialog(item.kind, item),
        remove: () => removeAssociation(key)
      });
    });
    const addChronology = button('+ ' + t('addToTimeline'), async event => {
      const chosen = await openMenuAt(event, [
        { label: t('documentDate'), value: 'moment' },
        { label: t('documentPeriod'), value: 'period' },
        ...(catalog().entities.some(item => item.type === 'event') ? [{ label: t('timeline_event'), value: 'event' }] : [])
      ], t('timeline'));
      if (chosen === 'event') eventDialog();
      else if (chosen) dateDialog(chosen);
    }, 'section-action');
    container.replaceChildren(
      associationRow(t('associatedBooks'), books, linkBook, t('noAssociations')),
      associationRow(t('timeline'), chronology, addChronology, t('noTimelineAssociations')));
    if (focus) {
      [...container.querySelectorAll('button')].find(item => item.getAttribute('aria-label') === focus)
        ?.focus({ preventScroll: true });
    }
  }

  function dateDialog(kind, existing) {
    const target = draft;
    const { modal, close } = openWorkspaceModal(node, t(kind === 'period' ? 'documentPeriod' : 'documentDate'));
    const form = node('form', '', 'story-form');
    const field = (label, value) => {
      const fields = storyDateFields({ node, t, dateLabel: label, moment: value });
      form.append(fields.element);
      return fields;
    };
    const first = kind === 'period' ? field('periodStart', existing?.start) : field('documentDate', existing?.moment);
    const last = kind === 'period' ? field('periodEnd', existing?.end) : undefined;
    const chosen = new Set(existing?.timelineIds);
    const known = orderedTimelines(catalog().timelines);
    const choices = [...known.map(item => [item.id, item.name]),
      ...[...chosen].filter(id => !known.some(item => item.id === id)).map(id => [id, t('unavailableTimeline')])];
    if (choices.length) {
      const group = node('fieldset', '', 'document-timeline-choices');
      group.append(node('legend', t('alsoShowOn'), 'meta-label'));
      for (const [id, name] of choices) {
        const label = node('label', '', 'timeline-choice');
        const check = node('input');
        check.type = 'checkbox';
        check.value = id;
        check.checked = chosen.has(id);
        check.addEventListener('change', () => check.checked ? chosen.add(id) : chosen.delete(id));
        label.append(check, node('span', name));
        group.append(label);
      }
      form.append(group);
    }
    const error = node('p', '', 'story-form-error');
    error.setAttribute('role', 'alert');
    error.hidden = true;
    const actions = node('div', '', 'codex-modal-actions');
    const submit = button(t('saveRecord'), () => {}, 'btn-gold compact');
    submit.type = 'submit';
    actions.append(button(t('cancel'), () => close(), 'btn-quiet'), submit);
    form.append(error, actions);
    // A message about earlier input must not outlive a correction.
    form.addEventListener('input', () => { error.hidden = true; });
    form.addEventListener('change', () => { error.hidden = true; });
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (draft !== target) return close();
      const values = [first, last].filter(Boolean).map(fields => fields.value());
      let message = values.every(isStoryMoment) ? undefined : 'invalidStoryDate';
      const timelineIds = [...chosen].sort();
      const next = kind === 'period' ? { kind, start: values[0], end: values[1], timelineIds }
        : { kind, moment: values[0], timelineIds };
      if (!message && kind === 'period' && !orderedPeriod(next)) message = 'periodOrder';
      if (message) {
        error.textContent = t(message);
        error.hidden = false;
        return;
      }
      close();
      putAssociation(next, existing && associationKey(existing));
    });
    modal.append(form);
    first.date.focus();
  }

  function eventDialog() {
    const target = draft;
    const { modal, close } = openWorkspaceModal(node, t('timeline_event'));
    const search = node('input', '', 'sidebar-search');
    search.type = 'search';
    search.setAttribute('aria-label', t('searchEvents'));
    search.placeholder = t('searchEvents');
    const results = node('div', '', 'document-event-results');
    const linked = new Set(draft.chronology.map(item => item.eventId));
    const events = catalog().entities.filter(item => item.type === 'event' && !linked.has(item.id))
      .sort((a, b) => a.name.localeCompare(b.name, lang()));
    function show() {
      const needle = foldText(search.value);
      results.replaceChildren(...events.filter(item => !needle || foldText(item.name).includes(needle)).slice(0, 100)
        .map(item => button(item.name + (item.moment ? ' · ' + displayDate(item.moment.date, lang()) : ''), () => {
          close();
          if (draft === target) putAssociation({ kind: 'event', eventId: item.id });
        }, 'entity-list-item')));
      if (!results.childElementCount) results.append(node('p', t('noEntities'), 'section-empty'));
    }
    search.addEventListener('input', show);
    const actions = node('div', '', 'codex-modal-actions');
    actions.append(button(t('cancel'), () => close(), 'btn-quiet'));
    modal.append(search, results, actions);
    show();
    search.focus();
  }

  // ---------- Rendering ----------

  function matches(document, needle) {
    if (!folded.has(document)) folded.set(document, foldText(document.title) + '\n' + foldText(document.body));
    return folded.get(document).includes(needle);
  }

  function renderList() {
    const { list } = elements;
    if (!list) return;
    const needle = foldText(query);
    const shown = documents.filter(document => (!bookFilter || document.bookIds.includes(bookFilter)) &&
      (!needle || matches(document, needle)))
      .sort((a, b) => titleOf(a).localeCompare(titleOf(b), lang()) || a.id.localeCompare(b.id));
    const focus = list.contains(document.activeElement) && document.activeElement.dataset.documentId;
    list.replaceChildren(...shown.map(document => {
      const item = button('', () => { void select(document.id); }, 'entity-list-item');
      item.dataset.documentId = document.id;
      if (document.id === draft?.id) item.setAttribute('aria-current', 'true');
      item.append(node('span', titleOf(document), 'entity-list-name'));
      return item;
    }));
    if (!shown.length) {
      list.append(node('p', t(!loaded ? 'loading' : documents.length ? 'noDocumentMatches' : 'emptyDocuments'),
        'entity-list-empty'));
    }
    if (focus) list.querySelector('[data-document-id="' + focus + '"]')?.focus({ preventScroll: true });
  }

  function updateFeedback() {
    const { feedback } = elements;
    if (!feedback) return;
    feedback.replaceChildren();
    const error = draft?.conflict ? (draft.missing ? 'recordUnavailableDraft' : 'conflict') : draft?.error;
    feedback.hidden = !error;
    if (!error) return;
    feedback.append(node('span', t(error)));
    if (draft.conflict) feedback.append(button(t('reviewConflict'), () => { void review(); }));
    else feedback.append(button(t('retry'), () => { void flush(); }));
  }

  function renderPreview() {
    clearTimeout(previewTimer);
    previewTimer = undefined;
    const { preview } = elements;
    if (!preview || !draft || mode === 'edit') return;
    let content;
    try {
      content = draft.body.trim() ? renderMarkdown(draft.body, { node, t }) : node('p', t('emptyPreview'), 'section-empty');
    } catch {
      content = node('p', t('previewFailed'), 'section-empty');
    }
    const top = preview.scrollTop;
    preview.replaceChildren(content);
    preview.scrollTop = top || scroll.preview;
  }

  // Live preview follows typing at a bounded rate. Long documents render less often.
  function schedulePreview() {
    if (mode === 'edit' || previewTimer) return;
    previewTimer = setTimeout(renderPreview, draft.body.length > 100_000 ? 1000 : 150);
  }

  function setMode(next) {
    mode = next;
    const { content, modeButtons } = elements;
    content.dataset.mode = mode;
    for (const [key, item] of Object.entries(modeButtons)) item.setAttribute('aria-pressed', String(key === mode));
    renderPreview();
    persist();
  }

  function sidebar() {
    const nav = node('nav', '', 'codex-sidebar');
    nav.setAttribute('aria-label', t('documentation'));
    const controls = node('div', '', 'sidebar-controls');
    const searchRow = node('div', '', 'sidebar-search-row');
    const search = node('input', '', 'sidebar-search');
    search.type = 'search';
    search.value = query;
    search.placeholder = t('searchEntitiesShort');
    search.setAttribute('aria-label', t('searchDocuments'));
    search.addEventListener('input', () => {
      query = search.value;
      persist();
      renderList();
    });
    const add = button('+', () => { void create(); }, 'sidebar-add-btn');
    add.setAttribute('aria-label', t('newDocument'));
    add.title = t('newDocument');
    searchRow.append(search, add);
    controls.append(searchRow);
    if (catalog().books.length) {
      const filter = selectBox([['', t('allCodexBooks')], ...catalog().books.map(binding => [binding.id, labelForBook(binding)])],
        t('filterByBook'));
      filter.value = bookFilter;
      filter.addEventListener('change', () => {
        bookFilter = filter.value;
        persist();
        renderList();
      });
      controls.append(filter);
    }
    elements.list = node('div', '', 'entity-list');
    elements.list.addEventListener('scroll', () => {
      if (!elements.list.isConnected) return;
      scroll.list = elements.list.scrollTop;
      persist();
    });
    nav.append(controls, elements.list);
    return nav;
  }

  function editor() {
    const pane = node('section', '', 'document-pane');
    if (!draft) {
      const empty = node('div', '', 'detail-empty document-empty');
      empty.append(node('p', t('selectDocument')), button('+ ' + t('newDocument'), () => { void create(); }, 'quiet-action'));
      pane.append(empty);
      return pane;
    }
    const target = draft;
    const head = node('div', '', 'entry-title-row');
    const title = node('input', '', 'entry-name-input');
    title.value = draft.title;
    title.maxLength = 512;
    title.placeholder = t('untitledDocument');
    title.setAttribute('aria-label', t('documentTitle'));
    title.addEventListener('input', () => {
      if (draft !== target) return;
      target.title = title.value;
      schedule();
    });
    title.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      if (mode === 'preview') setMode('edit');
      elements.editor.focus();
    });
    const more = button('⋯', async event => {
      const chosen = await openMenuAt(event, [{ label: t('deleteDocument'), value: 'delete', danger: true }], titleOf(target));
      if (chosen === 'delete') await remove();
    }, 'entry-menu-btn document-menu-btn');
    more.setAttribute('aria-label', t('moreActions'));
    more.setAttribute('aria-haspopup', 'menu');
    more.title = t('moreActions');
    head.append(title, more);

    elements.feedback = node('div', '', 'entry-feedback');
    elements.feedback.setAttribute('role', 'alert');
    elements.associations = node('div', '', 'document-association-list');

    const modeBar = node('div', '', 'document-modes');
    modeBar.setAttribute('role', 'group');
    modeBar.setAttribute('aria-label', t('documentView'));
    elements.modeButtons = {};
    for (const key of modes) {
      const item = button(t(modeLabels[key]), () => setMode(key), 'document-mode');
      item.dataset.mode = key;
      item.setAttribute('aria-pressed', String(key === mode));
      elements.modeButtons[key] = item;
      modeBar.append(item);
    }

    const content = node('div', '', 'document-content');
    content.dataset.mode = mode;
    const text = node('textarea', '', 'document-editor');
    text.value = draft.body;
    text.maxLength = 1_000_000;
    text.spellcheck = false;
    text.placeholder = t('documentPlaceholder');
    text.setAttribute('aria-label', t('documentText'));
    text.addEventListener('input', () => {
      if (draft !== target) return;
      target.body = text.value;
      schedule();
      schedulePreview();
    });
    text.addEventListener('scroll', () => {
      if (!text.isConnected) return;
      scroll.editor = text.scrollTop;
      persist();
    });
    const preview = node('div', '', 'document-preview');
    preview.tabIndex = 0;
    preview.setAttribute('role', 'region');
    preview.setAttribute('aria-label', t('documentPreview'));
    preview.addEventListener('scroll', () => {
      if (!preview.isConnected) return;
      scroll.preview = preview.scrollTop;
      persist();
    });
    content.append(text, preview);
    Object.assign(elements, { pane, title, editor: text, content, preview });

    pane.append(head, elements.feedback);
    if (conflictMarkers(draft.body)) pane.append(node('p', t('documentConflictMarkers'), 'story-status-tag is-warning'));
    pane.append(elements.associations, modeBar, content);
    renderAssociations();
    updateFeedback();
    return pane;
  }

  return {
    load,
    select,
    confirmLeave,
    hasUnsaved: unsaved,
    list: () => documents,
    forEvent: id => eventDocuments(documents).get(id) ?? [],
    incomplete: () => problems.length > 0 || Boolean(loadError),
    preferences: () => ({ selected, query, bookFilter, mode,
      listScroll: scroll.list, editorScroll: scroll.editor, previewScroll: scroll.preview }),
    // Keep caret, focus and scroll when the surrounding workspace redraws.
    capture() {
      const { editor: text, title, pane } = elements;
      if (!pane?.isConnected) return;
      const focused = document.activeElement === text ? 'editor' : document.activeElement === title ? 'title' : undefined;
      restore = { id: draft?.id, focused,
        start: (focused === 'title' ? title : text)?.selectionStart, end: (focused === 'title' ? title : text)?.selectionEnd };
      if (text) scroll.editor = text.scrollTop;
      scroll.list = elements.list.scrollTop;
    },
    draw(panel) {
      if (bookFilter && !catalog().books.some(book => book.id === bookFilter)) bookFilter = '';
      if (!draft && selected && loaded) reconcile();
      const layout = node('div', '', 'codex-layout document-layout');
      elements = {};
      if (loadError) {
        const warning = node('div', '', 'codex-notice');
        warning.setAttribute('role', 'status');
        warning.append(node('p', t(loadError)), button(t('retryRefresh'), () => { void load().then(redraw); }, 'btn-quiet'));
        panel.append(warning);
      }
      if (problems.length) {
        const warning = node('details', '', 'codex-notice');
        warning.append(node('summary', t('documentProblems')));
        const items = node('ul');
        for (const { file, kind } of problems) {
          items.append(node('li', file + ' · ' + t(kind.startsWith('record') ? kind : 'binding_' + kind)));
        }
        warning.append(items);
        panel.append(warning);
      }
      const side = sidebar();
      layout.append(side, editor());
      panel.append(layout);
      renderList();
      elements.list.scrollTop = scroll.list;
      renderPreview();
      if (elements.editor) {
        elements.editor.scrollTop = scroll.editor;
        if (restore && restore.id === draft.id && restore.focused) {
          const field = restore.focused === 'title' ? elements.title : elements.editor;
          field.focus({ preventScroll: true });
          field.setSelectionRange(restore.start, restore.end);
        }
      }
      restore = undefined;
    }
  };
}
