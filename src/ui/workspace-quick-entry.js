import { storyDateFields } from './story-date-fields.js';

export function createTimelineQuickEntry({
  node, button, t, confirmModal, redraw, saveTimelineEvent, selected, undatedOpen, showUndated
}) {
  let quick;
  let quickFocus;

  function hasUnsaved() {
    if (!quick) return false;
    if (quick.saving) return true;
    if (quick.pending) return quick.pending.stage === 'membership';
    return Boolean(quick.title.trim() || quick.time || quick.date !== quick.retainedDate || quick.partialDate);
  }

  async function confirmLeave() {
    if (quick?.saving) return false;
    if (hasUnsaved()) {
      const membership = quick.pending?.stage === 'membership';
      const answer = await confirmModal({
        title: t('confirmDiscard'),
        message: t(membership ? 'timelineLeaveUnlinked' : 'confirmDiscardDetail'),
        confirmLabel: t(membership ? 'timelineLeave' : 'discard'),
        danger: true
      });
      if (!answer) return false;
    }
    quick = undefined;
    return true;
  }

  async function toggle() {
    if (quick) {
      if (!(await confirmLeave())) return;
      quickFocus = 'quick-event-toggle';
    } else {
      quick = { title: '', date: '', retainedDate: '', time: '', saving: false };
      quickFocus = 'quick-event-title';
    }
    redraw();
  }

  function complete(moment, lastAdded) {
    const date = moment?.date || '';
    quick = { title: '', time: '', date, retainedDate: date, saving: false, lastAdded };
    quickFocus = 'quick-event-title';
  }

  function draw({ dated, undated, resetFilters }) {
    if (!quick) return undefined;
    const box = node('section', '', 'timeline-quick-entry');
    const form = node('form', '', 'timeline-quick-form');
    const row = node('div', '', 'timeline-quick-main');
    const titleInput = node('input', '', 'timeline-quick-title');
    titleInput.type = 'text';
    titleInput.maxLength = 512;
    titleInput.value = quick.title;
    titleInput.placeholder = t('eventNamePlaceholder');
    titleInput.setAttribute('aria-label', t('eventNamePlaceholder'));
    titleInput.dataset.storyFocus = 'quick-event-title';
    titleInput.disabled = Boolean(quick.saving || quick.pending);

    const dateFields = storyDateFields({
      node,
      button,
      t,
      showClear: true,
      moment: quick.date ? { date: quick.date, ...(quick.time ? { time: quick.time } : {}) } : undefined,
      onChange: syncQuick
    });
    dateFields.date.dataset.storyFocus = 'quick-event-date';
    dateFields.time.dataset.storyFocus = 'quick-event-time';
    if (quick.saving || quick.pending) {
      dateFields.date.disabled = true;
      dateFields.time.disabled = true;
      dateFields.element.querySelector('.story-date-clear').disabled = true;
    }

    const addBtn = button(t('add'), () => {}, 'btn-gold compact timeline-quick-submit');
    addBtn.type = 'submit';
    addBtn.dataset.storyFocus = 'quick-event-add';
    const closeBtn = button('×', () => { void toggle(); }, 'timeline-row-menu-btn timeline-quick-close');
    closeBtn.setAttribute('aria-label', t('close'));
    closeBtn.title = t('close');
    closeBtn.disabled = quick.saving;

    function syncQuick() {
      if (!quick) return;
      quick.title = titleInput.value;
      quick.date = dateFields.date.value;
      quick.time = dateFields.time.value;
      quick.partialDate = dateFields.date.validity.badInput || dateFields.time.validity.badInput;
      if (quick.title.trim()) quick.lastAdded = null;
      quick.error = null;
      syncButtons();
    }
    function syncButtons() {
      addBtn.disabled = Boolean(
        !quick || quick.saving || quick.pending || !titleInput.value.trim() ||
        !dateFields.date.validity.valid || !dateFields.time.validity.valid
      );
    }
    titleInput.addEventListener('input', syncQuick);
    dateFields.date.addEventListener('input', syncQuick);
    dateFields.time.addEventListener('input', syncQuick);
    syncButtons();

    async function submit(retrying = false) {
      if (!quick || quick.saving || retrying !== Boolean(quick.pending)) return;
      if (!retrying && addBtn.disabled) return;
      const attempt = quick.pending || {
        timelineId: selected(),
        name: titleInput.value.trim(),
        moment: dateFields.value()
      };
      quick.saving = true;
      quick.error = null;
      for (const control of box.querySelectorAll('input, button')) control.disabled = true;
      try {
        const { id } = await saveTimelineEvent(attempt);
        complete(attempt.moment, { id, name: attempt.name });
      } catch (problem) {
        quick.saving = false;
        quick.lastAdded = null;
        if (problem.eventId) {
          quick.pending = { ...attempt, eventId: problem.eventId, stage: problem.stage };
          quickFocus = 'quick-event-retry';
        } else {
          quick.error = problem.message || 'unreadable';
          quickFocus = 'quick-event-title';
        }
      }
      redraw();
    }

    form.addEventListener('submit', event => {
      event.preventDefault();
      void submit();
    });
    form.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        void toggle();
      } else if (event.key === 'Enter' && [titleInput, dateFields.date, dateFields.time].includes(event.target)) {
        event.preventDefault();
        void submit();
      }
    });
    row.append(titleInput, dateFields.element, addBtn, closeBtn);
    form.append(row);
    box.append(form);

    if (quick.pending) {
      const feedback = node('div', '', 'timeline-quick-feedback is-error');
      feedback.setAttribute('role', 'alert');
      const membership = quick.pending.stage === 'membership';
      const retryBtn = button(t(membership ? 'timelineRetryAssociation' : 'retryRefresh'), () => {
        void submit(true);
      }, 'section-action');
      retryBtn.dataset.storyFocus = 'quick-event-retry';
      retryBtn.disabled = quick.saving;
      const leaveBtn = button(t(membership ? 'timelineLeave' : 'dismiss'), () => {
        complete(quick.pending.moment);
        redraw();
      }, 'section-action');
      leaveBtn.disabled = quick.saving;
      feedback.append(node('span', t(membership ? 'timelineAssociationFailed' : 'timelineQuickReloadFailed')),
        retryBtn, leaveBtn);
      box.append(feedback);
    } else if (quick.error) {
      const feedback = node('div', '', 'timeline-quick-feedback is-error');
      feedback.setAttribute('role', 'alert');
      feedback.append(node('span', t(quick.error)));
      box.append(feedback);
    } else if (quick.lastAdded) {
      const added = quick.lastAdded;
      const inDated = dated.some(item => item.entity?.id === added.id);
      const inUndated = undated.some(item => item.entity?.id === added.id);
      const feedback = node('div', '', 'timeline-quick-feedback is-status');
      feedback.setAttribute('role', 'status');
      feedback.setAttribute('aria-live', 'polite');
      if (!inDated && !inUndated) {
        feedback.append(
          node('span', t('timelineQuickAddedHidden', { name: added.name })),
          button(t('resetTimelineFilters'), () => {
            quickFocus = 'quick-event-title';
            resetFilters();
          }, 'section-action')
        );
      } else if (inUndated && !undatedOpen()) {
        feedback.append(
          node('span', t('timelineQuickAddedUndated', { name: added.name })),
          button(t('timelineShowUndated'), () => {
            quickFocus = 'quick-event-title';
            showUndated();
          }, 'section-action')
        );
      } else {
        feedback.append(node('span', t(inUndated ? 'timelineQuickAddedUndated' : 'timelineQuickAdded', { name: added.name })));
      }
      box.append(feedback);
    }
    return box;
  }

  return {
    isOpen: () => Boolean(quick),
    awaitingReload: () => quick?.pending?.stage === 'reload',
    toggle, hasUnsaved, confirmLeave, draw,
    reset() { quick = quickFocus = undefined; },
    takeFocus() {
      const focus = quickFocus;
      quickFocus = undefined;
      return focus;
    }
  };
}
