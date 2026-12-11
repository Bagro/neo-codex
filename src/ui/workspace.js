import { entityMentionMatcher, excerpt } from './occurrences.js';
import { parseProse } from './prose.js';

const newRecordLabels = { character: 'newCharacter', location: 'newLocation', object: 'newObject' };
const namePlaceholders = {
  character: 'characterNamePlaceholder',
  location: 'locationNamePlaceholder',
  object: 'objectNamePlaceholder'
};
const emptyTypeLabels = {
  character: 'emptyCharacters',
  location: 'emptyLocations',
  object: 'emptyObjects'
};

export function createWorkspace({ book, shelf, node, button, t, invoke, chapterLabel,
  titleOf, isVisible, refresh, openReader, goHome, setStatus }) {
  let catalog;
  let loadError;
  let type = 'character';
  let selected;
  let allBooks = false;
  let query = '';
  let categoryFilter = 'all';
  let draft;
  let saveTimer;
  let savedFadeTimer;
  let saveState = '';
  let saveQueue = Promise.resolve();
  let relationshipComposer = false;
  let relationshipDraft = { other: '', label: '' };
  let editingRelationship;
  let writing = false;
  let search;
  let mentionsExpanded = false;
  let expandedBooks = new Set();
  let expandedChapters = new Set();
  let expandedScenes = new Set();
  let activeMenuClose;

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
    const current = shelf.books.find(item => item.bindingId === binding.id);
    const title = titleOf({ title: current?.title || binding.lastKnownTitle });
    return current?.online === false || !binding.mapped ? title + ' · ' + t('offline') : title;
  };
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

  function updateFeedbackUI() {
    updateSaveIndicator();
    if (!feedbackEl) return;
    feedbackEl.replaceChildren();
    if (!draft?.error) {
      feedbackEl.hidden = true;
      return;
    }
    feedbackEl.hidden = false;
    feedbackEl.append(node('span', t(draft.error)));
    if (draft.error === 'conflict') {
      feedbackEl.append(button(t('refresh'), async () => {
        await load();
        const latest = catalog?.entities.find(item => item.id === draft?.id);
        if (latest) initDraft(latest);
        else { draft = undefined; selected = undefined; }
        redraw();
      }));
    } else if (draft.error !== 'nameRequired') {
      feedbackEl.append(button(t('retry'), () => { void flushEntitySave(); }));
    }
  }

  // Adapted from NEO v2.0.2 (bd76b79) popMenu.
  function popMenu(x, y, items, { title = '', from = null } = {}) {
    if (activeMenuClose) activeMenuClose();
    return new Promise(resolve => {
      const menu = node('div', '', 'pop-menu');
      menu.setAttribute('role', 'menu');
      if (title) {
        const heading = node('div', title, 'pm-title');
        menu.setAttribute('aria-label', title);
        menu.append(heading);
      }
      for (const item of items) {
        if (item === '-') {
          menu.append(node('div', '', 'pm-sep'));
          continue;
        }
        const option = node('button', item.label, (item.checked ? 'on' : '') + (item.danger ? ' danger' : ''));
        option.type = 'button';
        option.setAttribute('role', item.checked !== undefined ? 'menuitemradio' : 'menuitem');
        if (item.checked !== undefined) option.setAttribute('aria-checked', String(Boolean(item.checked)));
        option.disabled = Boolean(item.disabled);
        option.tabIndex = -1;
        option.addEventListener('click', () => done(item.value));
        option.addEventListener('mouseenter', () => { if (!option.disabled) option.focus({ preventScroll: true }); });
        menu.append(option);
      }
      document.body.append(menu);
      if ((!x && !y) && from) {
        const rect = from.getBoundingClientRect();
        x = rect.left;
        y = rect.bottom + 4;
      }
      const left = Math.max(8, Math.min(x, window.innerWidth - menu.offsetWidth - 8));
      const top = y + menu.offsetHeight > window.innerHeight - 8 ? Math.max(8, y - menu.offsetHeight) : y;
      menu.style.left = left + 'px';
      menu.style.top = top + 'px';
      const returnTo = from || document.activeElement;
      const options = [...menu.querySelectorAll('button:not(:disabled)')];

      function done(value) {
        if (!menu.isConnected) return;
        menu.remove();
        activeMenuClose = null;
        document.removeEventListener('mousedown', onOutside, true);
        window.removeEventListener('blur', onCancel);
        if (value === null && returnTo?.isConnected && returnTo.focus) returnTo.focus({ preventScroll: true });
        resolve(value);
      }
      const onCancel = () => done(null);
      const onOutside = event => { if (!menu.contains(event.target)) done(null); };
      activeMenuClose = onCancel;
      document.addEventListener('mousedown', onOutside, true);
      window.addEventListener('blur', onCancel);
      menu.addEventListener('keydown', event => {
        const at = options.indexOf(document.activeElement);
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          done(null);
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          const next = options[(at + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length];
          if (next) next.focus();
        } else if (event.key === 'Tab') {
          event.preventDefault();
        }
      });
      (options.find(item => item.classList.contains('on')) || options[0] || menu).focus({ preventScroll: true });
    });
  }

  function openMenuAt(event, items, title = '') {
    event.preventDefault();
    event.stopPropagation();
    const from = event.currentTarget;
    const x = event.clientX || 0;
    const y = event.clientY || 0;
    return popMenu(x, y, items, { title, from });
  }

  function confirmModal({ title, message, confirmLabel, danger = false, secondaryLabel }) {
    return new Promise(resolve => {
      const returnTo = document.activeElement;
      const appShell = document.getElementById('bookshelf-view');
      const prevInert = appShell?.inert;
      if (appShell) appShell.inert = true;
      const backdrop = node('div', '', 'modal-backdrop');
      const modal = node('div', '', 'codex-modal');
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      const heading = node('h2', title);
      const body = node('p', message);
      const actions = node('div', '', 'codex-modal-actions');
      const cancelBtn = button(t('cancel'), () => done(false), 'btn-quiet');
      const confirmBtn = button(confirmLabel, () => done(true), danger ? 'btn-danger' : 'btn-gold compact');
      actions.append(cancelBtn);
      if (secondaryLabel) actions.append(button(secondaryLabel, () => done('secondary'), 'btn-quiet'));
      actions.append(confirmBtn);
      modal.append(heading, body, actions);
      backdrop.append(modal);
      document.body.append(backdrop);

      function done(result) {
        if (!backdrop.isConnected) return;
        backdrop.remove();
        if (appShell) appShell.inert = Boolean(prevInert);
        if (returnTo?.isConnected && returnTo.focus) returnTo.focus({ preventScroll: true });
        resolve(result);
      }
      backdrop.addEventListener('mousedown', event => {
        if (event.target === backdrop) done(false);
      });
      modal.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          done(false);
        }
      });
      (danger ? cancelBtn : confirmBtn).focus();
    });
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

  function initDraft(entity) {
    clearTimeout(saveTimer);
    if (!entity) {
      draft = {
        id: null, name: '', aliases: [], description: '',
        categoryId: '', bookIds: [book.bindingId],
        dirty: false, saving: false, error: null, invalidName: false
      };
      return;
    }
    draft = {
      id: entity.id,
      name: entity.name,
      aliases: [...entity.aliases],
      description: entity.description,
      categoryId: entity.categoryId || '',
      bookIds: [...entity.bookIds],
      dirty: false,
      saving: false,
      error: null,
      invalidName: false
    };
  }

  function payloadFromDraft(currentDraft) {
    const fields = {
      type,
      name: currentDraft.name.trim(),
      description: currentDraft.description,
      aliases: [...currentDraft.aliases],
      bookIds: [...currentDraft.bookIds]
    };
    if (type === 'object' && currentDraft.categoryId) fields.categoryId = currentDraft.categoryId;
    return fields;
  }

  function samePayload(a, b) {
    return a.name === b.name &&
      a.description === b.description &&
      (a.categoryId || '') === (b.categoryId || '') &&
      a.aliases.length === b.aliases.length && a.aliases.every((v, i) => v === b.aliases[i]) &&
      a.bookIds.length === b.bookIds.length && a.bookIds.every((v, i) => v === b.bookIds[i]);
  }

  async function persistEntityDraft() {
    clearTimeout(saveTimer);
    if (!draft) return true;
    const targetDraft = draft;
    const trimmedName = targetDraft.name.trim();
    if (!trimmedName) {
      targetDraft.invalidName = true;
      targetDraft.error = 'nameRequired';
      updateFeedbackUI();
      const input = document.querySelector('.entry-name-input');
      input?.classList.add('is-invalid');
      return false;
    }
    targetDraft.invalidName = false;
    document.querySelector('.entry-name-input')?.classList.remove('is-invalid');
    const wasNew = !targetDraft.id;
    const snapshot = payloadFromDraft(targetDraft);
    const existing = targetDraft.id ? catalog.entities.find(item => item.id === targetDraft.id) : null;
    targetDraft.saving = true;
    targetDraft.error = null;
    setSaveState('saving');
    updateFeedbackUI();

    try {
      const savedId = await invoke('changeRecord', catalog.libraryId, 'entities',
        existing?.id ?? null, existing?.revision ?? null, snapshot);
      await load();
      if (draft !== targetDraft) return true;
      targetDraft.id = savedId;
      selected = savedId;
      const latestPayload = payloadFromDraft(targetDraft);
      targetDraft.dirty = !samePayload(latestPayload, snapshot);
      targetDraft.saving = false;
      const savedEntity = catalog.entities.find(item => item.id === savedId);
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
      if (targetDraft.dirty) {
        scheduleEntitySave();
      } else {
        setSaveState('saved');
        updateFeedbackUI();
      }
      if (wasNew) redraw();
      return true;
    } catch (error) {
      if (draft === targetDraft) {
        targetDraft.saving = false;
        targetDraft.error = error.message || 'unreadable';
        setSaveState('');
        updateFeedbackUI();
      }
      return false;
    }
  }

  function flushEntitySave() {
    clearTimeout(saveTimer);
    saveQueue = saveQueue.then(() => persistEntityDraft());
    return saveQueue;
  }

  function scheduleEntitySave() {
    if (!draft?.id) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { void flushEntitySave(); }, 450);
  }

  function needsLeaveCheck() {
    if (!draft) return false;
    if (!draft.id) {
      return Boolean(draft.name.trim() || draft.aliases.length || draft.description.trim() || draft.categoryId);
    }
    return Boolean(draft.dirty || draft.error);
  }

  async function ensureCanLeave() {
    if (!needsLeaveCheck()) {
      clearTimeout(saveTimer);
      draft = undefined;
      return true;
    }
    if (!draft.id) {
      const answer = await confirmModal({
        title: t('confirmDiscard'),
        message: t('confirmDiscardDetail'),
        confirmLabel: t('discard'),
        danger: true
      });
      if (!answer) return false;
      draft = undefined;
      return true;
    }
    if (draft.dirty || draft.error) {
      const ok = await flushEntitySave();
      if (ok) return true;
      const answer = await confirmModal({
        title: t('confirmDiscard'),
        message: t('confirmDiscardDetail'),
        confirmLabel: t('discard'),
        danger: true
      });
      if (!answer) return false;
      clearTimeout(saveTimer);
      draft = undefined;
      return true;
    }
    return true;
  }

  async function changeOther(collection, existing, fields, done = () => {}) {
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

  async function createCategoryRecord(rawName) {
    const cleaned = normalizeText(rawName);
    if (!cleaned) return null;
    const existing = findCategory(cleaned);
    if (existing) return existing.id;
    const createdId = await invoke('changeRecord', catalog.libraryId, 'categories', null, null, { name: cleaned });
    await load();
    return createdId;
  }

  function changeView(nextType) {
    if (nextType === type && !draft?.id === false) {
      if (selected || draft) return;
    }
    const proceed = () => {
      type = nextType;
      selected = draft = search = editingRelationship = undefined;
      relationshipComposer = false;
      mentionsExpanded = false;
      expandedBooks = new Set();
      expandedChapters = new Set();
      expandedScenes = new Set();
      query = '';
      categoryFilter = 'all';
      setSaveState('');
      redraw();
    };
    if (needsLeaveCheck()) return ensureCanLeave().then(ok => { if (ok) proceed(); });
    clearTimeout(saveTimer);
    proceed();
  }

  function pick(entity, keepFilter = false) {
    if (entity.id === selected && !draft?.dirty && !draft?.error) return;
    const proceed = () => {
      type = entity.type;
      selected = entity.id;
      search = editingRelationship = undefined;
      relationshipComposer = false;
      mentionsExpanded = false;
      expandedBooks = new Set();
      expandedChapters = new Set();
      expandedScenes = new Set();
      if (!entity.bookIds.includes(book.bindingId)) allBooks = true;
      if (!keepFilter) {
        query = '';
        categoryFilter = 'all';
      }
      initDraft(entity);
      setSaveState('');
      redraw();
      document.querySelector('.entry-name-input')?.focus();
    };
    if (needsLeaveCheck()) return ensureCanLeave().then(ok => { if (ok) proceed(); });
    clearTimeout(saveTimer);
    proceed();
  }

  function startNew() {
    const proceed = () => {
      selected = search = editingRelationship = undefined;
      relationshipComposer = false;
      mentionsExpanded = false;
      expandedBooks = new Set();
      expandedChapters = new Set();
      expandedScenes = new Set();
      initDraft(null);
      setSaveState('');
      redraw();
      document.querySelector('.entry-name-input')?.focus();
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
    manageBtn.title = t('manageCategories');
    categoryRowEl.append(manageBtn);
  }

  function renderSidebarList() {
    if (!sidebarListEl) return;
    sidebarListEl.replaceChildren();
    const needle = foldText(query);
    const matches = catalog.entities.filter(entity => entity.type === type &&
      (allBooks || entity.bookIds.includes(book.bindingId)) &&
      matchesCategory(entity) &&
      (!needle || [entity.name, ...entity.aliases].some(name => foldText(name).includes(needle))));

    for (const entity of sortBy(matches, item => item.name)) {
      const item = button('', () => { void pick(entity, true); }, 'entity-list-item');
      if (entity.id === selected) item.setAttribute('aria-current', 'true');
      const displayName = (draft && draft.id === entity.id && draft.name.trim()) ? draft.name.trim() : entity.name;
      item.append(node('span', displayName, 'entity-list-name'));
      let metaText = '';
      if (type === 'object') {
        const catId = (draft && draft.id === entity.id) ? draft.categoryId : entity.categoryId;
        if (catId) metaText = catalog.categories.find(cat => cat.id === catId)?.name || '';
      } else if (allBooks && !entity.bookIds.includes(book.bindingId)) {
        metaText = '·';
      }
      if (metaText) item.append(node('span', metaText, 'entity-list-meta'));
      sidebarListEl.append(item);
    }
    if (!matches.length) {
      const empty = node('div', '', 'entity-list-empty');
      const hasAnyOfType = catalog.entities.some(entity => entity.type === type &&
        (allBooks || entity.bookIds.includes(book.bindingId)));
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
      renderSidebarList();
    });
    const addBtn = button('+', () => { void startNew(); }, 'sidebar-add-btn');
    addBtn.setAttribute('aria-label', t(newRecordLabels[type]));
    addBtn.title = t(newRecordLabels[type]);
    searchRow.append(searchBox, addBtn);
    controls.append(searchRow);

    const scope = node('div', '', 'sidebar-scope');
    scope.setAttribute('role', 'group');
    scope.setAttribute('aria-label', t('entityScope'));
    const bookScope = button(t('thisBook'), () => {
      if (!allBooks) return;
      allBooks = false;
      bookScope.setAttribute('aria-pressed', 'true');
      allScope.setAttribute('aria-pressed', 'false');
      renderSidebarList();
    }, 'scope-btn');
    bookScope.setAttribute('aria-pressed', String(!allBooks));
    const allScope = button(t('wholeLibrary'), () => {
      if (allBooks) return;
      allBooks = true;
      bookScope.setAttribute('aria-pressed', 'false');
      allScope.setAttribute('aria-pressed', 'true');
      renderSidebarList();
    }, 'scope-btn');
    allScope.setAttribute('aria-pressed', String(allBooks));
    scope.append(bookScope, allScope);
    controls.append(scope);

    categoryRowEl = node('div', '', 'sidebar-category-row');
    controls.append(categoryRowEl);
    renderCategoryControls();

    sidebarListEl = node('div', '', 'entity-list');
    renderSidebarList();
    nav.append(controls, sidebarListEl);
    return nav;
  }

  function openCategoryManager() {
    const returnTo = document.activeElement;
    const appShell = document.getElementById('bookshelf-view');
    const prevInert = appShell?.inert;
    if (appShell) appShell.inert = true;
    const backdrop = node('div', '', 'modal-backdrop');
    const modal = node('div', '', 'codex-modal');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    let renamingId = null;
    let renameValue = '';
    let newName = '';
    let errorMsg = '';

    function renderModal() {
      modal.replaceChildren();
      modal.append(node('h2', t('manageCategories')));
      if (errorMsg) modal.append(node('p', t(errorMsg), 'entry-feedback'));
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
            if (backdrop.isConnected) renderModal();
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
              if (backdrop.isConnected) renderModal();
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
        newName = '';
        await changeOther('categories', null, { name: cleaned });
        if (backdrop.isConnected) renderModal();
      };
      addInput.addEventListener('keydown', event => {
        if (event.key === 'Enter') { event.preventDefault(); void commitCreate(); }
      });
      createRow.append(addInput, button(t('add'), () => { void commitCreate(); }, 'btn-gold compact'));
      modal.append(createRow);

      const footer = node('div', '', 'codex-modal-actions');
      footer.append(button(t('close'), close, 'btn-quiet'));
      modal.append(footer);
    }

    function close() {
      if (!backdrop.isConnected) return;
      backdrop.remove();
      if (appShell) appShell.inert = Boolean(prevInert);
      redraw();
      if (returnTo?.isConnected && returnTo.focus) returnTo.focus({ preventScroll: true });
    }

    backdrop.append(modal);
    document.body.append(backdrop);
    backdrop.addEventListener('mousedown', event => { if (event.target === backdrop) close(); });
    modal.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    });
    renderModal();
  }

  function categoryCombobox() {
    const wrapper = node('div', '', 'category-combobox');
    const listboxId = 'codex-category-listbox';
    const currentCategory = draft.categoryId ? catalog.categories.find(item => item.id === draft.categoryId) : null;
    const isMissingCategory = Boolean(draft.categoryId && !currentCategory);

    const input = node('input', '', 'category-input' + (isMissingCategory ? ' is-missing' : ''));
    input.type = 'text';
    input.value = currentCategory ? currentCategory.name : isMissingCategory ? missing(draft.categoryId) : '';
    input.placeholder = t('categoryPlaceholder');
    input.maxLength = 512;
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-label', t('category'));
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-controls', listboxId);

    const clearBtn = button('×', () => {
      void selectCategoryId('');
    }, 'category-clear');
    clearBtn.setAttribute('aria-label', t('clearCategory'));
    clearBtn.title = t('clearCategory');
    clearBtn.hidden = !draft.categoryId;

    const toggleBtn = button('▾', () => {
      if (isOpen) closeList(false);
      else {
        filtering = false;
        openList();
        input.focus();
      }
    }, 'category-toggle');
    toggleBtn.tabIndex = -1;
    toggleBtn.setAttribute('aria-label', t('toggleCategories'));

    const listbox = node('ul', '', 'combobox-menu');
    listbox.id = listboxId;
    listbox.setAttribute('role', 'listbox');
    listbox.hidden = true;

    let isOpen = false;
    let filtering = false;
    let activeIndex = -1;
    let currentOptions = [];
    let busy = false;

    function syncDisplay() {
      const cat = draft?.categoryId ? catalog.categories.find(item => item.id === draft.categoryId) : null;
      const missingCat = Boolean(draft?.categoryId && !cat);
      input.value = cat ? cat.name : missingCat ? missing(draft.categoryId) : '';
      input.classList.toggle('is-missing', missingCat);
      clearBtn.hidden = !draft?.categoryId;
    }

    function buildOptions() {
      const q = filtering ? foldText(input.value) : '';
      const rawTrimmed = filtering ? normalizeText(input.value) : '';
      const sorted = sortBy(catalog.categories, item => item.name);
      const matches = q
        ? sorted.filter(item => foldText(item.name).includes(q))
          .sort((a, b) => Number(foldText(b.name).startsWith(q)) - Number(foldText(a.name).startsWith(q)) ||
            a.name.localeCompare(b.name, lang()))
        : sorted;
      const options = matches.map(item => ({
        kind: 'category', id: item.id, label: item.name
      }));
      const exact = rawTrimmed ? findCategory(rawTrimmed) : null;
      if (rawTrimmed && !exact) {
        options.push({ kind: 'create', name: rawTrimmed, label: '+ ' + t('createCategory', { name: rawTrimmed }) });
      }
      if (!rawTrimmed && draft.categoryId) {
        options.push({ kind: 'clear', label: t('noCategory') });
      }
      return { options, exact };
    }

    function renderOptions() {
      const { options, exact } = buildOptions();
      currentOptions = options;
      listbox.replaceChildren();
      if (!options.length) {
        isOpen = false;
        listbox.hidden = true;
        input.setAttribute('aria-expanded', 'false');
        input.removeAttribute('aria-activedescendant');
        return;
      }
      if (activeIndex < 0 || activeIndex >= options.length) {
        if (exact) activeIndex = options.findIndex(item => item.id === exact.id);
        else if (filtering && options.length) activeIndex = 0;
        else if (draft.categoryId) activeIndex = options.findIndex(item => item.id === draft.categoryId);
        else activeIndex = -1;
      }
      for (const [index, option] of options.entries()) {
        const li = node('li', '', 'combobox-option' +
          (option.kind === 'create' ? ' is-create' : '') +
          (option.id && option.id === draft.categoryId ? ' is-selected' : '') +
          (index === activeIndex ? ' is-active' : ''));
        li.id = `codex-cat-opt-${index}`;
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', String(index === activeIndex));
        li.textContent = option.label;
        li.addEventListener('mousedown', event => {
          event.preventDefault();
          void chooseOption(option);
        });
        listbox.append(li);
      }
      if (activeIndex >= 0) input.setAttribute('aria-activedescendant', `codex-cat-opt-${activeIndex}`);
      else input.removeAttribute('aria-activedescendant');
    }

    function openList() {
      isOpen = true;
      renderOptions();
      if (currentOptions.length) {
        listbox.hidden = false;
        input.setAttribute('aria-expanded', 'true');
      }
    }

    function closeList(restore = true) {
      isOpen = false;
      filtering = false;
      activeIndex = -1;
      listbox.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
      if (restore) syncDisplay();
    }

    async function selectCategoryId(categoryId) {
      if (!draft || busy) return;
      if ((draft.categoryId || '') === (categoryId || '')) {
        closeList(true);
        return;
      }
      draft.categoryId = categoryId || '';
      draft.dirty = true;
      closeList(true);
      renderSidebarList();
      if (draft.id) await flushEntitySave();
    }

    async function chooseOption(option) {
      if (!option || busy) return;
      if (option.kind === 'clear') {
        await selectCategoryId('');
        return;
      }
      if (option.kind === 'category') {
        await selectCategoryId(option.id);
        return;
      }
      if (option.kind === 'create') {
        busy = true;
        try {
          const categoryId = await createCategoryRecord(option.name);
          if (categoryId && draft) {
            draft.categoryId = categoryId;
            draft.dirty = true;
            closeList(true);
            renderCategoryControls();
            renderSidebarList();
            if (draft.id) await flushEntitySave();
          }
        } catch (error) {
          if (draft) {
            draft.error = error.message || 'unreadable';
            updateFeedbackUI();
          }
        } finally {
          busy = false;
        }
      }
    }

    input.addEventListener('focus', () => {
      filtering = false;
      activeIndex = -1;
      openList();
    });
    input.addEventListener('input', () => {
      filtering = true;
      activeIndex = -1;
      openList();
    });
    input.addEventListener('keydown', async event => {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (!isOpen) openList();
        else if (currentOptions.length) {
          activeIndex = (activeIndex + 1) % currentOptions.length;
          renderOptions();
        }
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (!isOpen) openList();
        else if (currentOptions.length) {
          activeIndex = (activeIndex - 1 + currentOptions.length) % currentOptions.length;
          renderOptions();
        }
      } else if (event.key === 'Enter') {
        event.preventDefault();
        if (isOpen && activeIndex >= 0 && currentOptions[activeIndex]) {
          await chooseOption(currentOptions[activeIndex]);
        } else {
          const cleaned = normalizeText(input.value);
          if (!cleaned) {
            await selectCategoryId('');
          } else {
            const match = findCategory(cleaned);
            if (match) await selectCategoryId(match.id);
            else await chooseOption({ kind: 'create', name: cleaned });
          }
        }
      } else if (event.key === 'Escape') {
        if (isOpen) {
          event.preventDefault();
          event.stopPropagation();
          closeList(true);
        }
      }
    });
    input.addEventListener('blur', () => {
      setTimeout(async () => {
        if (!wrapper.isConnected || wrapper.contains(document.activeElement)) return;
        const raw = normalizeText(input.value);
        if (!raw && draft?.categoryId && filtering) {
          await selectCategoryId('');
          return;
        }
        if (raw && filtering) {
          const match = findCategory(raw);
          if (match) {
            await selectCategoryId(match.id);
            return;
          }
        }
        closeList(true);
      }, 0);
    });

    wrapper.append(input, clearBtn, toggleBtn, listbox);
    return wrapper;
  }

  function entityCombobox(choices, onSelect) {
    const wrapper = node('div', '', 'category-combobox');
    const listboxId = 'codex-rel-entity-listbox';
    const input = node('input', '', 'category-input');
    input.type = 'text';
    input.placeholder = t('chooseEntity');
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-label', t('relatedEntity'));
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-controls', listboxId);

    const toggleBtn = button('▾', () => {
      if (isOpen) closeList();
      else {
        openList();
        input.focus();
      }
    }, 'category-toggle');
    toggleBtn.tabIndex = -1;
    toggleBtn.setAttribute('aria-label', t('relatedEntity'));

    const listbox = node('ul', '', 'combobox-menu');
    listbox.id = listboxId;
    listbox.setAttribute('role', 'listbox');
    listbox.hidden = true;

    let isOpen = false;
    let activeIndex = -1;
    let filtered = [];

    function renderOptions() {
      const q = foldText(input.value);
      filtered = q
        ? choices.filter(item => [item.name, ...item.aliases, t(item.type)].some(part => foldText(part).includes(q)))
        : choices;
      listbox.replaceChildren();
      if (!filtered.length) {
        isOpen = false;
        listbox.hidden = true;
        input.setAttribute('aria-expanded', 'false');
        return;
      }
      if (activeIndex < 0 || activeIndex >= filtered.length) activeIndex = 0;
      for (const [index, entity] of filtered.entries()) {
        const li = node('li', '', 'combobox-option' + (index === activeIndex ? ' is-active' : ''));
        li.id = `codex-rel-opt-${index}`;
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', String(index === activeIndex));
        li.append(node('span', entity.name), node('span', t(entity.type), 'combobox-option-hint'));
        li.addEventListener('mousedown', event => {
          event.preventDefault();
          pickChoice(entity);
        });
        listbox.append(li);
      }
      input.setAttribute('aria-activedescendant', `codex-rel-opt-${activeIndex}`);
    }

    function openList() {
      isOpen = true;
      renderOptions();
      if (filtered.length) {
        listbox.hidden = false;
        input.setAttribute('aria-expanded', 'true');
      }
    }

    function closeList() {
      isOpen = false;
      activeIndex = -1;
      listbox.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
    }

    function pickChoice(entity) {
      input.value = `${entity.name} · ${t(entity.type)}`;
      onSelect(entity.id);
      closeList();
    }

    input.addEventListener('focus', () => {
      if (relationshipDraft.other) input.select();
      openList();
    });
    input.addEventListener('input', () => {
      onSelect('');
      activeIndex = -1;
      openList();
    });
    input.addEventListener('keydown', event => {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (!isOpen) openList();
        else if (filtered.length) {
          activeIndex = (activeIndex + 1) % filtered.length;
          renderOptions();
        }
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (!isOpen) openList();
        else if (filtered.length) {
          activeIndex = (activeIndex - 1 + filtered.length) % filtered.length;
          renderOptions();
        }
      } else if (event.key === 'Enter' && isOpen && activeIndex >= 0 && filtered[activeIndex]) {
        event.preventDefault();
        pickChoice(filtered[activeIndex]);
      } else if (event.key === 'Escape' && isOpen) {
        event.preventDefault();
        event.stopPropagation();
        closeList();
      }
    });
    input.addEventListener('blur', () => {
      setTimeout(() => {
        if (wrapper.isConnected && !wrapper.contains(document.activeElement)) closeList();
      }, 0);
    });

    if (relationshipDraft.other) {
      const selectedEntity = choices.find(item => item.id === relationshipDraft.other);
      if (selectedEntity) input.value = `${selectedEntity.name} · ${t(selectedEntity.type)}`;
    }
    wrapper.append(input, toggleBtn, listbox);
    return wrapper;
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

  function associatedBooksSection(entity) {
    const group = node('section', '', 'entry-section');
    const head = node('div', '', 'section-head');
    head.append(node('h3', t('associatedBooks')));

    const known = new Map(catalog.books.map(binding => [binding.id, binding]));
    const otherBooks = sortBy(catalog.books.filter(binding => binding.id !== book.bindingId &&
      !draft.bookIds.includes(binding.id)), labelForBook);
    const canAddCurrent = !draft.bookIds.includes(book.bindingId) && known.has(book.bindingId);

    const saveBooks = async nextIds => {
      if (!draft) return;
      draft.bookIds = [...new Set(nextIds)].sort();
      draft.dirty = true;
      if (!draft.bookIds.includes(book.bindingId)) allBooks = true;
      await flushEntitySave();
      redraw();
    };

    if (canAddCurrent || otherBooks.length) {
      const actions = node('div', '', 'workspace-actions');
      if (canAddCurrent) {
        actions.append(button('+ ' + t('associateCurrent'), () => {
          void saveBooks([...draft.bookIds, book.bindingId]);
        }, 'section-action'));
      }
      if (otherBooks.length) {
        actions.append(button('+ ' + t('linkBook'), async event => {
          const chosen = await openMenuAt(event, otherBooks.map(binding => ({
            label: labelForBook(binding), value: binding.id
          })), t('associatedBooks'));
          if (chosen) await saveBooks([...draft.bookIds, chosen]);
        }, 'section-action'));
      }
      head.append(actions);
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
      const current = binding ? shelf.books.find(item => item.bindingId === binding.id) : null;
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

  function relationshipsSection(entity) {
    const group = node('section', '', 'entry-section');
    const head = node('div', '', 'section-head');
    head.append(node('h3', t('relationships')));
    const otherEntities = sortBy(catalog.entities.filter(item => item.id !== entity.id), item => item.name);
    if (otherEntities.length && !relationshipComposer) {
      head.append(button('+ ' + t('add'), () => {
        relationshipComposer = true;
        relationshipDraft = { other: '', label: '' };
        redraw();
      }, 'section-action'));
    }
    group.append(head);

    const existing = catalog.relationships.filter(item => item.entityIds.includes(entity.id));
    if (!existing.length && !relationshipComposer) {
      group.append(node('p', t('noRelationships'), 'section-empty'));
      return group;
    }

    const list = node('div', '', 'relation-list');
    for (const relationship of existing) {
      const otherId = relationship.entityIds.find(id => id !== entity.id);
      const related = catalog.entities.find(item => item.id === otherId);
      const row = node('div', '', 'relation-row');

      if (editingRelationship?.id === relationship.id) {
        const editWrap = node('div', '', 'relation-inline-edit');
        editWrap.append(node('span', related ? related.name : missing(otherId), 'relation-target'));
        const labelInput = node('input', '', 'inline-text-input');
        labelInput.value = editingRelationship.label;
        labelInput.maxLength = 512;
        labelInput.required = true;
        labelInput.setAttribute('aria-label', t('relationshipLabel'));
        labelInput.addEventListener('input', () => { editingRelationship.label = labelInput.value; });
        const commitEdit = async () => {
          if (!editingRelationship.label.trim()) return;
          await changeOther('relationships', relationship, {
            entityIds: relationship.entityIds, label: editingRelationship.label
          }, () => { editingRelationship = undefined; });
        };
        labelInput.addEventListener('keydown', event => {
          if (event.key === 'Enter') { event.preventDefault(); void commitEdit(); }
          if (event.key === 'Escape') { event.stopPropagation(); editingRelationship = undefined; redraw(); }
        });
        editWrap.append(
          labelInput,
          button(t('saveRecord'), () => { void commitEdit(); }, 'btn-gold compact'),
          button(t('cancel'), () => { editingRelationship = undefined; redraw(); }, 'btn-quiet')
        );
        row.append(editWrap);
        setTimeout(() => { labelInput.focus(); labelInput.select(); }, 0);
      } else {
        const main = node('div', '', 'relation-main');
        if (related) {
          main.append(button(related.name, () => { void pick(related); }, 'relation-target'));
        } else {
          main.append(node('span', missing(otherId), 'relation-missing'));
        }
        main.append(node('span', '·', 'relation-sep'), node('span', relationship.label, 'relation-label'));

        const actions = node('div', '', 'row-actions');
        const removeRel = async () => {
          const confirmed = await confirmModal({
            title: t('removeRelationship'),
            message: t('confirmRelationshipDelete'),
            confirmLabel: t('delete'),
            danger: true
          });
          if (!confirmed) return;
          await changeOther('relationships', relationship, null, () => {
            if (editingRelationship?.id === relationship.id) editingRelationship = undefined;
          });
        };
        actions.append(
          button(t('editRecord'), () => {
            editingRelationship = { id: relationship.id, label: relationship.label };
            redraw();
          }, 'row-action-btn'),
          button(t('delete'), () => { void removeRel(); }, 'row-action-btn danger')
        );
        row.addEventListener('contextmenu', async event => {
          const chosen = await openMenuAt(event, [
            { label: t('editRecord'), value: 'edit' },
            { label: t('removeRelationship'), value: 'remove', danger: true }
          ], related?.name || '');
          if (chosen === 'edit') {
            editingRelationship = { id: relationship.id, label: relationship.label };
            redraw();
          } else if (chosen === 'remove') {
            await removeRel();
          }
        });
        row.append(main, actions);
      }
      list.append(row);
    }
    group.append(list);

    if (relationshipComposer) {
      const composer = node('form', '', 'relation-composer');
      const picker = entityCombobox(otherEntities, id => {
        relationshipDraft.other = id;
        addBtn.disabled = writing || !relationshipDraft.other || !relationshipDraft.label.trim();
      });
      const labelInput = node('input', '', 'inline-text-input');
      labelInput.value = relationshipDraft.label;
      labelInput.placeholder = t('relationshipLabel');
      labelInput.maxLength = 512;
      labelInput.required = true;
      labelInput.setAttribute('aria-label', t('relationshipLabel'));
      const addBtn = button(t('add'), () => {}, 'btn-gold compact');
      addBtn.type = 'submit';
      addBtn.disabled = writing || !relationshipDraft.other || !relationshipDraft.label.trim();
      labelInput.addEventListener('input', () => {
        relationshipDraft.label = labelInput.value;
        addBtn.disabled = writing || !relationshipDraft.other || !relationshipDraft.label.trim();
      });
      composer.addEventListener('submit', event => {
        event.preventDefault();
        if (!relationshipDraft.other || !relationshipDraft.label.trim() || writing) return;
        void changeOther('relationships', null, {
          entityIds: [entity.id, relationshipDraft.other],
          label: relationshipDraft.label
        }, () => {
          relationshipComposer = false;
          relationshipDraft = { other: '', label: '' };
        });
      });
      composer.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          relationshipComposer = false;
          redraw();
        }
      });
      composer.append(picker, labelInput, addBtn, button(t('cancel'), () => {
        relationshipComposer = false;
        redraw();
      }, 'btn-quiet'));
      group.append(composer);
    }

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

    const nameInput = node('input', '', 'entry-name-input' + (draft.invalidName ? ' is-invalid' : ''));
    nameInput.type = 'text';
    nameInput.value = draft.name;
    nameInput.maxLength = 512;
    nameInput.placeholder = t(namePlaceholders[type]);
    nameInput.setAttribute('aria-label', t('recordName'));
    nameInput.addEventListener('input', () => {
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
        createBtn.disabled = !draft.name.trim() || writing;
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
      createBtn.disabled = !draft.name.trim() || writing;
      const cancelBtn = button(t('cancel'), async () => {
        if (await ensureCanLeave()) redraw();
      }, 'btn-quiet');
      headerActions.append(cancelBtn, createBtn);
    } else if (entity) {
      if (!draft.bookIds.includes(book.bindingId) && catalog.books.some(b => b.id === book.bindingId)) {
        headerActions.append(button('+ ' + t('associateCurrent'), () => {
          draft.bookIds = [...new Set([...draft.bookIds, book.bindingId])].sort();
          draft.dirty = true;
          void flushEntitySave().then(redraw);
        }, 'entry-associate-btn'));
      }
      const moreBtn = button('⋯', async event => {
        const inBook = draft.bookIds.includes(book.bindingId);
        const canBindBook = catalog.books.some(b => b.id === book.bindingId);
        const items = [];
        if (canBindBook) {
          items.push(inBook
            ? { label: t('removeFromThisBook'), value: 'unbind' }
            : { label: t('associateCurrent'), value: 'bind' });
          items.push('-');
        }
        items.push({ label: t('deleteEntity'), value: 'delete', danger: true });
        const chosen = await openMenuAt(event, items, entity.name);
        if (chosen === 'bind') {
          draft.bookIds = [...new Set([...draft.bookIds, book.bindingId])].sort();
          draft.dirty = true;
          await flushEntitySave();
          redraw();
        } else if (chosen === 'unbind') {
          draft.bookIds = draft.bookIds.filter(id => id !== book.bindingId);
          draft.dirty = true;
          allBooks = true;
          await flushEntitySave();
          redraw();
        } else if (chosen === 'delete') {
          const confirmed = await confirmModal({
            title: t('deleteEntity'),
            message: t('confirmEntityDelete'),
            confirmLabel: t('delete'),
            danger: true
          });
          if (!confirmed) return;
          await saveQueue;
          const latest = catalog.entities.find(item => item.id === entity.id) || entity;
          await changeOther('entities', latest, null, () => {
            selected = draft = search = editingRelationship = undefined;
            relationshipComposer = false;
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
      catRow.append(node('span', t('category'), 'meta-label'), categoryCombobox());
      meta.append(catRow);
    }
    meta.append(aliasesEditor());
    header.append(meta);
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
    requestAnimationFrame(() => { if (descInput.isConnected) autoResize(descInput); });

    if (entity && draft.id) {
      panel.append(relationshipsSection(entity), associatedBooksSection(entity));
      occurrencesEl = node('section', '', 'entry-section mentions-section');
      panel.append(occurrencesEl);
    } else {
      occurrencesEl = undefined;
    }

    return scroller;
  }

  function draw(container) {
    const bar = node('header', '', 'codex-topbar');
    bar.setAttribute('aria-label', t('bookWorkspace'));

    const left = node('div', '', 'codex-topbar-left');
    left.append(
      button('⇤ ' + t('shelf'), () => { void goHome(); }, 'codex-shelf-back'),
      node('span', '·', 'codex-topbar-sep'),
      node('span', titleOf(book), 'codex-book-title')
    );

    const tabs = node('div', '', 'codex-tabs');
    tabs.setAttribute('role', 'tablist');
    for (const kind of Object.keys(newRecordLabels)) {
      const tab = button(t(kind + 's'), () => { void changeView(kind); }, 'codex-tab');
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(kind === type));
      tab.disabled ||= writing;
      tabs.append(tab);
    }

    const right = node('div', '', 'codex-topbar-right');
    saveStateEl = node('span', '', 'codex-save-state');
    saveStateEl.setAttribute('aria-live', 'polite');
    right.append(saveStateEl);
    updateSaveIndicator();

    bar.append(left, tabs, right);
    container.replaceChildren(bar);

    if (!catalog || loadError) {
      container.append(node('p', t(loadError || 'loading'), 'codex-empty-page'));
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
      container.append(warning);
    }
    if (!catalog.books.some(binding => binding.id === book.bindingId)) {
      container.append(node('p', t('unboundWorkspace'), 'codex-empty-page'));
      return;
    }

    const layout = node('div', '', 'codex-layout');
    layout.inert = writing;
    const entity = selected ? catalog.entities.find(item => item.id === selected) : undefined;
    layout.append(sidebar(), detail(entity));
    container.append(layout);

    if (entity && draft?.id === entity.id) {
      const key = mentionKey(entity);
      if (!search || search.key !== key) {
        search = { key, results: [], issues: [], running: true, limitByGroup: new Map() };
        void findOccurrences(entity, search);
      }
      drawOccurrences();
    }
  }

  return {
    draw,
    load,
    canLeave: ensureCanLeave,
    pause() {
      if (search?.running) search = undefined;
    }
  };
}
