import { indexReferences, persistentSceneTarget, readStructure, resolveReference } from './manuscript-references.js';
import { displayMoment, sceneMoment } from './story-date.js';
import { storyDateFields } from './story-date-fields.js';
import { entityCombobox } from './workspace-combobox.js';
import { openWorkspaceModal } from './workspace-modal.js';
import { documentEntries, eventDocuments } from './document-chronology.js';
import { filterTimeline, timelineEntries } from './timeline.js';
import { chronologyKey, mainTimeline, projectTimeline } from './timeline-membership.js';
import { createCustomTimelines } from './workspace-custom-timelines.js';
import { renderParallelTimeline } from './workspace-parallel-timeline.js';
import { openCharacterAge } from './workspace-character-age.js';
import { createTimelineQuickEntry } from './workspace-quick-entry.js';
import { renderTimeline, storySelect, timelineFilterControls } from './workspace-timeline.js';

export function createStoryWorkspace({
  node, button, t, lang, invoke, chapterLabel, foldText, missing, libraryId, codexId, catalog: getCatalog, inBooks,
  labelForBook, confirmModal, openMenuAt, redraw, documentation, openDocument, writeReference, writeTimeline, saveTimelineEvent, reload, preferences, persist, openReader, pick, startEvent, startTimelineEvent, attachEvent, showFromEntity
}) {
  let cache = new Map();
  let requests = new Map();
  let view;
  let destination;
  let documentFocus;
  const filters = {
    bookIds: new Set(preferences.bookIds),
    kinds: new Set(preferences.kinds),
    entities: Object.fromEntries(['character', 'location', 'object'].map(type => [
      type, new Set(preferences.entities[type])
    ])),
    undated: preferences.undated
  };
  const ageCharacterIds = new Set(preferences.ageCharacterIds);
  const expanded = new Set();
  const scroll = new Map(Object.entries(preferences.scroll || {}));
  let parallelObserver;
  const modalWrites = new Set();
  const timelineState = {
    selected: preferences.selected || mainTimeline,
    parallel: preferences.parallel === true,
    tracks: preferences.tracks || [],
    undatedTracks: preferences.undatedTracks || [],
    start: preferences.start, span: preferences.span, anchor: preferences.anchor, trackScroll: preferences.trackScroll || 0
  };
  const storyView = () => view || (timelineState.parallel ? 'parallel' : timelineState.selected);
  const custom = createCustomTimelines({ node, button, t, lang, getCatalog, actionModal, writeTimeline, reload,
    confirmModal, openMenuAt, anchorEntry, missing, entryTitle, labelForBook, redraw, persist, state: timelineState });

  const quickEntry = createTimelineQuickEntry({
    node, button, t, confirmModal, redraw, saveTimelineEvent, selected: () => timelineState.selected,
    undatedOpen: () => filters.undated,
    showUndated() {
      filters.undated = true;
      persist();
      redraw();
    }
  });

  function entryTitle(entry) {
    if (entry.document) return entry.document.title || t('untitledDocument');
    if (entry.missingId) return missing(entry.missingId);
    return entry.entity?.name || labelForEntry(entry.chapter, entry.scene, entry.record);
  }

  function showAge(date, focusKey) {
    openCharacterAge({ node, button, t, lang, foldText, date, selected: ageCharacterIds, persist,
      fallbackFocus: () => restoreControl(focusKey) || restoreControl('character-age') || restoreControl('timeline-select'),
      async readCharacters() {
        const catalog = await invoke('records');
        // Scoped record operations use the Codex ID in the legacy libraryId field.
        if (catalog.libraryId !== codexId || catalog.codexLibraryId !== libraryId) throw new Error('conflict');
        const entitiesPath = 'codices/' + codexId + '/entities';
        const incomplete = catalog.problems.some(({ file }) =>
          file === entitiesPath || file.startsWith(entitiesPath + '/'));
        const present = new Set(catalog.entities.map(entity => entity.id));
        return {
          characters: catalog.entities.filter(entity => entity.type === 'character'),
          deletedIds: incomplete ? [] : [...ageCharacterIds].filter(id => !present.has(id))
        };
      }
    });
  }

  async function openEntry(entry) {
    if (!(await quickEntry.confirmLeave())) return;
    if (entry.document) return openDocument(entry.document.id);
    if (entry.entity) return pick(entry.entity);
    if (entry.bookIds.length) return showStructure(entry.bookIds[0], entry);
  }

  function anchorEntry(libraryId, entry) {
    if (entry.entity) return entry.entity.id;
    return anchor(libraryId, entry.scene?.target || entry.chapter?.target, entry.record);
  }

  function addAction(entry) {
    if (!custom.canAdd(entry)) return;
    const action = button(t('timelineAddTo'), () => custom.contextual(entry), 'section-action');
    action.dataset.storyFocus = 'add-to:' + chronologyKey(entry);
    return action;
  }

  function rowKey(bookId, chapterId, position) {
    return JSON.stringify([bookId, chapterId, position]);
  }

  function restoreControl(key) {
    if (!key) return undefined;
    return document.querySelector('.story-panel [data-story-focus="' + CSS.escape(key) + '"]');
  }

  function reset() {
    cache = new Map();
    requests = new Map();
  }

  function index(bookId) {
    const libraryId = getCatalog().libraryId;
    if (cache.has(bookId)) return Promise.resolve(cache.get(bookId));
    if (!requests.has(bookId)) {
      const destinationCache = cache;
      const destinationRequests = requests;
      const job = readStructure(invoke, libraryId, bookId).then(result => {
        destinationRequests.delete(bookId);
        if (getCatalog().libraryId === libraryId) destinationCache.set(bookId, result);
        return result;
      });
      requests.set(bookId, job);
    }
    return requests.get(bookId);
  }

  function requestIndexes(bookIds) {
    const pending = [...new Set(bookIds)].filter(id => !cache.has(id) && !requests.has(id));
    if (!pending.length) return;
    const generation = cache;
    void Promise.all(pending.map(index)).then(() => { if (cache === generation) redraw(); });
  }

  const references = (indexes = cache) => indexReferences(getCatalog().manuscript, indexes);
  const sceneLabel = scene => t('scene', { n: new Intl.NumberFormat(lang()).format(scene.position + 1) });

  function labelForEntry(chapter, scene, record) {
    const label = chapter ? chapterLabel(chapter.chapter)
      : t(record.target.scene ? 'timeline_scene' : 'timeline_chapter') + ' · ' + record.target.chapterId;
    return scene ? label + ' · ' + sceneLabel(scene) : label;
  }

  function showStructure(bookId, target) {
    view = bookId;
    destination = target;
    if (target?.chapter) expanded.add(rowKey(bookId, target.chapter.chapter.id));
    if (target?.record) {
      const resolved = references().byId.get(target.record.id);
      if (resolved?.chapter) expanded.add(rowKey(bookId, resolved.chapter.chapter.id));
    }
    redraw();
  }

  function focusDestination(container, predicate) {
    if (!destination || !predicate(destination)) return;
    destination = undefined;
    requestAnimationFrame(() => {
      if (!container.isConnected) return;
      container.focus({ preventScroll: true });
      container.scrollIntoView({ block: 'center' });
    });
  }

  function actionModal(title, build, save, { label = t('saveRecord'), error: onError } = {}) {
    let busy = false;
    const focus = document.activeElement?.dataset.storyFocus;
    const dialog = openWorkspaceModal(node, title, {
      canClose: () => !busy, fallbackFocus: () => restoreControl(focus)
    });
    const form = node('form', '', 'story-form');
    const error = node('p', '', 'story-form-error');
    error.setAttribute('role', 'alert');
    error.hidden = true;
    const actions = node('div', '', 'codex-modal-actions');
    const cancel = button(t('cancel'), () => dialog.close(), 'btn-quiet');
    const submit = button(label, () => {}, 'btn-gold compact');
    submit.type = 'submit';
    const input = build({ form, submit, close: dialog.close });
    actions.append(cancel, submit);
    form.append(error, actions);
    dialog.modal.append(form);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (busy || submit.disabled) return;
      const controls = [...form.elements].filter(control => !control.disabled);
      const value = input();
      busy = true;
      for (const control of controls) control.disabled = true;
      error.hidden = true;
      try {
        // A single action can queue several record writes in sequence.
        const write = Promise.resolve().then(() => save(value));
        modalWrites.add(write);
        const done = await write.finally(() => modalWrites.delete(write));
        busy = false;
        dialog.close(true);
        if (typeof done === 'function') await done();
      } catch (problem) {
        const message = onError ? await onError(problem) : problem.message;
        error.textContent = t(message);
        error.hidden = false;
      } finally {
        busy = false;
        for (const control of controls) control.disabled = false;
      }
    });
    (form.querySelector('input, select') || cancel).focus();
  }

  async function reviewReferenceConflict(original) {
    if (!original) return undefined;
    const loaded = await reload();
    const latest = loaded && getCatalog().manuscript.find(record => record.id === original.id);
    if (!latest) return undefined;
    const detail = node('p', [labelForBook(latest.target.bookId), latest.target.chapterId,
      latest.moment ? displayMoment(latest.moment, lang()) : t('noStoryDate'), latest.sceneTime].filter(Boolean).join(' · '));
    const retry = await confirmModal({ title: t('reviewConflict'), message: t('referenceConflictDetail'),
      confirmLabel: t('keepLocalChanges'), cancelLabel: t('continueEditing'), detail });
    return retry ? latest : undefined;
  }

  function editDate(target, title, existing) {
    const libraryId = getCatalog().libraryId;
    let original = existing;
    actionModal(t('storyDate'), ({ form }) => {
      form.append(node('p', title));
      const scene = !!target.scene;
      const fields = storyDateFields({ node, t, allowInheritedTime: scene,
        moment: original?.moment || { time: original?.sceneTime } });
      if (scene) form.append(node('p', t('inheritStoryDateDetail'), 'story-secondary'));
      form.append(fields.element);
      if (original?.moment || original?.sceneTime) {
        form.append(button(t('clearStoryDate'), () => {
          fields.date.value = fields.time.value = '';
          fields.time.disabled = !scene;
        }, 'section-action'));
      }
      return () => {
        const moment = fields.value();
        return moment ? { moment } : scene && fields.time.value ? { sceneTime: fields.time.value } : {};
      };
    }, fields => {
      if (!original && !Object.keys(fields).length) return;
      return writeReference(libraryId, original, { target: original?.target || target, ...fields });
    }, { async error(error) {
      if (error.message !== 'conflict') return error.message;
      const latest = await reviewReferenceConflict(original);
      if (latest) original = latest;
      return latest ? 'retryStorySave' : 'conflict';
    } });
  }

  function available(chapter, scene, source) {
    const target = scene ? scene.target : chapter.target;
    if (!target) return false;
    const match = resolveReference(target, source);
    return match.status === 'resolved' && (!scene || match.scene === scene);
  }

  function targetPicker({ form, submit }, { bookId, kind, relinking }) {
    const catalog = getCatalog();
    const books = catalog.books.map(item => [item.id, labelForBook(item.id)]);
    let chosen;
    const book = storySelect(node, t('manuscriptBook'), books, bookId, () => { void populate(); });
    const targets = storySelect(node, t('manuscriptTarget'), [], '', id => {
      chosen = choices.get(id);
      preview.textContent = chosen?.label || '';
      preview.hidden = !chosen;
      submit.disabled = !chosen;
    });
    const status = node('p', '', 'story-secondary');
    status.setAttribute('role', 'status');
    let choices;
    let loading;
    if (!book.select.value && books.length) book.select.selectedIndex = 0;
    const preview = node('p', '', 'story-target-preview');
    preview.setAttribute('aria-live', 'polite');
    preview.hidden = true;
    form.append(book.field, targets.field, preview, status);
    async function populate() {
      const request = loading = {};
      chosen = undefined;
      preview.textContent = '';
      preview.hidden = true;
      submit.disabled = targets.select.disabled = true;
      targets.select.replaceChildren();
      status.textContent = t('loading');
      const source = await index(book.select.value);
      if (loading !== request) return;
      const { byTarget } = references();
      choices = new Map();
      const prompt = node('option', t('chooseManuscriptTarget'));
      prompt.value = '';
      targets.select.append(prompt);
      function add(item, chapter, scene) {
        const matching = byTarget.get(item) || [];
        if (matching.length > 1 || (relinking && matching.some(record => record.id !== relinking.id)) ||
          (!matching.length && !available(chapter, scene, source))) return;
        const id = String(choices.size + 1);
        const excerpt = scene?.blocks[0]?.slice(0, 160);
        const title = labelForEntry(chapter, scene);
        const label = title + (excerpt ? ' — ' + excerpt : '');
        choices.set(id, { target: item.target || matching[0].target, existing: matching[0], label });
        const option = node('option', label.length > 100 ? label.slice(0, 99) + '…' : label);
        option.value = id;
        targets.select.append(option);
      }
      for (const chapter of source.chapters) {
        if (kind !== 'scene') add(chapter, chapter);
        if (kind !== 'chapter') for (const scene of chapter.scenes) add(scene, chapter, scene);
      }
      targets.select.disabled = !choices.size;
      status.textContent = source.incomplete ? t('incompleteManuscript') : choices.size ? '' : t('noManuscriptTargets');
    }
    void populate();
    return () => chosen;
  }

  async function anchor(libraryId, target, existing) {
    if (getCatalog().libraryId !== libraryId) throw new Error('conflict');
    if (existing) {
      const current = getCatalog().manuscript.find(item => item.id === existing.id);
      if (current?.revision !== existing.revision) throw new Error('conflict');
      return existing.id;
    }
    return writeReference(libraryId, undefined, { target });
  }

  function relink(record) {
    const libraryId = getCatalog().libraryId;
    let original = record;
    actionModal(t('relinkManuscript'), controls => targetPicker(controls, {
      bookId: record.target.bookId, kind: record.target.scene ? 'scene' : 'chapter', relinking: record
    }), async ({ target }) => {
      await writeReference(libraryId, original, {
        target, ...(original.moment ? { moment: original.moment } : {}),
        ...(original.sceneTime ? { sceneTime: original.sceneTime } : {})
      });
      return () => {
        const updated = getCatalog().manuscript.find(item => item.id === record.id);
        showStructure(target.bookId, updated ? { record: updated } : undefined);
      };
    }, { label: t('relinkManuscript'), async error(error) {
      if (error.message !== 'conflict') return error.message;
      const latest = await reviewReferenceConflict(original);
      if (latest) original = latest;
      return latest ? 'retryStorySave' : 'conflict';
    } });
  }

  function promoteReference(record, offered, title, scene) {
    const { libraryId } = getCatalog();
    const { bookId } = record.target;
    actionModal(t('usePersistentSceneId'), ({ form }) => {
      form.append(node('p', title), node('p', scene.blocks[0]?.slice(0, 160), 'story-secondary'),
        node('p', t('usePersistentSceneIdDetail')));
      return () => undefined;
    }, () => writeReference(libraryId, record, async () => {
      const source = await readStructure(invoke, libraryId, bookId);
      const current = await invoke('records');
      const latest = current.manuscript.find(item => item.id === record.id);
      if (current.libraryId !== libraryId || latest?.revision !== record.revision) throw new Error('conflict');
      const state = indexReferences(current.manuscript, new Map([[bookId, source]]));
      const target = persistentSceneTarget(latest, state.byId.get(record.id), source);
      if (target?.scene.sectionId !== offered.scene.sectionId) throw new Error('scenePromotionChanged');
      const { moment, sceneTime } = latest;
      return { target, ...(moment ? { moment } : {}), ...(sceneTime ? { sceneTime } : {}) };
    }));
  }

  function addToEvent(event, fromBook) {
    const libraryId = getCatalog().libraryId;
    actionModal(t('linkManuscript'), controls => targetPicker(controls, { bookId: fromBook }), async selection => {
      const id = await anchor(libraryId, selection.target, selection.existing);
      return () => attachEvent(event, id);
    }, { label: t('add') });
  }

  function chooseEvent(target, existing) {
    const catalog = getCatalog();
    const libraryId = catalog.libraryId;
    const events = catalog.entities.filter(entity => entity.type === 'event' &&
      (!existing || !entity.manuscriptIds.includes(existing.id))).sort((a, b) => a.name.localeCompare(b.name, lang()));
    if (!events.length) return;
    actionModal(t('linkEvent'), ({ form, submit }) => {
      let selected = '';
      submit.disabled = true;
      form.append(entityCombobox({
        node, button, t, foldText, choices: events, selected: () => selected,
        onSelect(id) { selected = id; submit.disabled = !id; }
      }));
      return () => events.find(entity => entity.id === selected);
    }, async event => {
      const id = await anchor(libraryId, target, existing);
      return () => attachEvent(event, id);
    }, { label: t('add') });
  }

  function entryEventControls(row, target, record, chapter, scene) {
    const catalog = getCatalog();
    const events = catalog.entities.filter(entity => entity.type === 'event');
    const associated = record ? events.filter(entity => entity.manuscriptIds.includes(record.id)) : [];
    const links = node('div', '', 'story-row-actions');
    for (const event of associated) links.append(button(event.name, () => { void pick(event); }, 'relation-target'));
    if (target) {
      const create = button('+ ' + t('newEvent'), async () => {
        const libraryId = catalog.libraryId;
        create.disabled = true;
        try {
          const id = await anchor(libraryId, target, record);
          await startEvent(target.bookId, id);
        } catch (error) {
          row.append(node('p', t(error.message), 'story-form-error'));
          create.disabled = false;
        }
      }, 'section-action');
      links.append(create);
      if (associated.length < events.length) {
        links.append(button(t('linkEvent'), () => chooseEvent(target, record), 'section-action'));
      }
    }
    const timeline = addAction({ kind: (record?.target || target)?.scene ? 'scene' : 'chapter',
      record, bookIds: [(record?.target || target)?.bookId].filter(Boolean),
      chapter, scene, canAnchor: Boolean(target) });
    if (timeline) links.append(timeline);
    row.append(links);
  }

  function formatSceneCount(count) {
    const formatted = new Intl.NumberFormat(lang()).format(count);
    const key = new Intl.PluralRules(lang()).select(count) === 'one' ? 'sceneCountOne' : 'sceneCountMany';
    return t(key, { n: formatted });
  }

  function structureRow(source, chapter, scene, state) {
    const item = scene || chapter;
    const matches = state.byTarget.get(item) || [];
    const record = matches.length === 1 ? matches[0] : undefined;
    const chapterMatches = state.byTarget.get(chapter) || [];
    const chapterDate = chapterMatches.length === 1 ? chapterMatches[0].moment : undefined;
    const { moment, inherited } = scene ? sceneMoment(record?.moment, chapterDate, record?.sceneTime) : { moment: record?.moment };
    const title = labelForEntry(chapter, scene);
    const target = record?.target || (matches.length < 2 && available(chapter, scene, source) ? item.target : undefined);
    const row = node('div', '', 'story-structure-row ' + (scene ? 'is-scene' : 'is-chapter'));
    const key = rowKey(source.bookId, chapter.chapter.id, scene?.position);
    row.tabIndex = -1;
    const header = node('div', '', 'section-head');
    header.append(node('h4', scene ? sceneLabel(scene) : t('timeline_chapter')));
    row.append(header);
    if (scene?.blocks[0]) row.append(node('p', scene.blocks[0].slice(0, 160), 'story-secondary story-scene-excerpt'));
    if (target) {
      const label = moment ? displayMoment(moment, lang()) + (inherited ? ' · ' + t('inheritedDate') : '')
        : record?.sceneTime ? t('sceneTimeWithoutDate', { time: record.sceneTime }) : t('setStoryDate');
      const stateClass = moment ? (inherited ? 'is-inherited' : 'is-explicit')
        : record?.sceneTime ? 'is-inherited' : 'is-unset';
      const date = button(label, () => editDate(target, title, record), 'section-action story-date-action ' + stateClass);
      date.dataset.storyFocus = 'date:' + key;
      date.setAttribute('aria-label', t('editDateFor', { title }));
      header.append(date);
    } else {
      if (moment) header.append(node('span', displayMoment(moment, lang()) + ' · ' + t('inheritedDate'), 'story-status-tag is-inherited'));
      row.append(node('p', t(matches.length > 1 ? 'reference_ambiguous' : 'cannotLinkScene'), 'story-status-tag is-warning'));
    }
    entryEventControls(row, target, record, chapter, scene);
    const persistent = persistentSceneTarget(record, state.byId.get(record?.id), source);
    if (persistent) {
      const promote = button(t('usePersistentSceneId'), () => promoteReference(record, persistent, title, scene), 'section-action');
      promote.dataset.storyFocus = 'persistent:' + key;
      row.querySelector('.story-row-actions').append(promote);
    }
    focusDestination(row, item => item.record ? item.record.id === record?.id :
      item.chapter?.chapter.id === chapter.chapter.id && item.scene?.position === scene?.position);
    return row;
  }

  function drawStructure() {
    const catalog = getCatalog();
    const panel = node('section', '', 'story-panel');
    const head = node('header', '', 'section-head story-panel-head');
    head.append(node('h2', t('manuscriptStructure')),
      button(t(inBooks() ? 'backToBooks' : 'backToTimeline'), () => { view = destination = undefined; redraw(); }, 'section-action'));
    panel.append(head);
    const books = catalog.books.map(book => [book.id, labelForBook(book.id)]);
    const book = storySelect(node, t('manuscriptBook'), books, view, id => showStructure(id));
    book.select.dataset.storyFocus = 'manuscript-book';
    panel.append(book.field);
    const source = cache.get(view);
    if (!source) {
      requestIndexes([view]);
      panel.append(node('p', t('loading'), 'story-secondary'));
      return panel;
    }
    if (source.incomplete) panel.append(node('p', t(source.error || 'incompleteManuscript'), 'story-secondary'));
    if (!source.chapters.length && !source.error) panel.append(node('p', t('emptyBook'), 'story-secondary'));
    const state = references();
    for (const chapter of source.chapters) {
      const group = node('details', '', 'story-chapter');
      const key = rowKey(view, chapter.chapter.id);
      group.open = expanded.has(key);
      group.addEventListener('toggle', () => {
        if (!group.isConnected) return;
        if (group.open) expanded.add(key);
        else expanded.delete(key);
      });
      const chapterMatches = state.byTarget.get(chapter) || [];
      const chapterRecord = chapterMatches.length === 1 ? chapterMatches[0] : undefined;
      const summary = node('summary');
      const summaryLeft = node('span', '', 'story-chapter-title');
      const arrow = node('span', '▸', 'disclosure-arrow');
      arrow.setAttribute('aria-hidden', 'true');
      summaryLeft.append(arrow, node('span', chapterLabel(chapter.chapter)));
      const summaryMeta = node('span', '', 'story-chapter-meta');
      if (chapterRecord?.moment) summaryMeta.append(node('span', displayMoment(chapterRecord.moment, lang()), 'story-chapter-date'));
      if (chapter.scenes.length) summaryMeta.append(node('span', formatSceneCount(chapter.scenes.length), 'story-chapter-scenes'));
      summary.append(summaryLeft, summaryMeta);
      const chapterRow = structureRow(source, chapter, undefined, state);
      if (!chapter.error) {
        chapterRow.querySelector('.story-row-actions')?.prepend(button(t('readChapter'), () => openReader({
          sourceBook: source.sourceBook, chapter: chapter.chapter, id: view, libraryId: catalog.libraryId
        }), 'section-action'));
      }
      group.append(summary, chapterRow);
      if (chapter.error) group.append(node('p', t(chapter.error), 'story-status-tag is-warning'));
      for (const scene of chapter.scenes) group.append(structureRow(source, chapter, scene, state));
      panel.append(group);
    }

    const unresolved = catalog.manuscript.filter(record => record.target.bookId === view &&
      state.byId.get(record.id).status !== 'resolved');
    if (unresolved.length) {
      const unresolvedHead = node('h3', t('unresolvedManuscript'), 'story-unresolved-heading');
      panel.append(unresolvedHead);
    }
    for (const record of unresolved) {
      const row = node('div', '', 'story-structure-row is-unresolved');
      row.tabIndex = -1;
      const status = state.byId.get(record.id).status;
      const selector = record.target.scene?.sectionId || record.target.scene?.fingerprint?.slice(0, 12);
      const title = labelForEntry(undefined, undefined, record);
      const rowHead = node('div', '', 'section-head');
      rowHead.append(node('h4', title + (selector ? ' · ' + selector : '')));
      const dateLabel = record.moment ? displayMoment(record.moment, lang())
        : record.sceneTime ? t('sceneTimeWithoutDate', { time: record.sceneTime }) : t('setStoryDate');
      const stateClass = record.moment || record.sceneTime ? 'is-explicit' : 'is-unset';
      rowHead.append(button(dateLabel, () => editDate(record.target, title, record), 'section-action story-date-action ' + stateClass));
      const actions = node('div', '', 'story-row-actions');
      actions.append(node('span', t('reference_' + status), 'story-status-tag is-warning'),
        button(t('relinkManuscript'), () => relink(record), 'section-action'));
      row.append(rowHead, actions);
      entryEventControls(row, undefined, record);
      focusDestination(row, item => item.record?.id === record.id);
      panel.append(row);
    }
    return panel;
  }

  function eventSection(event) {
    const catalog = getCatalog();
    const section = node('section', '', 'entry-section');
    const head = node('div', '', 'section-head');
    head.append(node('h3', t('manuscriptReferences')));
    if (catalog.books.length) {
      head.append(button('+ ' + t('linkManuscript'), () => addToEvent(event), 'section-action'));
    }
    section.append(head);
    const ids = event.manuscriptIds;
    const records = ids.map(id => catalog.manuscript.find(record => record.id === id));
    requestIndexes(records.filter(Boolean).filter(record => catalog.books.some(book => book.id === record.target.bookId))
      .map(record => record.target.bookId));
    const { byId } = references();
    if (!ids.length) {
      section.append(node('p', t('noManuscriptReferences'), 'section-empty'));
      return section;
    }
    const list = node('div', '', 'relation-list');
    for (const [position, id] of ids.entries()) {
      const record = records[position];
      const row = node('div', '', 'relation-row manuscript-ref-row');
      const main = node('div', '', 'relation-main manuscript-ref-main');
      let label = record ? t('inactiveManuscript', { id }) : missing(id);
      if (record && catalog.books.some(book => book.id === record.target.bookId)) {
        const { chapter, scene, status } = byId.get(id);
        label = labelForBook(record.target.bookId) + ' · ' + labelForEntry(chapter, scene, record);
        main.append(button(label, () => { void showFromEntity(record.target.bookId, { record, chapter, scene }); }, 'relation-target manuscript-ref-link'));
        if (status !== 'resolved' && !requests.has(record.target.bookId)) {
          main.append(node('span', t('reference_' + status), 'story-status-tag is-warning'));
        } else if (scene?.blocks[0]) {
          main.append(node('span', scene.blocks[0].slice(0, 160), 'manuscript-ref-excerpt'));
        }
      } else {
        main.append(node('span', label, 'relation-missing'));
      }
      const removeRef = async () => {
        if (await confirmModal({ title: t('unlinkManuscript'), message: t('confirmUnlinkManuscript'),
          confirmLabel: t('unlinkManuscript'), danger: true })) await attachEvent(event, id, true);
      };
      const actions = node('div', '', 'row-actions');
      actions.append(button(t('unlinkManuscript'), () => { void removeRef(); }, 'row-action-btn danger'));
      if (openMenuAt) {
        row.addEventListener('contextmenu', async event => {
          const chosen = await openMenuAt(event, [
            { label: t('unlinkManuscript'), value: 'unlink', danger: true }
          ], label);
          if (chosen === 'unlink') await removeRef();
        });
      }
      row.append(main, actions);
      list.append(row);
    }
    section.append(list);
    return section;
  }

  const catalogHasTimeline = id => getCatalog()?.timelines.some(item => item.id === id);
  return {
    reset,
    remember(container) {
      parallelObserver?.disconnect();
      const current = container.querySelector('.story-panel');
      if (!current) return;
      scroll.set(current.dataset.storyView, current.scrollTop);
      const focus = container.contains(document.activeElement) && document.activeElement?.dataset.storyFocus;
      const openFilter = current.querySelector('.story-filter[open]');
      return { view: current.dataset.storyView, focus, filter: openFilter?.dataset.storyFilter,
        filterScroll: openFilter?.querySelector('.story-filter-choices').scrollTop };
    },
    restore(panel, previous) {
      const next = storyView();
      panel.dataset.storyView = next;
      panel.scrollTop = scroll.get(next) || 0;
      if (documentFocus) {
        const target = restoreControl(documentFocus);
        documentFocus = undefined;
        if (target) {
          target.scrollIntoView({ block: 'center' });
          target.focus({ preventScroll: true });
        } else {
          const note = node('p', t('documentHiddenByFilters'), 'story-status-tag is-warning');
          note.setAttribute('role', 'status');
          panel.querySelector('.story-panel-head')?.after(note);
          panel.scrollTop = 0;
        }
        return;
      }
      const nextFocus = quickEntry.takeFocus();
      if (nextFocus) {
        restoreControl(nextFocus)?.focus({ preventScroll: true });
        return;
      }
      if (previous?.view !== next) {
        if (previous?.focus && !view) {
          restoreControl(timelineState.parallel ? 'timelineBackToList' : 'timeline-select')?.focus({ preventScroll: true });
        }
        return;
      }
      if (previous.filter) {
        const menu = panel.querySelector('[data-story-filter="' + CSS.escape(previous.filter) + '"]');
        if (menu) {
          menu.open = true;
          menu.querySelector('.story-filter-choices').scrollTop = previous.filterScroll;
        }
      }
      const focus = restoreControl(previous.focus);
      if (focus?.disabled && previous.focus === 'filter-reset') panel.querySelector('.story-filter summary')?.focus();
      else focus?.focus({ preventScroll: true });
    },
    async finishWrites() {
      const completed = await Promise.allSettled(modalWrites);
      return completed.every(result => result.status === 'fulfilled');
    },
    hasUnsavedQuickEntry: quickEntry.hasUnsaved,
    confirmLeaveQuickEntry: quickEntry.confirmLeave,
    quickEntryAwaitingReload: quickEntry.awaitingReload,
    eventSection,
    showStructure,
    canAddEvent: event => custom.canAdd({ kind: 'event', entity: event }),
    addEvent: event => custom.contextual({ kind: 'event', entity: event }),
    structureOpen: () => Boolean(view),
    showDocument(documentId, association) {
      view = destination = undefined;
      timelineState.parallel = false;
      timelineState.selected = mainTimeline;
      documentFocus = 'entry:' + chronologyKey({ document: { id: documentId }, association });
      persist();
      redraw();
    },
    enterTimeline() { view = destination = undefined; quickEntry.reset(); },
    capturePreferences() {
      const panel = document.querySelector('.story-panel');
      if (!panel) return;
      scroll.set(panel.dataset.storyView, panel.scrollTop);
      const chart = panel.querySelector('.parallel-viewport');
      if (chart) timelineState.trackScroll = chart.scrollTop;
    },
    timelinePreferences() {
      return {
        selected: timelineState.selected, parallel: timelineState.parallel,
        tracks: timelineState.tracks, undatedTracks: timelineState.undatedTracks,
        start: timelineState.start, span: timelineState.span, anchor: timelineState.anchor, trackScroll: timelineState.trackScroll,
        scroll: Object.fromEntries([...scroll].filter(([key]) =>
          key === mainTimeline || key === 'parallel' || catalogHasTimeline(key))),
        ageCharacterIds: [...ageCharacterIds],
        bookIds: [...filters.bookIds], kinds: [...filters.kinds], undated: filters.undated,
        entities: Object.fromEntries(Object.entries(filters.entities).map(([type, ids]) => [type, [...ids]]))
      };
    },
    validateFilters(catalog) {
      const knownBooks = new Set(catalog.books.map(book => book.id));
      for (const id of filters.bookIds) if (!knownBooks.has(id)) filters.bookIds.delete(id);
      for (const [type, ids] of Object.entries(filters.entities)) {
        const known = new Set(catalog.entities.filter(entity => entity.type === type).map(entity => entity.id));
        for (const id of ids) if (!known.has(id)) ids.delete(id);
      }
    },
    draw() {
      if (view) return drawStructure();
      const catalog = getCatalog();
      if (timelineState.selected !== mainTimeline && !catalogHasTimeline(timelineState.selected)) {
        timelineState.selected = mainTimeline;
      }
      const timeline = catalog.timelines.find(item => item.id === timelineState.selected);
      const full = timelineState.parallel || Boolean(timeline);
      const bookIds = timelineState.parallel && !timelineState.tracks.some(id => id === mainTimeline || catalogHasTimeline(id))
        ? []
        : catalog.books.map(book => book.id).filter(id => full || !filters.bookIds.size || filters.bookIds.has(id));
      requestIndexes(bookIds);
      const indexes = new Map(bookIds.filter(id => cache.has(id)).map(id => [id, cache.get(id)]));
      const known = new Set(catalog.books.map(book => book.id));
      const resolved = references();
      const documents = documentation.list();
      const documentRows = documentEntries(documents);
      const linked = eventDocuments(documents);
      const documentLinks = entry => (entry.entity && linked.get(entry.entity.id)) || [];
      const all = [...timelineEntries(catalog, indexes, resolved), ...documentRows];
      const chronology = all.map(entry => ({ ...entry, bookIds: entry.bookIds.filter(id => known.has(id)),
        canAnchor: Boolean(entry.chapter && canAnchor(entry)) }));
      const main = chronology.filter(entry => !entry.record || known.has(entry.record.target.bookId));
      const busy = bookIds.some(id => !cache.has(id));
      const incomplete = [...indexes.values()].some(index => index.incomplete);
      function canAnchor(entry) {
        const { chapter, scene, record } = entry;
        if (record) return true;
        const source = indexes.get(entry.bookIds[0]);
        return source && available(chapter, scene, source) &&
          !(resolved.byTarget.get(scene || chapter)?.length > 1);
      }
      const navigation = custom.navigation({
        timeline,
        entries: chronology.filter(entry => !entry.document),
        startEvent: startTimelineEvent,
        busy,
        quickEntry,
        canLeave: quickEntry.confirmLeave
      });
      const selected = catalog.entities.filter(entity => filters.entities[entity.type]?.has(entity.id));
      function renderFilters(panel) {
        return timelineFilterControls({ node, button, t, lang, panel, catalog, filters, labelForBook,
          hasDocuments: documentRows.length > 0,
          changed() {
            delete timelineState.start;
            delete timelineState.span;
            delete timelineState.anchor;
            persist();
            redraw();
          }
        });
      }
      function project(id) {
        if (id === mainTimeline) return filterTimeline(main, { ...filters, entities: selected });
        const definition = catalog.timelines.find(item => item.id === id);
        const { membership, unresolved } = projectTimeline(definition, chronology, catalog.entities);
        const entries = [...chronology, ...[...membership.keys()].filter(entry => entry.missingId)];
        return { ...filterTimeline(entries, { ...filters, entities: selected, membership }), membership, unresolved };
      }
      if (timelineState.parallel) {
        const comparison = renderParallelTimeline({ node, button, t, lang, choices: custom.choices(), state: timelineState,
          entriesFor(id) {
            const { dated, undated } = project(id);
            return [...dated, ...undated];
          },
          entryTitle, openEntry, showAge, renderFilters, redraw, persist, documentLinks, openDocument
        });
        comparison.panel.prepend(navigation);
        if (documentation.incomplete()) navigation.after(node('p', t('documentsIncomplete'), 'story-secondary'));
        if (busy || incomplete) comparison.panel.insertBefore(node('p', t(busy ? 'loading' : 'incompleteTimeline'),
          'story-secondary'), navigation.nextSibling);
        if (comparison.resize) {
          parallelObserver = new ResizeObserver(comparison.resize);
          parallelObserver.observe(comparison.viewport);
        }
        return comparison.panel;
      }
      const projection = project(timelineState.selected);
      const panel = renderTimeline({ node, button, t, lang, ...projection,
        showMembershipOrigin: timeline?.mode === 'entity',
        busy, incomplete, filters, selected, labelForBook, entryTitle, openEntry, renderFilters, persist,
        renderQuickEntry: quickEntry.draw, documentLinks, openDocument,
        entryActions(row, _body, entry, included) {
          const canAdd = !entry.missingId && custom.canAdd(entry);
          // A document's timelines are managed from the document.
          const canRemove = Boolean(timeline && included?.manual && !entry.document);
          if (!entry.moment && !canAdd && !canRemove) return;
          const title = entryTitle(entry);
          const openActions = async event => {
            const items = [
              ...(entry.moment ? [{ label: t('characterAge'), value: 'age' }] : []),
              ...(canAdd ? [{ label: t('timelineAddTo'), value: 'add' }] : []),
              ...(canRemove ? [{ label: t('timelineRemoveEntry'), value: 'remove', danger: true }] : [])
            ];
            moreBtn.setAttribute('aria-expanded', 'true');
            const chosen = await openMenuAt(event, items, title);
            if (moreBtn.isConnected) moreBtn.removeAttribute('aria-expanded');
            if (chosen === 'age' && moreBtn.isConnected) {
              moreBtn.focus({ preventScroll: true });
              showAge(entry.moment.date, moreBtn.dataset.storyFocus);
            } else if (chosen === 'add') custom.contextual(entry);
            else if (chosen === 'remove') custom.removeEntry(timeline, entry);
          };
          const moreBtn = button('⋯', openActions, 'timeline-row-menu-btn');
          moreBtn.setAttribute('aria-label', t('timelineRowMenu', { name: title }));
          moreBtn.setAttribute('aria-haspopup', 'menu');
          moreBtn.title = t('moreActions');
          moreBtn.dataset.storyFocus = 'row-menu:' + chronologyKey(entry);
          row.addEventListener('contextmenu', event => {
            if (event.target.closest('.timeline-row-menu-btn')) return;
            void openActions(event);
          });
          row.append(moreBtn);
        }
      });
      if (timeline?.mode === 'entity') {
        const basis = catalog.entities.find(entity => entity.id === timeline.entityId);
        const description = projection.unresolved ? t('timelineUnresolvedBasis', { id: timeline.entityId })
          : t('timelineBasedOn', { name: basis.name });
        panel.prepend(node('p', description, projection.unresolved ? 'story-status-tag is-warning' : 'story-secondary'));
      }
      panel.prepend(navigation);
      if (documentation.incomplete()) navigation.after(node('p', t('documentsIncomplete'), 'story-secondary'));
      panel.addEventListener('scroll', () => {
        if (!panel.isConnected) return;
        scroll.set(panel.dataset.storyView, panel.scrollTop);
        persist();
      });
      return panel;
    }
  };
}
