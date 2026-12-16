export function storyDateFields({ node, button, t, dateOnly = false, allowInheritedTime = false, showClear = false, dateLabel = dateOnly ? 'birthDate' : 'storyDate', moment, onChange = () => {} }) {
  const element = node('div', '', 'story-date-fields');
  const date = node('input');
  date.type = 'date';
  date.min = '0001-01-01';
  date.max = '9999-12-31';
  date.value = moment?.date || '';
  const time = node('input');
  time.type = 'time';
  time.value = moment?.time || '';
  time.disabled = !allowInheritedTime && !date.value;

  let clearBtn;
  const syncClear = () => {
    if (clearBtn) clearBtn.hidden = !date.value && !time.value;
  };
  const value = () => date.value
    ? { date: date.value, ...(!dateOnly && time.value ? { time: time.value } : {}) }
    : undefined;
  const changed = () => {
    if (!allowInheritedTime && !date.value && !date.validity.badInput) time.value = '';
    time.disabled = !allowInheritedTime && !date.value;
    syncClear();
    if (date.validity.valid && time.validity.valid) onChange(value());
  };
  function add(label, input) {
    const field = node('label', '', 'story-date-field');
    field.append(node('span', t(label), 'meta-label'), input);
    input.addEventListener('change', changed);
    element.append(field);
  }
  add(dateLabel, date);
  if (!dateOnly) add('storyTime', time);
  if (showClear && button) {
    clearBtn = button('×', () => {
      date.value = '';
      time.value = '';
      time.disabled = !allowInheritedTime;
      syncClear();
      onChange(undefined);
    }, 'story-date-clear');
    clearBtn.setAttribute('aria-label', t('clearStoryDate'));
    clearBtn.title = t('clearStoryDate');
    syncClear();
    element.append(clearBtn);
  }
  return { element, date, time, value };
}
