import { createRelationshipOverview } from './workspace-relationship-overview.js';
import { createRelationships } from './workspace-relationships.js';
import { openRelationshipMap } from './relationship-map.js';
import { mainTimeline, timelineFields } from './timeline-membership.js';
import { createDocumentation } from './workspace-documents.js';
import { createStoryWorkspace } from './workspace-story.js';
import { displayDate, displayMoment, isStoryDate, isStoryMoment } from './story-date.js';
import { storyDateFields } from './story-date-fields.js';
import { entityMentionMatcher, excerpt } from './occurrences.js';
import { parseProse } from './prose.js';
import { createWorkspaceMenu } from './workspace-menu.js';
import { categoryCombobox } from './workspace-combobox.js';
import { applyEntityEdits, createSaveQueue, entityFields, sameEntityFields, unreadableEntity } from './entity-draft.js';
import { openWorkspaceModal, confirmWorkspaceModal } from './workspace-modal.js';

const newRecordLabels = { character: 'newCharacter', location: 'newLocation', object: 'newObject', event: 'newEvent' };
const namePlaceholders = {
  character: 'characterNamePlaceholder',
  location: 'locationNamePlaceholder',
  object: 'objectNamePlaceholder',
  event: 'eventNamePlaceholder'
};
const emptyTypeLabels = {
  character: 'emptyCharacters',
  location: 'emptyLocations',
  object: 'emptyObjects',
  event: 'emptyEvents'
};

