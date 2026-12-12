export function categoryCombobox({ node, button, t, lang, normalizeText, foldText, sortBy,
missing, findCategory, categories, categoryId, selectCategory, createCategory, isCurrent, onError }) {
  const wrapper = node('div', '', 'category-combobox');
  const listboxId = 'codex-category-listbox';
  const currentCategory = categoryId() ? categories().find(item => item.id === categoryId()) : null;
  const isMissingCategory = Boolean(categoryId() && !currentCategory);

  const input = node('input', '', 'category-input' + (isMissingCategory ? ' is-missing' : ''));
  input.type = 'text';
  input.value = currentCategory ? currentCategory.name : isMissingCategory ? missing(categoryId()) : '';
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
  clearBtn.hidden = !categoryId();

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
    const cat = categoryId() ? categories().find(item => item.id === categoryId()) : null;
    const missingCat = Boolean(categoryId() && !cat);
    input.value = cat ? cat.name : missingCat ? missing(categoryId()) : '';
    input.classList.toggle('is-missing', missingCat);
    clearBtn.hidden = !categoryId();
  }

  function buildOptions() {
    const q = filtering ? foldText(input.value) : '';
    const rawTrimmed = filtering ? normalizeText(input.value) : '';
    const sorted = sortBy(categories(), item => item.name);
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
    if (!rawTrimmed && categoryId()) {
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
      else if (!filtering && categoryId()) activeIndex = options.findIndex(item => item.id === categoryId());
      else activeIndex = -1;
    }
    for (const [index, option] of options.entries()) {
      const li = node('li', '', 'combobox-option' +
        (option.kind === 'create' ? ' is-create' : '') +
        (option.id && option.id === categoryId() ? ' is-selected' : '') +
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

  async function selectCategoryId(id) {
    if (!isCurrent() || busy) return;
    const saving = selectCategory(id);
    closeList(true);
    await saving;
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
        const id = await createCategory(option.name);
        if (id && isCurrent()) {
          busy = false;
          await selectCategoryId(id);
        }
      } catch (error) {
        if (isCurrent()) onError(error);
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
    if (event.isComposing) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!isOpen) openList();
      if (currentOptions.length) {
        activeIndex = (activeIndex + 1) % currentOptions.length;
        renderOptions();
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!isOpen) openList();
      if (currentOptions.length) {
        activeIndex = activeIndex <= 0 ? currentOptions.length - 1 : activeIndex - 1;
        renderOptions();
      }
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (isOpen && activeIndex >= 0 && currentOptions[activeIndex]) {
        await chooseOption(currentOptions[activeIndex]);
      } else if (!filtering) {
        closeList();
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
      if (!raw && categoryId() && filtering) {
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

export function entityCombobox({ node, button, t, foldText, choices, selected, onSelect }) {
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
    if (selected()) input.select();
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

  if (selected()) {
    const selectedEntity = choices.find(item => item.id === selected());
    if (selectedEntity) input.value = `${selectedEntity.name} · ${t(selectedEntity.type)}`;
  }
  wrapper.append(input, toggleBtn, listbox);
  return wrapper;
}
