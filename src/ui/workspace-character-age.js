import { characterAgeAt, displayDate } from './story-date.js';
import { storyDateFields } from './story-date-fields.js';
import { openWorkspaceModal } from './workspace-modal.js';

export function openCharacterAge({ node, button, t, lang, foldText, date, selected, persist, readCharacters, fallbackFocus }) {
  const { modal, close } = openWorkspaceModal(node, t('characterAge'), { fallbackFocus });
  modal.classList.add('character-age');
  let characters = [];
  let ready = false;
  const number = new Intl.NumberFormat(lang());
  const status = node('p', t('loading'));
  status.setAttribute('role', 'status');
  const ages = node('ul', '', 'character-age-list');
  ages.setAttribute('aria-label', t('characterAge'));
  const search = node('input', '', 'inline-text-input');
  search.type = 'search';
  search.placeholder = t('searchAgeCharacters');
  search.setAttribute('aria-label', t('searchAgeCharacters'));
  const results = node('ul', '', 'character-age-picker');
  results.setAttribute('aria-label', t('ageCharacterMatches'));
  const matches = node('p');
  matches.setAttribute('role', 'status');
  matches.hidden = true;
  const done = button(t('close'), () => close(), 'btn-quiet');
  const actions = node('div', '', 'codex-modal-actions');
  actions.append(done);

  if (date) {
    modal.append(node('p', displayDate(date, lang()), 'character-age-date'));
  } else {
    const fields = storyDateFields({ node, t, dateOnly: true, dateLabel: 'storyDate',
      onChange(moment) {
        date = moment?.date;
        renderAges();
      }
    });
    fields.date.addEventListener('input', () => {
      if (fields.date.validity.valid) return;
      date = undefined;
      renderAges();
    });
    modal.append(fields.element);
    fields.date.focus();
  }
  modal.append(status, ages, search, matches, results, actions);
  // Search can receive focus and input while the scoped catalog is loading.
  if (date) search.focus();

  function renderAges() {
    if (!ready) return;
    const people = characters.filter(person => selected.has(person.id));
    status.textContent = people.length ? '' : t('noAgeCharacters');
    status.hidden = Boolean(people.length);
    ages.hidden = !people.length;
    ages.replaceChildren(...people.map((person, index) => {
      const { status, age } = characterAgeAt(person.birthDate, date);
      let value = '';
      if (date) {
        if (status === 'known') value = t(age === 1 ? 'ageOneYear' : 'ageInYears', { age: number.format(age) });
        else value = t(status === 'beforeBirth' ? 'ageBeforeBirth' : 'ageUnknown');
      }
      const row = node('li');
      const remove = button('×', () => {
        selected.delete(person.id);
        persist();
        renderAges();
        renderMatches();
        const buttons = ages.querySelectorAll('button');
        (buttons[Math.min(index, buttons.length - 1)] || search).focus();
      }, 'story-date-clear');
      remove.setAttribute('aria-label', t('removeAgeCharacter', { name: person.name }));
      remove.title = remove.getAttribute('aria-label');
      row.append(node('span', person.name), node('span', value, 'character-age-value'), remove);
      return row;
    }));
  }

  function renderMatches() {
    if (!ready) return;
    const query = foldText(search.value);
    const people = query ? characters.filter(person => !selected.has(person.id) &&
      [person.name, ...person.aliases].some(part => foldText(part).includes(query))) : [];
    matches.textContent = query && !people.length ? t('noAgeCharacterMatches') : '';
    matches.hidden = !matches.textContent;
    results.hidden = !people.length;
    results.replaceChildren(...people.map(person => {
      const row = node('li');
      const add = button(person.name, () => {
        selected.add(person.id);
        persist();
        search.value = '';
        renderAges();
        renderMatches();
        search.focus();
      }, 'relation-target');
      add.setAttribute('aria-label', t('addAgeCharacter', { name: person.name }));
      row.append(add);
      return row;
    }));
  }

  ages.hidden = results.hidden = true;
  search.addEventListener('input', renderMatches);
  void readCharacters().then(({ characters: people, deletedIds }) => {
    if (!modal.isConnected) return;
    characters = people.sort((a, b) => a.name.localeCompare(b.name, lang()));
    if (deletedIds.length) {
      for (const id of deletedIds) selected.delete(id);
      persist();
    }
    ready = true;
    renderAges();
    renderMatches();
  }).catch(() => {
    if (modal.isConnected) status.textContent = t('ageCharacterReadFailed');
  });
}