export function createWorkspace({ codex, libraryId, preferences, node, button, selectBox, t, invoke, chapterLabel, drawBooks,
  titleOf, isVisible, refresh, openReader, goHome, setStatus, openAppSettings, openCodexSettings, appSettingsIcon, codexSettingsIcon }) {
  let catalog;
  let loadError;
  let reloadAfterWrite = false;
  let reviewingConflict = false;
  let type = preferences.activeView;
  let selected;
  let bookFilter = '';
  let bookShelf;
  let bookError;
  let picker = false;
  let query = '';
  let categoryFilter = 'all';
  let draft;
  let saveTimer;
  let savedFadeTimer;
  let saveState = '';
  const saveQueue = createSaveQueue();
  let writing = false;
  let search;
  let mentionsExpanded = false;
  let expandedBooks = new Set();
  let expandedChapters = new Set();
  let expandedScenes = new Set();
  let listScroll = 0;
  let detailScroll = 0;
  let restoreDetailScroll;
  let captureScroll = [];
  let lastSaved;
  let preferenceWrite;
  let leaveCheck;
  let relationshipMap;
  const entityViews = preferences.entities;

  function rememberView() {
    if (!Object.hasOwn(newRecordLabels, type)) return;
    entityViews[type] = {
      selected, query, bookFilter, categoryFilter, listScroll, detailScroll,
      mentionsExpanded, expandedBooks: [...expandedBooks], expandedChapters: [...expandedChapters],
      expandedScenes: [...expandedScenes]
    };
  }

  function restoreView() {
    const view = Object.hasOwn(newRecordLabels, type) ? entityViews[type] : undefined;
    selected = view?.selected;
    query = view?.query ?? '';
    bookFilter = view?.bookFilter ?? '';
    categoryFilter = view?.categoryFilter ?? 'all';
    listScroll = view?.listScroll ?? 0;
    detailScroll = view?.detailScroll ?? 0;
    mentionsExpanded = view?.mentionsExpanded ?? false;
    expandedBooks = new Set(view?.expandedBooks);
    expandedChapters = new Set(view?.expandedChapters);
    expandedScenes = new Set(view?.expandedScenes);
  }
  restoreView();

  function persist() {
    rememberView();
    const next = { activeView: type, entities: entityViews, timeline: story.timelinePreferences(),
      relationships: overview.preferences(), documentation: documentation.preferences() };
    const serialized = JSON.stringify(next);
    if (serialized === lastSaved) return preferenceWrite;
    lastSaved = serialized;
    const write = invoke('saveWorkspace', libraryId, codex.id, next).catch(error => {
      if (preferenceWrite === write) lastSaved = undefined;
      if (isVisible()) setStatus(t(error.message));
    });
    preferenceWrite = write;
    return write;
  }

  function changeSelection(id) {
    selected = id;
    search = undefined;
    relationships.reset();
    detailScroll = 0;
    mentionsExpanded = false;
    expandedBooks.clear();
    expandedChapters.clear();
    expandedScenes.clear();
  }

  function validateView() {
    if (!catalog) return;
    if (!catalog.books.some(book => book.id === bookFilter)) bookFilter = '';
    if (categoryFilter !== 'all' && categoryFilter !== '' &&
      !catalog.categories.some(item => item.id === categoryFilter)) categoryFilter = 'all';
    if (selected && !draft && !catalog.entities.some(item => item.id === selected && item.type === type) &&
      !unreadableEntity(catalog, selected)) {
      changeSelection(undefined);
    }
  }

  function switchView(next) {
    if (next !== type) {
      overview.capture();
      captureScroll.forEach(capture => capture());
      rememberView();
      type = next;
      restoreView();
    }
    draft = search = undefined;
    relationships.reset();
    validateView();
    // Documents can change on disk, so reread them when a view that shows them opens.
    if (['documentation', 'timeline', 'event'].includes(type)) void documentation.load().then(changed => { if (changed) redraw(); });
    story.enterTimeline();
    if (type === 'books') void loadBooks();
  }

  function trackScroll(el, read, update) {
    let applied;
    const restore = () => {
      el.scrollTop = read();
      applied = el.scrollTop;
    };
    const capture = () => {
      if (!el.isConnected || el.scrollTop === applied) return false;
      applied = el.scrollTop;
      update(applied);
      return true;
    };
    captureScroll.push(capture);
    el.addEventListener('scroll', () => { if (capture()) persist(); });
    restore();
    return restore;
  }
  const { popMenu, openMenuAt } = createWorkspaceMenu(node);
  const confirmModal = options => confirmWorkspaceModal({ node, button, t, ...options });

  let sidebarListEl;
  let categoryRowEl;
  let saveStateEl;
  let feedbackEl;
  let occurrencesEl;

  const lang = () => document.documentElement.lang || 'en';
  const normalizeText = value => value.trim().normalize('NFC').replace(/\s+/gu, ' ');
  const foldText = value => normalizeText(value).toLocaleLowerCase(lang());
  const sortBy = (items, title) => [...items].sort((a, b) => title(a).localeCompare(title(b), lang()));
  const missing = id => t('unresolvedReference', { id });
  const findCategory = name => {
    const folded = foldText(name);
    return folded ? catalog?.categories.find(item => foldText(item.name) === folded) : undefined;
  };
  const labelForBook = binding => {
    const current = bookShelf?.books.find(item => item.bindingId === binding.id);
    const title = titleOf({ title: current?.title || binding.lastKnownTitle });
    return current?.online === false || !binding.mapped ? title + ' · ' + t('offline') : title;
  };
  const documentation = createDocumentation({
    node, button, selectBox, t, lang, foldText, invoke, codexId: codex.id, catalog: () => catalog, labelForBook,
    openMenuAt, confirmModal, redraw, persist, setSaveState, saveQueue, preferences: preferences.documentation,
    isActive: () => type === 'documentation' && isVisible(),
    openEvent(id) {
      const event = catalog.entities.find(item => item.id === id);
      if (event) return openFromDocument(() => pick(event));
    },
    showInTimeline(documentId, association) {
      return openFromDocument(async () => {
        await changeView('timeline');
        if (type === 'timeline') story.showDocument(documentId, association);
      });
    }
  });

  async function openFromDocument(open) {
    if (await documentation.confirmLeave()) await open();
  }

  async function openDocument(id) {
    await changeView('documentation');
    if (type !== 'documentation') return;
    await documentation.load();
    if (!await documentation.select(id)) setStatus(t('documentUnavailable'));
  }

  const story = createStoryWorkspace({
    documentation, openDocument,
    node, button, t, lang, invoke, chapterLabel, foldText, missing, libraryId, codexId: codex.id, catalog: () => catalog,
    inBooks: () => type === 'books', labelForBook: id => {
      const binding = catalog.books.find(item => item.id === id);
      return binding ? labelForBook(binding) : missing(id);
    },
    confirmModal, openMenuAt, redraw, writeReference, writeTimeline, saveTimelineEvent, reload: () => saveQueue.run(() => loadCatalog()),
    preferences: preferences.timeline, persist, openReader, pick, startEvent: (bookId, manuscriptId) => startNew({ bookId, manuscriptId }),
    startTimelineEvent: timelineId => startNew({ timelineId }), attachEvent,
    async showFromEntity(bookId, destination) {
      if (await ensureCanLeave()) {
        switchView('timeline');
        persist();
        story.showStructure(bookId, destination);
      }
    }
  });
  const relationships = createRelationships({
    node, button, t, foldText, missing, sortBy, catalog: () => catalog, isWriting: () => writing,
    redraw, confirmModal, openMenuAt, changeOther, pick, showMap
  });

  const overview = createRelationshipOverview({
    node, button, t, lang, foldText, preferences: preferences.relationships, persist, pick,
    savePositions: (revision, move) => invoke('changeRelationshipLayout', libraryId, codex.id, revision, move),
    readPositions: () => invoke('relationshipLayout', libraryId, codex.id)
  });

  function showMap(entity) {
    if (relationshipMap || writing) return;
    captureScroll.forEach(capture => capture());
    relationshipMap = openRelationshipMap({
      id: entity.id, node, button, t, catalog: () => catalog, language: lang,
      openDetails(id, close) {
        const target = catalog.entities.find(item => item.id === id);
        if (target) return pick(target, false, close);
      },
      fallbackFocus: () => document.querySelector('.relationship-map-open'),
      onClose() { relationshipMap = undefined; }
    });
  }
  const mentionKey = entity => [entity.id, entity.name, ...entity.aliases, '|', ...entity.bookIds].join('\u0000');

  function redraw() {
    if (isVisible()) refresh();
  }

  function setSaveState(next) {
    saveState = next;
    clearTimeout(savedFadeTimer);
    if (next === 'saved') {
      savedFadeTimer = setTimeout(() => {
        if (saveState === 'saved') {
          saveState = '';
          updateSaveIndicator();
        }
      }, 1800);
    }
    updateSaveIndicator();
  }

  function updateSaveIndicator() {
    if (!saveStateEl) return;
    if (draft?.error && draft.error !== 'nameRequired') {
      saveStateEl.textContent = t(draft.error);
      saveStateEl.className = 'codex-save-state is-error';
      return;
    }
    saveStateEl.className = 'codex-save-state';
    saveStateEl.textContent = saveState ? t(saveState) : '';
  }

  const refreshError = () => loadError && (reloadAfterWrite ? 'savedReloadFailed' : 'catalogReloadFailed');

  function updateFeedbackUI() {
    updateSaveIndicator();
    if (!feedbackEl) return;
    feedbackEl.replaceChildren();
    const error = refreshError() || draft?.error || (draft?.conflict ? 'conflict' : undefined) || draft?.timelineError;
    feedbackEl.hidden = !error;
    if (!error) return;
    feedbackEl.append(node('span', t(error)));
    if (loadError) {
      feedbackEl.append(button(t('retryRefresh'), () => { void refreshCatalog(); }));
    } else if (draft?.conflict) {
      const review = button(t('reviewConflict'), () => { void reviewConflict(); });
      review.disabled ||= reviewingConflict;
      feedbackEl.append(review);
    } else if (draft?.timelineError && error === draft.timelineError) {
      feedbackEl.append(button(t('timelineRetryAssociation'), () => { void retryTimelineLink(); }));
    } else if (error !== 'nameRequired' && draft?.id) {
      feedbackEl.append(button(t('retry'), () => { void flushEntitySave(); }));
    }
  }

  function flagConflict(target, error = 'conflict') {
    target.conflict = true;
    target.error = error;
    setSaveState('');
  }

  function latestEntity(target) {
    return catalog?.libraryId === target.libraryId
      ? catalog.entities.find(item => item.id === target.id && item.type === target.type) : undefined;
  }

  function originalIsMissing(target) {
    return catalog.libraryId === target.libraryId &&
      !catalog.entities.some(item => item.id === target.id) &&
      !unreadableEntity(catalog, target.id);
  }

  async function loadCatalog({ afterWrite = false } = {}) {
    try {
      catalog = await invoke('records');
      relationshipMap?.refresh();
      loadError = undefined;
      reloadAfterWrite = false;
      validateView();
      story.validateFilters(catalog);
      if (draft?.id) {
        const latest = latestEntity(draft);
        if (!latest) flagConflict(draft, 'recordUnavailableDraft');
        else if (latest.revision !== draft.base.revision) {
          if (draft.dirty || draft.conflict || afterWrite || draft.awaitingReload || draft.timelineId) flagConflict(draft);
          else initDraft(latest);
        }
        draft.awaitingReload = false;
      } else if (draft && draft.libraryId !== catalog.libraryId) {
        flagConflict(draft, 'recordUnavailableDraft');
      }
      return true;
    } catch (error) {
      loadError = error.message || 'unreadable';
      reloadAfterWrite ||= afterWrite;
      return false;
    }
  }

  async function refreshCatalog({ refreshSource = false } = {}) {
    if (refreshSource) {
      story.reset();
      search = bookShelf = undefined;
      if (type === 'books') void loadBooks();
    }
    const restoreEntryFocus = document.activeElement?.closest('.entry-feedback');
    const loaded = await saveQueue.run(() => loadCatalog());
    if (loaded) await documentation.load();
    if (loaded && type === 'books' && !bookLoading && !bookShelf && !bookError) void loadBooks();
    redraw();
    if (restoreEntryFocus) focusAfterFeedback();
    if (loaded && draft?.dirty && !draft.conflict) scheduleEntitySave();
  }

  function focusAfterFeedback() {
    const target = feedbackEl?.querySelector('button') ||
      (draft?.id === null || draft?.invalidName
        ? document.querySelector('.entry-name-input')
        : document.querySelector('.entry-menu-btn'));
    target?.focus();
  }

  function initDraft(entity) {
    clearTimeout(saveTimer);
    const fields = entity ? entityFields(entity) : {
      type, name: '', aliases: [], description: '',
      bookIds: type === 'event' ? [] : catalog.books.map(book => book.id)
    };
    draft = {
      ...fields, categoryId: fields.categoryId || '', birthDate: fields.birthDate || '',
      manuscriptIds: fields.manuscriptIds || [],
      id: entity?.id ?? null, base: entity, libraryId: catalog.libraryId,
      dirty: false, saving: false, error: null, conflict: false, invalidName: false
    };
  }

  function validateDraft(target) {
    target.invalidName = !target.name.trim();
    document.querySelector('.entry-name-input')?.classList.toggle('is-invalid', target.invalidName);
    if (!target.invalidName && (!target.birthDate || isStoryDate(target.birthDate)) &&
      (!target.moment || isStoryMoment(target.moment))) return true;
    target.error = target.invalidName ? 'nameRequired' : 'invalidStoryDate';
    updateFeedbackUI();
    return false;
  }

  function updateSavedViews() {
    const savedEntity = latestEntity(draft);
    if (savedEntity) {
      if (!matchesCategory(savedEntity)) categoryFilter = 'all';
      if (search && search.key !== mentionKey(savedEntity)) {
        search = { key: mentionKey(savedEntity), results: [], issues: [], running: true, limitByGroup: new Map() };
        void findOccurrences(savedEntity, search);
        drawOccurrences();
      }
    }
    renderSidebarList();
    renderCategoryControls();
    persist();
  }

  async function publishDraft(target, snapshot, fields, { id = target.id, revision = target.base?.revision,
    replacementFor = null } = {}) {
    target.saving = true;
    target.error = null;
    setSaveState('saving');
    updateFeedbackUI();
    let receipt;
    try {
      receipt = await invoke('saveEntity', target.libraryId, id, id === null ? null : revision, fields, replacementFor);
    } catch (error) {
      target.saving = false;
      if (error.message === 'conflict') flagConflict(target);
      else {
        target.error = error.message || 'unreadable';
        setSaveState('');
      }
      updateFeedbackUI();
      return false;
    }

    // Only edits made after dispatch remain pending. The receipt is the revision
    // actually written, even if a later read fails or sees a different revision.
    const committed = entityFields(receipt);
    const pending = applyEntityEdits(snapshot, entityFields(target), committed);
    const displayChanged = !sameEntityFields(pending, entityFields(target));
    Object.assign(target, pending, {
      categoryId: pending.categoryId || '', birthDate: pending.birthDate || '', moment: pending.moment,
      manuscriptIds: pending.manuscriptIds || [], id: receipt.id, base: receipt,
      dirty: !sameEntityFields(pending, committed), conflict: false, awaitingReload: true
    });
    if (selected !== receipt.id) changeSelection(receipt.id);
    persist();
    if (target.timelineId && id === null) await linkCreatedEvent(target);
    const loaded = await loadCatalog({ afterWrite: true });
    target.saving = false;
    setSaveState(target.dirty || target.conflict || target.timelineError ? '' : 'saved');
    updateFeedbackUI();
    if (loaded) updateSavedViews();
    if (loaded && target.dirty && !target.conflict) scheduleEntitySave();
    if (displayChanged || id === null) redraw();
    return loaded && !target.conflict;
  }

  function flushEntitySave() {
    clearTimeout(saveTimer);
    const target = draft;
    return saveQueue.run(async () => {
      if (!target || target !== draft) return true;
      if (loadError || target.conflict) return false;
      if (target.id && latestEntity(target)?.revision !== target.base.revision) {
        flagConflict(target, latestEntity(target) ? 'conflict' : 'recordUnavailableDraft');
        updateFeedbackUI();
        return false;
      }
      const fields = entityFields(target);
      if (target.id && sameEntityFields(fields, entityFields(target.base))) {
        target.dirty = false;
        target.error = null;
        updateFeedbackUI();
        return true;
      }
      if (!validateDraft(target)) return false;
      return publishDraft(target, fields, fields);
    });
  }

  function scheduleEntitySave() {
    clearTimeout(saveTimer);
    if (!draft?.id || loadError || draft.conflict) return;
    saveTimer = setTimeout(() => { void flushEntitySave(); }, 450);
  }

  async function reviewConflict() {
    const target = draft;
    if (reviewingConflict || !target?.conflict) return;
    reviewingConflict = true;
    try {
      const loaded = await saveQueue.run(() => loadCatalog());
      if (draft !== target || !loaded) return;
      const latest = latestEntity(target);
      const replace = !latest && target.id && originalIsMissing(target);
      const detail = latest && node('details', '', 'conflict-external');
      if (detail) {
        detail.append(node('summary', t('externalRecord')), node('p', latest.name));
        if (latest.description) detail.append(node('p', latest.description));
        if (latest.aliases.length) detail.append(node('p', latest.aliases.join(', ')));
        if (latest.categoryId) {
          detail.append(node('p', catalog.categories.find(category => category.id === latest.categoryId)?.name
            || missing(latest.categoryId)));
        }
        if (latest.birthDate || latest.moment) {
          detail.append(node('p', displayMoment(latest.moment || { date: latest.birthDate }, lang())));
        }
        if (latest.bookIds.length) {
          detail.append(node('p', latest.bookIds.map(id => {
            const binding = catalog.books.find(item => item.id === id);
            return binding ? labelForBook(binding) : missing(id);
          }).join(', ')));
        }
      }
      if (!latest && !replace) {
        await confirmModal({
          title: t('reviewConflict'), message: t('unavailableConflictDetail'),
          confirmLabel: t('retryRefresh'), cancelLabel: t('continueEditing'), danger: true
        }).then(retry => retry ? refreshCatalog() : undefined);
        return;
      }
      const choice = await confirmModal({
        title: t('reviewConflict'),
        message: t(latest ? 'editConflictDetail' : 'missingConflictDetail'),
        confirmLabel: t(latest ? 'keepLocalChanges' : 'createReplacement'),
        secondaryLabel: latest ? t('acceptExternalChanges') : undefined,
        cancelLabel: t('continueEditing'), danger: true, detail
      });
      if (!choice) return;
      const review = feedbackEl?.querySelector('button');
      if (review) review.disabled = true;

      await saveQueue.run(async () => {
        if (draft !== target || !await loadCatalog()) return;
        const current = latestEntity(target);
        if (latest ? current?.revision !== latest.revision : !originalIsMissing(target)) {
          flagConflict(target, 'conflictChangedAgain');
          return;
        }
        if (choice === 'secondary') {
          initDraft(current);
          redraw();
          return;
        }
        if (!validateDraft(target)) return;
        const snapshot = entityFields(target);
        if (current) {
          const merged = applyEntityEdits(entityFields(target.base), snapshot, entityFields(current));
          await publishDraft(target, snapshot, merged, { revision: current.revision });
        } else {
          await publishDraft(target, snapshot, snapshot, { id: null, replacementFor: target.id });
        }
      });
    } finally {
      reviewingConflict = false;
      const restoreFocus = document.activeElement === document.body ||
        document.activeElement?.closest('.entry-feedback');
      updateFeedbackUI();
      if (restoreFocus && isVisible()) focusAfterFeedback();
    }
  }

  function hasUnsavedEntityDraft() {
    if (!draft) return false;
    if (draft.saving) return true;
    if (draft.id) return draft.dirty || draft.conflict || Boolean(draft.error || draft.timelineError);
    return Boolean(draft.name.trim() || draft.aliases.length || draft.description.trim() || draft.categoryId ||
      draft.birthDate || draft.moment || draft.manuscriptIds.length);
  }

  function needsLeaveCheck() {
    return Boolean(story.hasUnsavedQuickEntry?.()) || hasUnsavedEntityDraft() || documentation.hasUnsaved();
  }

  function ensureCanLeave() {
    leaveCheck ??= checkDrafts().finally(() => { leaveCheck = undefined; });
    return leaveCheck;
  }

  async function checkDrafts() {
    captureScroll.forEach(capture => capture());
    persist();
    await saveQueue.idle();
    if (story.hasUnsavedQuickEntry?.() && !(await story.confirmLeaveQuickEntry())) return false;
    if (!(await documentation.confirmLeave())) return false;
    const target = draft;
    while (draft === target && target?.id && target.dirty && !target.conflict && !loadError) {
      if (!await flushEntitySave()) break;
    }
    if (hasUnsavedEntityDraft()) {
      const onlyTimelineLink = draft.timelineError && !draft.dirty && !draft.conflict && !draft.error;
      const answer = await confirmModal({
        title: t('confirmDiscard'), message: t(onlyTimelineLink ? 'timelineLeaveUnlinked' : 'confirmDiscardDetail'),
        confirmLabel: t(onlyTimelineLink ? 'timelineLeave' : 'discard'), danger: true
      });
      if (!answer) return false;
    }
    draft = undefined;
    clearTimeout(saveTimer);
    return true;
  }

  async function changeOther(collection, existing, fields, done = () => {}) {
    if (writing) return;
    writing = true;
    const libraryId = catalog.libraryId;
    const layout = document.querySelector('.codex-layout');
    if (layout) layout.inert = true;
    setStatus(t('loading'));
    try {
      const cleanup = await saveQueue.run(async () => {
        if (loadError) return;
        if (libraryId !== catalog.libraryId) throw new Error('conflict');
        const result = await invoke('changeRecord', libraryId, collection,
          existing?.id ?? null, existing?.revision ?? null, fields);
        done(result?.id ?? result);
        await loadCatalog({ afterWrite: true });
        return result?.cleanup;
      });
      setStatus(cleanup ? t('imageCleanup', { file: cleanup }) : '');
    } catch (error) {
      setStatus(t(error.message));
    } finally {
      writing = false;
      redraw();
    }
  }

  function writeReference(libraryId, existing, fields) {
    return saveQueue.run(async () => {
      if (loadError) throw new Error(refreshError());
      if (libraryId !== catalog.libraryId) throw new Error('conflict');
      const next = typeof fields === 'function' ? await fields() : fields;
      const id = await invoke('changeRecord', libraryId, 'manuscript', existing?.id ?? null,
        existing?.revision ?? null, next);
      await loadCatalog({ afterWrite: true });
      redraw();
      return id;
    });
  }

  function writeTimeline(libraryId, existing, fields) {
    return saveQueue.run(async () => {
      if (loadError) throw new Error(refreshError());
      if (libraryId !== catalog.libraryId) throw new Error('conflict');
      const id = await invoke('changeRecord', libraryId, 'timelines', existing?.id ?? null,
        existing?.revision ?? null, fields);
      await loadCatalog({ afterWrite: true });
      redraw();
      return id;
    });
  }

  async function linkTimelineEntry(libraryId, timelineId, entryId) {
    const current = await invoke('records');
    if (current.libraryId !== libraryId) throw new Error('conflict');
    const timeline = current.timelines.find(item => item.id === timelineId);
    if (!timeline) throw new Error('missing');
    if (!timeline.entryIds.includes(entryId)) {
      await invoke('changeRecord', libraryId, 'timelines', timeline.id, timeline.revision, {
        ...timelineFields(timeline), entryIds: [...timeline.entryIds, entryId]
      });
    }
  }

  async function linkCreatedEvent(target) {
    try {
      await linkTimelineEntry(target.libraryId, target.timelineId, target.id);
      delete target.timelineId;
      delete target.timelineError;
      return true;
    } catch {
      target.timelineError = 'timelineAssociationFailed';
      return false;
    }
  }

  function saveTimelineEvent({ name, moment, timelineId, eventId, stage }) {
    const libraryId = catalog.libraryId;
    return saveQueue.run(async () => {
      const failure = (error, stage, id = eventId) => Object.assign(error, { stage, eventId: id });
      if (libraryId !== catalog.libraryId) throw failure(new Error('conflict'), stage || 'event');
      let savedId = eventId;
      if (!savedId) {
        if (loadError) throw failure(new Error(refreshError()), 'event');
        const fields = {
          type: 'event',
          name,
          aliases: [],
          description: '',
          bookIds: [],
          manuscriptIds: [],
          ...(moment ? { moment } : {})
        };
        try {
          const receipt = await invoke('saveEntity', libraryId, null, null, fields, null);
          savedId = receipt.id;
        } catch (error) {
          throw failure(error, 'event');
        }
      }
      if (stage !== 'reload' && timelineId && timelineId !== mainTimeline) {
        try {
          await linkTimelineEntry(libraryId, timelineId, savedId);
        } catch (error) {
          await loadCatalog({ afterWrite: true });
          throw failure(error, 'membership', savedId);
        }
      }
      const loaded = await loadCatalog({ afterWrite: true });
      if (!loaded) throw failure(new Error(refreshError()), 'reload', savedId);
      setSaveState('saved');
      return { id: savedId };
    });
  }

  function retryTimelineLink() {
    const target = draft;
    return saveQueue.run(async () => {
      if (target !== draft || !target.id || !target.timelineId) return;
      const linked = await linkCreatedEvent(target);
      await loadCatalog({ afterWrite: linked });
      if (linked && !target.conflict && !target.dirty) setSaveState('saved');
      updateFeedbackUI();
    });
  }

  async function attachEvent(event, id, remove = false) {
    if (type !== 'event' || selected !== event.id) await pick(event);
    const target = draft;
    if (target?.id !== event.id) return;
    if (remove) target.manuscriptIds = target.manuscriptIds.filter(value => value !== id);
    else if (!target.manuscriptIds.includes(id)) target.manuscriptIds = [...target.manuscriptIds, id].sort();
    else return;
    target.dirty = true;
    await flushEntitySave();
    redraw();
  }

  function createCategoryRecord(rawName) {
    const libraryId = catalog.libraryId;
    return saveQueue.run(async () => {
      if (loadError) {
        updateFeedbackUI();
        return null;
      }
      if (libraryId !== catalog.libraryId) throw new Error('conflict');
      const cleaned = normalizeText(rawName);
      if (!cleaned) return null;
      const existing = findCategory(cleaned);
      if (existing) return existing.id;
      const createdId = await invoke('changeRecord', libraryId, 'categories', null, null, { name: cleaned });
      await loadCatalog({ afterWrite: true });
      updateFeedbackUI();
      return createdId;
    });
  }

  function changeView(nextType) {
    if (writing) return;
    if (nextType === type && type !== 'timeline' && type !== 'books') return;
    if (nextType === type && type === 'documentation') return;
    const proceed = () => {
      if (type === 'books' && nextType !== 'books' && picker) {
        ++bookRequest;
        bookLoading = false;
        void invoke('closeBookPicker');
      }
      switchView(nextType);
      persist();
      setSaveState('');
      redraw();
    };
    if (needsLeaveCheck()) return ensureCanLeave().then(ok => { if (ok) proceed(); });
    clearTimeout(saveTimer);
    proceed();
  }

  function pick(entity, keepFilter = false, beforePick) {
    if (writing) return;
    if (entity.id === selected && draft?.id !== null) return beforePick?.();
    const proceed = () => {
      entity = catalog.entities.find(item => item.id === entity.id);
      if (!entity) return redraw();
      beforePick?.();
      if (type !== entity.type) switchView(entity.type);
      else captureScroll.forEach(capture => capture());
      if (selected !== entity.id) changeSelection(entity.id);
      if (bookFilter && !entity.bookIds.includes(bookFilter)) bookFilter = '';
      if (!keepFilter) {
        const needle = foldText(query);
        if (needle && ![entity.name, ...entity.aliases].some(name => foldText(name).includes(needle))) query = '';
        if (!matchesCategory(entity)) categoryFilter = 'all';
      }
      persist();
      initDraft(entity);
      setSaveState('');
      redraw();
    };
    if (needsLeaveCheck()) return ensureCanLeave().then(ok => { if (ok) proceed(); });
    clearTimeout(saveTimer);
    proceed();
  }

  function startNew(newEvent) {
    if (writing) return;
    const proceed = () => {
      if (newEvent && type !== 'event') switchView('event');
      search = undefined;
      relationships.reset();
      initDraft(null);
      if (newEvent?.bookId) draft.bookIds = [newEvent.bookId];
      if (newEvent?.manuscriptId) draft.manuscriptIds = [newEvent.manuscriptId];
      if (newEvent?.timelineId) draft.timelineId = newEvent.timelineId;
      persist();
      setSaveState('');
      redraw();
      document.querySelector('.entry-name-input')?.focus({ preventScroll: true });
    };
    if (needsLeaveCheck()) return ensureCanLeave().then(ok => { if (ok) proceed(); });
    clearTimeout(saveTimer);
    proceed();
  }

  function matchesCategory(entity) {
    return entity.type !== 'object' || categoryFilter === 'all' ||
      (entity.categoryId || '') === categoryFilter;
  }

  function renderCategoryControls() {
    if (!categoryRowEl) return;
    categoryRowEl.replaceChildren();
    if (type !== 'object') {
      categoryRowEl.hidden = true;
      return;
    }
    categoryRowEl.hidden = false;
    const currentCat = catalog.categories.find(item => item.id === categoryFilter);
    const filterLabel = categoryFilter === 'all' ? t('allCategories')
      : categoryFilter === '' ? t('noCategory')
        : currentCat ? currentCat.name : t('allCategories');
    const filterBtn = button('', async event => {
      const choices = sortBy(catalog.categories, item => item.name).map(item => ({
        label: item.name, value: item.id, checked: categoryFilter === item.id
      }));
      const items = [
        { label: t('allCategories'), value: 'all', checked: categoryFilter === 'all' },
        { label: t('noCategory'), value: '', checked: categoryFilter === '' },
        ...(choices.length ? ['-', ...choices] : [])
      ];
      const chosen = await openMenuAt(event, items, t('filterCategory'));
      if (chosen !== null) {
        categoryFilter = chosen;
        persist();
        renderCategoryControls();
        renderSidebarList();
      }
    }, 'filter-trigger' + (categoryFilter !== 'all' ? ' is-filtered' : ''));
    filterBtn.setAttribute('aria-label', t('filterCategory'));
    filterBtn.append(node('span', filterLabel), node('span', '▾'));
    categoryRowEl.append(filterBtn);
    if (categoryFilter !== 'all') {
      const clearBtn = button('×', () => {
        categoryFilter = 'all';
        persist();
        renderCategoryControls();
        renderSidebarList();
      }, 'filter-clear');
      clearBtn.setAttribute('aria-label', t('allCategories'));
      clearBtn.title = t('allCategories');
      categoryRowEl.append(clearBtn);
    }
    const manageBtn = button('⋯', async event => {
      const chosen = await openMenuAt(event, [
        { label: t('manageCategories'), value: 'manage' }
      ]);
      if (chosen === 'manage') openCategoryManager();
    }, 'icon-btn');
    manageBtn.setAttribute('aria-label', t('manageCategories'));
    manageBtn.setAttribute('aria-haspopup', 'menu');
    manageBtn.title = t('manageCategories');
    categoryRowEl.append(manageBtn);
  }

  function renderSidebarList() {
    if (!sidebarListEl) return;
    sidebarListEl.replaceChildren();
    const needle = foldText(query);
    const matches = catalog.entities.filter(entity => entity.type === type &&
      (!bookFilter || entity.bookIds.includes(bookFilter)) &&
      matchesCategory(entity) &&
      (!needle || [entity.name, ...entity.aliases].some(name => foldText(name).includes(needle))));

    for (const entity of sortBy(matches, item => item.name)) {
      const item = button('', () => { void pick(entity, true); }, 'entity-list-item');
      if (entity.id === selected && draft?.id !== null) item.setAttribute('aria-current', 'true');
      const displayName = (draft && draft.id === entity.id && draft.name.trim()) ? draft.name.trim() : entity.name;
      item.append(node('span', displayName, 'entity-list-name'));
      let metaText = '';
      if (type === 'object') {
        const catId = (draft && draft.id === entity.id) ? draft.categoryId : entity.categoryId;
        if (catId) metaText = catalog.categories.find(cat => cat.id === catId)?.name || '';
      } else if (type === 'event') {
        const moment = (draft && draft.id === entity.id) ? draft.moment : entity.moment;
        if (moment?.date && isStoryDate(moment.date)) metaText = displayDate(moment.date, lang());
      }
      if (metaText) item.append(node('span', metaText, 'entity-list-meta'));
      sidebarListEl.append(item);
    }
    if (!matches.length) {
      const empty = node('div', '', 'entity-list-empty');
      const hasAnyOfType = catalog.entities.some(entity => entity.type === type &&
        (!bookFilter || entity.bookIds.includes(bookFilter)));
      empty.append(node('p', t(hasAnyOfType || query || categoryFilter !== 'all' ? 'noEntities' : emptyTypeLabels[type])));
      if (!query && categoryFilter === 'all') {
        empty.append(button('+ ' + t(newRecordLabels[type]), () => { void startNew(); }, 'quiet-action'));
      }
      sidebarListEl.append(empty);
    }
  }

  function sidebar() {
    const nav = node('nav', '', 'codex-sidebar');
    nav.setAttribute('aria-label', t(type + 's'));
    const controls = node('div', '', 'sidebar-controls');

    const searchRow = node('div', '', 'sidebar-search-row');
    const searchBox = node('input', '', 'sidebar-search');
    searchBox.type = 'search';
    searchBox.value = query;
    searchBox.placeholder = t('searchEntitiesShort');
    searchBox.setAttribute('aria-label', t('searchEntities'));
    searchBox.addEventListener('input', () => {
      query = searchBox.value;
      persist();
      renderSidebarList();
    });
    const addBtn = button('+', () => { void startNew(); }, 'sidebar-add-btn');
    addBtn.setAttribute('aria-label', t(newRecordLabels[type]));
    addBtn.title = t(newRecordLabels[type]);
    searchRow.append(searchBox, addBtn);
    controls.append(searchRow);

    if (catalog.books.length) {
      const filter = selectBox([['', t('allCodexBooks')], ...sortBy(catalog.books, labelForBook)
        .map(binding => [binding.id, labelForBook(binding)])], t('filterByBook'));
      filter.value = bookFilter;
      filter.addEventListener('change', () => {
        bookFilter = filter.value;
        persist();
        renderSidebarList();
      });
      controls.append(filter);
    }

    categoryRowEl = node('div', '', 'sidebar-category-row');
    controls.append(categoryRowEl);
    renderCategoryControls();

    sidebarListEl = node('div', '', 'entity-list');
    renderSidebarList();
    nav.append(controls, sidebarListEl);
    return nav;
  }

  function openCategoryManager() {
    const { modal, heading, close } = openWorkspaceModal(node, t('manageCategories'), {
      fallbackFocus: () => document.querySelector('.sidebar-category-row .icon-btn')
    });
    let renamingId = null;
    let renameValue = '';
    let newName = '';
    let errorMsg = '';

    function renderModal() {
      modal.replaceChildren(heading);
      if (errorMsg) modal.append(node('p', t(errorMsg), 'entry-feedback'));
      if (loadError) {
        const warning = node('div', '', 'entry-feedback');
        warning.setAttribute('role', 'status');
        warning.append(node('span', t(refreshError())), button(t('retryRefresh'), async () => {
          await refreshCatalog();
          if (modal.isConnected) renderModal();
        }));
        modal.append(warning);
      }
      const list = node('div', '', 'category-manager-list');
      const categories = sortBy(catalog.categories, item => item.name);
      if (!categories.length) {
        list.append(node('p', t('noCategoriesYet'), 'section-empty'));
      }
      for (const category of categories) {
        const row = node('div', '', 'category-manager-row');
        if (renamingId === category.id) {
          const input = node('input', '', 'inline-text-input');
          input.value = renameValue;
          input.maxLength = 512;
          input.setAttribute('aria-label', t('categoryName'));
          input.addEventListener('input', () => { renameValue = input.value; });
          const commitRename = async () => {
            const cleaned = normalizeText(renameValue);
            if (!cleaned) return;
            const duplicate = findCategory(cleaned);
            if (duplicate && duplicate.id !== category.id) {
              errorMsg = 'categoryDuplicate';
              renderModal();
              return;
            }
            errorMsg = '';
            await changeOther('categories', category, { name: cleaned }, () => { renamingId = null; });
            if (modal.isConnected) renderModal();
          };
          input.addEventListener('keydown', event => {
            if (event.key === 'Enter') { event.preventDefault(); void commitRename(); }
            if (event.key === 'Escape') { event.stopPropagation(); renamingId = null; errorMsg = ''; renderModal(); }
          });
          row.append(input, button(t('saveRecord'), () => { void commitRename(); }, 'row-action-btn'),
            button(t('cancel'), () => { renamingId = null; errorMsg = ''; renderModal(); }, 'row-action-btn'));
          setTimeout(() => { input.focus(); input.select(); }, 0);
        } else {
          row.append(node('span', category.name));
          const actions = node('div', '', 'workspace-actions');
          actions.append(
            button(t('rename'), () => { renamingId = category.id; renameValue = category.name; errorMsg = ''; renderModal(); }, 'row-action-btn'),
            button(t('delete'), async () => {
              const confirmed = await confirmModal({
                title: t('deleteCategory'),
                message: t('confirmCategoryDelete'),
                confirmLabel: t('delete'),
                danger: true
              });
              if (!confirmed) return;
              await changeOther('categories', category, null);
              if (modal.isConnected) renderModal();
            }, 'row-action-btn danger')
          );
          row.append(actions);
        }
        list.append(row);
      }
      modal.append(list);

      const createRow = node('div', '', 'category-manager-new');
      const addInput = node('input', '', 'inline-text-input');
      addInput.value = newName;
      addInput.maxLength = 512;
      addInput.placeholder = t('newCategory');
      addInput.setAttribute('aria-label', t('newCategory'));
      addInput.addEventListener('input', () => { newName = addInput.value; });
      const commitCreate = async () => {
        const cleaned = normalizeText(newName);
        if (!cleaned) return;
        if (findCategory(cleaned)) {
          errorMsg = 'categoryDuplicate';
          renderModal();
          return;
        }
        errorMsg = '';
        await changeOther('categories', null, { name: cleaned }, () => {
          if (normalizeText(newName) === cleaned) newName = '';
        });
        if (modal.isConnected) renderModal();
      };
      addInput.addEventListener('keydown', event => {
        if (event.key === 'Enter') { event.preventDefault(); void commitCreate(); }
      });
      createRow.append(addInput, button(t('add'), () => { void commitCreate(); }, 'btn-gold compact'));
      modal.append(createRow);

      const footer = node('div', '', 'codex-modal-actions');
      footer.append(button(t('close'), () => close(), 'btn-quiet'));
      modal.append(footer);
      if (!renamingId) footer.firstChild.focus();
    }

    renderModal();
  }

  function aliasesEditor() {
    const row = node('div', '', 'entry-aliases');
    const aliasInput = node('input', '', 'alias-input');
    aliasInput.type = 'text';
    aliasInput.placeholder = '+ ' + t('addAlias');
    aliasInput.maxLength = 512;
    aliasInput.setAttribute('aria-label', t('aliasesLabel'));

    function renderChips() {
      row.replaceChildren();
      for (const alias of draft.aliases) {
        const chip = node('span', '', 'alias-chip');
        chip.append(node('span', alias));
        const remove = button('×', () => { void removeAlias(alias); }, 'chip-remove');
        remove.setAttribute('aria-label', t('removeAlias', { name: alias }));
        remove.title = t('removeAlias', { name: alias });
        chip.append(remove);
        row.append(chip);
      }
      row.append(aliasInput);
    }

    async function addAliases(raw) {
      const entries = raw.split(/\r?\n/u).map(item => item.trim()).filter(Boolean);
      if (!entries.length) return;
      const next = [...draft.aliases];
      let added = false;
      for (const entry of entries) {
        if (!next.includes(entry)) {
          next.push(entry);
          added = true;
        }
      }
      aliasInput.value = '';
      if (!added) return;
      draft.aliases = next.sort();
      draft.dirty = true;
      renderChips();
      aliasInput.focus();
      if (draft.id) await flushEntitySave();
    }

    async function removeAlias(alias) {
      draft.aliases = draft.aliases.filter(item => item !== alias);
      draft.dirty = true;
      renderChips();
      aliasInput.focus();
      if (draft.id) await flushEntitySave();
    }

    aliasInput.addEventListener('keydown', async event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        if (aliasInput.value.trim()) await addAliases(aliasInput.value);
      } else if (event.key === 'Backspace' && !aliasInput.value && draft.aliases.length) {
        event.preventDefault();
        await removeAlias(draft.aliases.at(-1));
      }
    });
    aliasInput.addEventListener('paste', event => {
      const pasted = event.clipboardData?.getData('text/plain');
      if (pasted && /\r?\n/u.test(pasted)) {
        event.preventDefault();
        void addAliases(pasted);
      }
    });
    aliasInput.addEventListener('blur', () => {
      if (aliasInput.value.trim()) void addAliases(aliasInput.value);
    });

    renderChips();
    return row;
  }

  function autoResize(textarea) {
    textarea.style.height = 'auto';
    textarea.style.height = Math.max(textarea.scrollHeight, 52) + 'px';
  }

  function associatedBooksSection() {
    const group = node('section', '', 'entry-section');
    const head = node('div', '', 'section-head');
    head.append(node('h3', t('associatedBooks')));

    const known = new Map(catalog.books.map(binding => [binding.id, binding]));
    const otherBooks = sortBy(catalog.books.filter(binding => !draft.bookIds.includes(binding.id)), labelForBook);
    const saveBooks = async nextIds => {
      if (!draft) return;
      draft.bookIds = [...new Set(nextIds)].sort();
      draft.dirty = true;
      if (bookFilter && !draft.bookIds.includes(bookFilter)) {
        bookFilter = '';
        persist();
      }
      if (draft.id) await flushEntitySave();
      redraw();
    };
    if (otherBooks.length) {
      head.append(button('+ ' + t('linkBook'), async event => {
        const chosen = await openMenuAt(event, otherBooks.map(binding => ({
          label: labelForBook(binding), value: binding.id
        })), t('associatedBooks'));
        if (chosen) await saveBooks([...draft.bookIds, chosen]);
      }, 'section-action'));
    }
    group.append(head);

    if (!draft.bookIds.length) {
      group.append(node('p', t('noAssociations'), 'section-empty'));
      return group;
    }

    const chips = node('div', '', 'book-chips');
    for (const id of draft.bookIds) {
      const binding = known.get(id);
      const label = binding ? labelForBook(binding) : missing(id);
      const current = binding ? bookShelf?.books.find(item => item.bindingId === binding.id) : null;
      const unavailable = !binding || current?.online === false || !binding.mapped;
      const chip = node('span', '', 'book-chip' + (unavailable ? ' is-unavailable' : ''));
      chip.append(node('span', label));
      const remove = button('×', () => {
        void saveBooks(draft.bookIds.filter(bookId => bookId !== id));
      }, 'chip-remove');
      remove.setAttribute('aria-label', `${t('removeAssociation')}: ${label}`);
      remove.title = t('removeAssociation');
      chip.append(remove);
      chip.addEventListener('contextmenu', async event => {
        const chosen = await openMenuAt(event, [
          { label: t('removeAssociation'), value: 'remove', danger: true }
        ], label);
        if (chosen === 'remove') await saveBooks(draft.bookIds.filter(bookId => bookId !== id));
      });
      chips.append(chip);
    }
    group.append(chips);
    return group;
  }

  function groupMentions(results) {
    const books = new Map();
    for (const hit of results) {
      if (!books.has(hit.id)) books.set(hit.id, { id: hit.id, title: hit.title, chapters: new Map(), count: 0 });
      const bookEntry = books.get(hit.id);
      bookEntry.count += 1;
      const chId = hit.chapter.id;
      if (!bookEntry.chapters.has(chId)) {
        bookEntry.chapters.set(chId, {
          key: `${hit.id}:${chId}`,
          chapter: hit.chapter,
          story: Boolean(hit.story),
          scenes: new Map(),
          hits: [],
          count: 0
        });
      }
      const chEntry = bookEntry.chapters.get(chId);
      chEntry.count += 1;
      chEntry.hits.push(hit);
      if (hit.story) {
        if (!chEntry.scenes.has(hit.scene)) {
          chEntry.scenes.set(hit.scene, { key: `${hit.id}:${chId}:${hit.scene}`, scene: hit.scene, hits: [] });
        }
        chEntry.scenes.get(hit.scene).hits.push(hit);
      }
    }
    return [...books.values()].map(bookEntry => ({
      ...bookEntry,
      chapters: [...bookEntry.chapters.values()].map(chEntry => ({
        ...chEntry,
        scenes: [...chEntry.scenes.values()]
      }))
    }));
  }

  function renderOccurrenceList(container, groupKey, hits) {
    const limit = search.limitByGroup.get(groupKey) || 50;
    const list = node('ul', '', 'occurrence-list');
    for (const hit of hits.slice(0, limit)) {
      const li = node('li');
      const open = button('', () => openReader(hit), 'occurrence');
      const quote = node('span', hit.quote.before, 'occurrence-excerpt');
      quote.append(node('mark', hit.quote.match), document.createTextNode(hit.quote.after));
      open.append(quote);
      li.append(open);
      list.append(li);
    }
    container.append(list);
    if (hits.length > limit) {
      container.append(button(t('moreOccurrences'), () => {
        search.limitByGroup.set(groupKey, limit + 50);
        drawOccurrences();
      }, 'quiet-action'));
    }
  }

  function drawOccurrences() {
    if (!isVisible() || !occurrencesEl?.isConnected || !search) return;
    occurrencesEl.replaceChildren();
    const total = search.results.length;
    const fmt = new Intl.NumberFormat(lang());
    const countLabel = total === 1 ? t('mentionCount', { n: fmt.format(total) }) : t('mentionsCount', { n: fmt.format(total) });
    const summaryText = search.running
      ? (total ? `${countLabel} · ${t('findingOccurrences')}` : t('findingOccurrences'))
      : (total ? countLabel : t('noOccurrences'));
    const hasDetails = total > 0 || search.issues.length > 0;

    const toggle = button('', () => {
      if (!hasDetails) return;
      mentionsExpanded = !mentionsExpanded;
      if (mentionsExpanded && !expandedBooks.size) {
        const grouped = groupMentions(search.results);
        if (grouped.length === 1) expandedBooks.add(grouped[0].id);
      }
      persist();
      drawOccurrences();
    }, 'mentions-toggle');
    toggle.disabled = !hasDetails;
    toggle.setAttribute('aria-expanded', String(Boolean(hasDetails && mentionsExpanded)));
    const titleSpan = node('span', '', 'mentions-toggle-title');
    const arrow = node('span', '▸', 'disclosure-arrow' + (hasDetails && mentionsExpanded ? ' is-open' : ''));
    arrow.setAttribute('aria-hidden', 'true');
    titleSpan.append(arrow, document.createTextNode(t('occurrences')));
    toggle.append(titleSpan, node('span', summaryText, 'mentions-summary'));
    occurrencesEl.append(toggle);

    if (!mentionsExpanded || !hasDetails) return;

    const body = node('div', '', 'mentions-body');
    for (const { title, kind } of search.issues) {
      body.append(node('p', t('occurrenceIssue', { title, reason: t(kind) }), 'mention-issue'));
    }

    for (const bookGroup of groupMentions(search.results)) {
      const bookEl = node('div', '', 'mention-book');
      const bookOpen = expandedBooks.has(bookGroup.id);
      const bookBtn = button('', () => {
        if (expandedBooks.has(bookGroup.id)) expandedBooks.delete(bookGroup.id);
        else expandedBooks.add(bookGroup.id);
        persist();
        drawOccurrences();
      }, 'mention-book-toggle');
      bookBtn.setAttribute('aria-expanded', String(bookOpen));
      const bookLeft = node('span', '');
      const bookArrow = node('span', '▸', 'disclosure-arrow' + (bookOpen ? ' is-open' : ''));
      bookArrow.setAttribute('aria-hidden', 'true');
      bookLeft.append(bookArrow, document.createTextNode(bookGroup.title));
      bookBtn.append(bookLeft, node('span', fmt.format(bookGroup.count), 'mention-count'));
      bookEl.append(bookBtn);

      if (bookOpen) {
        const chaptersWrap = node('div', '', 'mention-book-chapters');
        for (const chGroup of bookGroup.chapters) {
          const chEl = node('div', '', 'mention-chapter');
          const chOpen = expandedChapters.has(chGroup.key);
          const chBtn = button('', () => {
            if (expandedChapters.has(chGroup.key)) expandedChapters.delete(chGroup.key);
            else expandedChapters.add(chGroup.key);
            persist();
            drawOccurrences();
          }, 'mention-chapter-toggle');
          chBtn.setAttribute('aria-expanded', String(chOpen));
          const chLeft = node('span', '');
          const chArrow = node('span', '▸', 'disclosure-arrow' + (chOpen ? ' is-open' : ''));
          chArrow.setAttribute('aria-hidden', 'true');
          chLeft.append(chArrow, document.createTextNode(chapterLabel(chGroup.chapter)));
          chBtn.append(chLeft, node('span', fmt.format(chGroup.count), 'mention-count'));
          chEl.append(chBtn);

          if (chOpen) {
            if (chGroup.story) {
              const scenesWrap = node('div', '', 'mention-chapter-scenes');
              for (const sceneGroup of chGroup.scenes) {
                const sceneEl = node('div', '', 'mention-scene');
                const sceneOpen = expandedScenes.has(sceneGroup.key);
                const sceneBtn = button('', () => {
                  if (expandedScenes.has(sceneGroup.key)) expandedScenes.delete(sceneGroup.key);
                  else expandedScenes.add(sceneGroup.key);
                  persist();
                  drawOccurrences();
                }, 'mention-scene-toggle');
                sceneBtn.setAttribute('aria-expanded', String(sceneOpen));
                const sceneLeft = node('span', '');
                const sceneArrow = node('span', '▸', 'disclosure-arrow' + (sceneOpen ? ' is-open' : ''));
                sceneArrow.setAttribute('aria-hidden', 'true');
                sceneLeft.append(sceneArrow, document.createTextNode(t('scene', { n: fmt.format(sceneGroup.scene + 1) })));
                sceneBtn.append(sceneLeft, node('span', fmt.format(sceneGroup.hits.length), 'mention-count'));
                sceneEl.append(sceneBtn);
                if (sceneOpen) renderOccurrenceList(sceneEl, sceneGroup.key, sceneGroup.hits);
                scenesWrap.append(sceneEl);
              }
              chEl.append(scenesWrap);
            } else {
              renderOccurrenceList(chEl, chGroup.key, chGroup.hits);
            }
          }
          chaptersWrap.append(chEl);
        }
        bookEl.append(chaptersWrap);
      }
      body.append(bookEl);
    }
    occurrencesEl.append(body);
    restoreDetailScroll?.();
  }

  async function findOccurrences(entity, job) {
    const matches = entityMentionMatcher(entity);
    const current = () => search === job && isVisible();
    for (const id of entity.bookIds.filter(id => catalog.books.some(book => book.id === id))) {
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

  async function changeReferenceImage(entity, action) {
    if (writing || loadError || draft?.id !== entity.id) return;
    const target = draft;
    const layout = document.querySelector('.codex-layout');
    writing = true;
    if (layout) layout.inert = true;
    try {
      if (!await flushEntitySave() || draft !== target) return;
      await saveQueue.run(async () => {
        const result = await invoke('changeImage', libraryId, codex.id, target.id, target.base.revision, action);
        if (!result) return;
        target.base = result.record;
        await loadCatalog({ afterWrite: true });
        setStatus(result.cleanup ? t('imageCleanup', { file: result.cleanup }) : '');
      });
    } catch (error) {
      if (error.message === 'conflict') await refreshCatalog();
      setStatus(t(error.message) + (error.details?.cleanup
        ? ' ' + t('imageCleanup', { file: error.details.cleanup }) : ''));
    } finally {
      writing = false;
      if (layout) layout.inert = false;
      redraw();
      if (isVisible() && !document.getElementById('bookshelf-view').inert) {
        document.querySelector('.entry-menu-btn')?.focus({ preventScroll: true });
      }
    }
  }

  function referenceImage(entity) {
    const section = node('div', '', 'entry-reference-image');
    section.hidden = true;
    const label = t('imagePreview');
    const image = node('img');
    image.alt = '';
    const preview = button('', () => {
      const { modal, close } = openWorkspaceModal(node, label, {
        fallbackFocus: () => document.querySelector('.entry-reference-image button')
      });
      modal.classList.add('image-preview');
      const enlarged = node('img');
      enlarged.alt = t('imagePreviewAlt', { name: entity.name });
      enlarged.src = image.src;
      const longest = Math.max(image.naturalWidth, image.naturalHeight);
      if (longest < 320) enlarged.width = Math.round(image.naturalWidth * 320 / longest);
      const done = button(t('close'), () => close(), 'btn-quiet');
      modal.append(enlarged, done);
      done.focus();
    }, 'reference-image-trigger');
    preview.setAttribute('aria-label', label);
    preview.append(image);
    section.append(preview);

    let retrying = false;
    const unavailable = () => {
      if (!section.isConnected) return;
      const retry = button(t('retry'), () => {
        retrying = true;
        section.hidden = true;
        section.replaceChildren(preview);
        void load();
      }, 'quiet-action');
      section.replaceChildren(node('span', t('imageUnavailable')), retry);
      section.hidden = false;
      if (retrying && document.activeElement === document.body) retry.focus({ preventScroll: true });
      retrying = false;
    };
    image.addEventListener('load', () => {
      section.hidden = false;
      if (retrying && document.activeElement === document.body) preview.focus({ preventScroll: true });
      retrying = false;
    });
    image.addEventListener('error', unavailable);
    const load = async () => {
      try {
        const src = await invoke('managedImage', libraryId, codex.id, entity.id, entity.imageId);
        if (section.isConnected) {
          image.removeAttribute('src');
          image.src = src;
        }
      } catch {
        unavailable();
      }
    };
    void load();
    return section;
  }

  function detail(entity) {
    const scroller = node('div', '', 'codex-detail-scroll');
    const panel = node('article', '', 'codex-detail');
    scroller.append(panel);

    if (!draft && !entity) {
      const empty = node('div', '', 'detail-empty');
      empty.append(node('p', t('chooseRecord')), button('+ ' + t(newRecordLabels[type]), () => { void startNew(); }, 'quiet-action'));
      panel.append(empty);
      return scroller;
    }

    if (!draft && entity) initDraft(entity);

    const header = node('header', '', 'entry-header');
    const titleRow = node('div', '', 'entry-title-row');

    const nameInput = node('textarea', '', 'entry-name-input' + (draft.invalidName ? ' is-invalid' : ''));
    nameInput.rows = 1;
    nameInput.value = draft.name;
    nameInput.maxLength = 512;
    nameInput.placeholder = t(namePlaceholders[type]);
    nameInput.setAttribute('aria-label', t('recordName'));
    nameInput.addEventListener('input', () => {
      if (/[\r\n]/.test(nameInput.value)) {
        const pos = nameInput.selectionStart;
        nameInput.value = nameInput.value.replace(/[\r\n]+/g, ' ');
        if (pos !== null) nameInput.setSelectionRange(pos, pos);
      }
      draft.name = nameInput.value;
      draft.dirty = true;
      if (draft.id) {
        if (draft.name.trim()) {
          draft.invalidName = false;
          if (draft.error === 'nameRequired') draft.error = null;
          nameInput.classList.remove('is-invalid');
          updateFeedbackUI();
        }
        renderSidebarList();
        scheduleEntitySave();
      } else {
        createBtn.disabled = !draft.name.trim() || writing || Boolean(loadError);
      }
    });
    nameInput.addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        if (draft.id) {
          void flushEntitySave();
          nameInput.blur();
        } else if (draft.name.trim()) {
          void flushEntitySave();
        }
      }
    });
    nameInput.addEventListener('blur', () => {
      if (draft?.id && draft.dirty) void flushEntitySave();
    });

    const headerActions = node('div', '', 'entry-header-actions');
    let createBtn;
    if (!draft.id) {
      createBtn = button(t('saveRecord'), () => { void flushEntitySave(); }, 'btn-gold compact');
      createBtn.disabled = !draft.name.trim() || writing || Boolean(loadError);
      const cancelBtn = button(t('cancel'), async () => {
        if (await ensureCanLeave()) redraw();
      }, 'btn-quiet');
      headerActions.append(cancelBtn, createBtn);
    } else if (entity) {
      const moreBtn = button('⋯', async event => {
        const chosen = await openMenuAt(event, [
          ...(entity.type === 'event'
            ? (story.canAddEvent(entity) ? [{ label: t('timelineAddTo'), value: 'timeline' }] : [])
            : [{ label: t(entity.imageId ? 'replaceImage' : 'addImage'), value: 'import' },
                ...(entity.imageId ? [{ label: t('removeImage'), value: 'remove' }] : []), '-']),
          { label: t('deleteEntity'), value: 'delete', danger: true }
        ], entity.name);
        if (chosen === 'timeline') story.addEvent(entity);
        if (['import', 'remove'].includes(chosen)) await changeReferenceImage(entity, chosen);
        if (chosen === 'delete') {
          await saveQueue.idle();
          if (draft?.id !== entity.id || loadError) return;
          const original = draft.base;
          const confirmed = await confirmModal({
            title: t('deleteEntity'),
            message: t('confirmEntityDelete'),
            confirmLabel: t('delete'),
            danger: true
          });
          if (!confirmed) return;
          await changeOther('entities', original, null, () => {
            draft = undefined;
            changeSelection(undefined);
            persist();
            setSaveState('');
          });
        }
      }, 'entry-menu-btn');
      moreBtn.setAttribute('aria-label', t('moreActions'));
      moreBtn.setAttribute('aria-haspopup', 'menu');
      moreBtn.title = t('moreActions');
      headerActions.append(moreBtn);
    }

    titleRow.append(nameInput, headerActions);
    header.append(titleRow);

    feedbackEl = node('div', '', 'entry-feedback');
    feedbackEl.setAttribute('role', 'alert');
    updateFeedbackUI();
    header.append(feedbackEl);

    const meta = node('div', '', 'entry-meta');
    if (type === 'object') {
      const catRow = node('div', '', 'category-row');
      const target = draft;
      catRow.append(node('span', t('category'), 'meta-label'), categoryCombobox({
        node, button, t, lang, normalizeText, foldText, sortBy, missing, findCategory,
        categories: () => catalog.categories,
        categoryId: () => target.categoryId,
        isCurrent: () => draft === target,
        selectCategory(id) {
          if (target.categoryId === id) return;
          target.categoryId = id;
          target.dirty = true;
          renderCategoryControls();
          renderSidebarList();
          if (target.id) return flushEntitySave();
        },
        createCategory: createCategoryRecord,
        onError(error) {
          target.error = error.message || 'unreadable';
          updateFeedbackUI();
        }
      }));
      meta.append(catRow);
    }
    if (type === 'character' || type === 'event') {
      const target = draft;
      const birth = type === 'character';
      meta.append(storyDateFields({
        node, button, t, dateOnly: birth, showClear: true, moment: birth ? { date: target.birthDate } : target.moment,
        onChange(value) {
          if (draft !== target) return;
          if (birth) target.birthDate = value?.date || '';
          else target.moment = value;
          target.dirty = true;
          if (target.id) scheduleEntitySave();
          if (type === 'event' && target.id) renderSidebarList();
        }
      }).element);
    }
    meta.append(aliasesEditor());
    header.append(meta);
    if (entity && draft.id && entity.imageId) header.append(referenceImage(entity));
    panel.append(header);

    const descWrap = node('div', '', 'entry-description-wrap');
    const descInput = node('textarea', '', 'entry-description');
    descInput.value = draft.description;
    descInput.maxLength = 250_000;
    descInput.placeholder = t('descriptionPlaceholder');
    descInput.setAttribute('aria-label', t('description'));
    descInput.addEventListener('input', () => {
      draft.description = descInput.value;
      draft.dirty = true;
      autoResize(descInput);
      if (draft.id) scheduleEntitySave();
    });
    descInput.addEventListener('blur', () => {
      if (draft?.id && draft.dirty) void flushEntitySave();
    });
    descWrap.append(descInput);
    panel.append(descWrap);

    if (entity && draft.id) {
      panel.append(relationships.render(entity), associatedBooksSection());
      if (type === 'event') panel.append(story.eventSection(draft));
      if (type === 'event' && draft.id) {
        const linked = documentation.forEvent(draft.id);
        if (linked.length) {
          const section = node('section', '', 'entry-section event-documents');
          section.append(node('h3', t('documentation')), ...linked.map(item => button(
            item.title || t('untitledDocument'), () => { void openDocument(item.id); }, 'relation-target')));
          panel.append(section);
        }
      }
      if (entity.type !== 'event') {
        occurrencesEl = node('section', '', 'entry-section mentions-section');
        panel.append(occurrencesEl);
      }
    } else {
      if (!draft.id && type !== 'event') panel.append(associatedBooksSection());
      occurrencesEl = undefined;
    }

    return scroller;
  }

  function draw(container) {
    relationshipMap?.refresh();
    overview.capture();
    documentation.capture();
    captureScroll.forEach(capture => capture());
    captureScroll = [];
    const previousStory = story.remember(container);
    const activeElement = document.activeElement;
    const focusedSettings = container.contains(activeElement) &&
      activeElement.matches('#codex-settings-btn, #app-settings-btn') ? activeElement.id : null;
    const focusedTab = container.contains(activeElement) &&
      activeElement?.getAttribute('role') === 'tab' ? activeElement.id : null;
    const restoreSidebarFocus = Boolean(container.contains(activeElement) &&
      activeElement?.closest('.entity-list-item') && activeElement.matches(':focus-visible'));
    feedbackEl = sidebarListEl = categoryRowEl = occurrencesEl = undefined;
    const bar = node('header', '', 'codex-topbar');
    bar.setAttribute('aria-label', t('codexWorkspace'));

    const left = node('div', '', 'codex-topbar-left');
    const codexBtn = button('', () => openCodexSettings(), 'topbar-icon-btn');
    codexBtn.id = 'codex-settings-btn';
    codexBtn.setAttribute('aria-label', t('codexSettings'));
    codexBtn.title = t('codexSettings');
    codexBtn.append(codexSettingsIcon());
    left.append(
      button('⇤ ' + t('shelf'), () => { void goHome(); }, 'codex-shelf-back'),
      node('span', '·', 'codex-topbar-sep'),
      node('span', titleOf(codex), 'codex-book-title'),
      codexBtn
    );

    const tabs = node('div', '', 'codex-tabs');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', t('codexWorkspace'));
    const kinds = [...Object.keys(newRecordLabels), 'relationships', 'timeline', 'documentation', 'books'];
    for (const kind of kinds) {
      const tab = button(t(['relationships', 'timeline', 'documentation', 'books'].includes(kind) ? kind : kind + 's'), async () => {
        await changeView(kind);
        if (type === kind) document.getElementById(tab.id)?.focus();
      }, 'codex-tab');
      tab.id = 'codex-tab-' + kind;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(kind === type));
      tab.tabIndex = kind === type ? 0 : -1;
      tab.setAttribute('aria-controls', 'codex-panel-' + kind);
      tab.disabled ||= writing;
      tabs.append(tab);
    }
    tabs.addEventListener('keydown', event => {
      const index = [...tabs.children].indexOf(event.target);
      let next;
      if (event.key === 'ArrowRight') next = (index + 1) % kinds.length;
      else if (event.key === 'ArrowLeft') next = (index + kinds.length - 1) % kinds.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = kinds.length - 1;
      else return;
      event.preventDefault();
      event.target.tabIndex = -1;
      tabs.children[next].tabIndex = 0;
      tabs.children[next].focus();
    });
    tabs.addEventListener('focusout', event => {
      if (tabs.contains(event.relatedTarget)) return;
      for (const tab of tabs.children) tab.tabIndex = tab.getAttribute('aria-selected') === 'true' ? 0 : -1;
    });

    const right = node('div', '', 'codex-topbar-right');
    saveStateEl = node('span', '', 'codex-save-state');
    saveStateEl.setAttribute('aria-live', 'polite');
    const appBtn = button('', () => openAppSettings(), 'topbar-icon-btn');
    appBtn.id = 'app-settings-btn';
    appBtn.setAttribute('aria-label', t('settings'));
    appBtn.title = t('settings');
    appBtn.append(appSettingsIcon());
    right.append(saveStateEl, appBtn);
    updateSaveIndicator();

    bar.append(left, tabs, right);
    container.replaceChildren(bar);

    for (const kind of kinds) {
      const tabPanel = node('div', '', 'codex-panel');
      tabPanel.id = 'codex-panel-' + kind;
      tabPanel.setAttribute('role', 'tabpanel');
      tabPanel.setAttribute('aria-labelledby', 'codex-tab-' + kind);
      tabPanel.hidden = kind !== type;
      container.append(tabPanel);
    }
    const tabPanel = document.getElementById('codex-panel-' + type);
    if (focusedSettings) document.getElementById(focusedSettings)?.focus({ preventScroll: true });
    if (focusedTab) {
      const tab = document.getElementById(focusedTab);
      tabs.querySelector('[tabindex="0"]').tabIndex = -1;
      tab.tabIndex = 0;
      tab.focus({ preventScroll: true });
    }
    if (loadError && !draft && !story.quickEntryAwaitingReload()) {
      const warning = node('div', '', 'codex-notice');
      warning.setAttribute('role', 'status');
      warning.append(node('p', t(refreshError())),
        button(t('retryRefresh'), () => { void refreshCatalog(); }, 'btn-quiet'));
      tabPanel.append(warning);
    }
    if (!catalog) {
      if (!loadError) tabPanel.append(node('p', t('loading'), 'codex-empty-page'));
      return;
    }
    if (catalog.problems.length) {
      const warning = node('details', '', 'codex-notice');
      warning.append(node('summary', t('recordProblems')));
      const list = node('ul');
      for (const { file, kind } of catalog.problems) {
        const message = kind.startsWith('record') ? kind : 'binding_' + kind;
        list.append(node('li', file + ' · ' + t(message)));
      }
      warning.append(list);
      tabPanel.append(warning);
    }
    if (type === 'relationships') {
      overview.draw(tabPanel, catalog, writing);
      return;
    }
    if (type === 'timeline') {
      const panel = story.draw();
      tabPanel.append(panel);
      story.restore(panel, previousStory);
      return;
    }
    if (type === 'documentation') {
      documentation.draw(tabPanel);
      return;
    }
    if (type === 'books') {
      if (story.structureOpen()) {
        const panel = story.draw();
        tabPanel.append(panel);
        story.restore(panel, previousStory);
      } else {
        const panel = node('div', '', 'codex-books');
        if (bookError) panel.append(node('p', t(bookError)), button(t('retry'), () => loadBooks()));
        else if (!bookShelf) panel.append(node('p', t('loading')));
        else drawBooks(panel, bookShelf, {
          picker, select: id => story.showStructure(id), loadBooks, changeBook
        });
        tabPanel.append(panel);
      }
      return;
    }

    const layout = node('div', '', 'codex-layout');
    layout.inert = writing;
    const entity = selected && draft?.id !== null
      ? catalog.entities.find(item => item.id === selected && item.type === type) : undefined;
    const scroller = detail(entity);
    layout.append(sidebar(), scroller);
    tabPanel.append(layout);
    // Give the attached detail its full scroll range before restoring its offset.
    const description = scroller.querySelector('.entry-description');
    if (description) autoResize(description);
    trackScroll(sidebarListEl, () => listScroll, value => { listScroll = value; });
    restoreDetailScroll = entity && draft?.id !== null
      ? trackScroll(scroller, () => detailScroll, value => { detailScroll = value; })
      : undefined;
    if (restoreSidebarFocus) {
      sidebarListEl.querySelector('.entity-list-item[aria-current="true"]')?.focus({ preventScroll: true });
    }

    if (entity && entity.type !== 'event' && draft?.id === entity.id) {
      const key = mentionKey(entity);
      if (!search || search.key !== key) {
        search = { key, results: [], issues: [], running: true, limitByGroup: new Map() };
        void findOccurrences(entity, search);
      }
      drawOccurrences();
    }
  }

  let bookRequest = 0;
  let bookLoading = false;
  async function loadBooks(selecting = false) {
    bookLoading = true;
    const token = ++bookRequest;
    picker = selecting;
    bookError = undefined;
    bookShelf = undefined;
    redraw();
    try {
      const result = await invoke(selecting ? 'availableBooks' : 'storyBooks');
      if (token === bookRequest) bookShelf = result;
    } catch (error) {
      if (token === bookRequest) bookError = error.message;
    }
    if (token === bookRequest) bookLoading = false;
    redraw();
  }

  async function changeBook(action, ...args) {
    await invoke(action, ...args);
    story.reset();
    search = undefined;
    await loadCatalog();
    await loadBooks(picker && ['addBook', 'relink'].includes(action));
  }

  return {
    draw,
    load: refreshCatalog,
    canLeave() {
      relationshipMap?.close();
      return relationshipMap ? false : ensureCanLeave();
    },
    async prepareClose() {
      if (!(await story.finishWrites()) || !(await ensureCanLeave())) return false;
      story.capturePreferences();
      // Capture changes whose scroll event or animation frame has not run yet.
      await persist();
      return true;
    },
    closeMap() {
      relationshipMap?.close();
    },
    updateTitle() {
      const el = document.querySelector('.codex-book-title');
      if (el) el.textContent = titleOf(codex);
    },
    pause() {
      overview.capture();
      if (search?.running) search = undefined;
    }
  };
}
