let dialogId = 0;

export function openWorkspaceModal(node, title, { onClose = () => {}, fallbackFocus, canClose = () => true } = {}) {
  const returnTo = document.activeElement;
  const backdrop = node('div', '', 'modal-backdrop');
  const modal = node('div', '', 'codex-modal');
  const heading = node('h2', title);
  heading.id = 'workspace-dialog-title-' + ++dialogId;
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', heading.id);
  modal.tabIndex = -1;
  modal.append(heading);
  backdrop.append(modal);

  const background = [...document.body.children].filter(element => !element.inert);
  for (const element of background) element.inert = true;
  document.body.append(backdrop);

  function close(result = false) {
    if (!backdrop.isConnected || backdrop.inert || !canClose()) return;
    backdrop.remove();
    for (const element of background) element.inert = false;
    const focusTarget = returnTo?.isConnected ? returnTo : document.getElementById(returnTo?.id || '');
    focusTarget?.focus({ preventScroll: true });
    if (focusTarget === document.body || document.activeElement !== focusTarget) {
      fallbackFocus?.()?.focus({ preventScroll: true });
    }
    onClose(result);
  }

  backdrop.addEventListener('mousedown', event => {
    if (event.target === backdrop) close();
  });
  modal.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === 'Tab') {
      const controls = [...modal.querySelectorAll('button, input, select, textarea, summary, [tabindex]')]
        .filter(control => !control.disabled && control.tabIndex >= 0 && control.getClientRects().length);
      const index = controls.indexOf(document.activeElement);
      const atEnd = event.shiftKey ? index <= 0 : index < 0 || index === controls.length - 1;
      if (atEnd || !controls.length) {
        event.preventDefault();
        const next = event.shiftKey ? controls.at(-1) : controls[0];
        (next || modal).focus();
      }
    }
  });
  modal.focus({ preventScroll: true });
  return { modal, heading, close };
}

export function confirmWorkspaceModal({ node, button, t, title, message, confirmLabel,
  danger = false, secondaryLabel, cancelLabel = t('cancel'), detail }) {
  return new Promise(resolve => {
    const { modal, close } = openWorkspaceModal(node, title, { onClose: resolve });
    const body = node('p', message);
    body.id = modal.getAttribute('aria-labelledby') + '-detail';
    modal.setAttribute('aria-describedby', body.id);
    modal.append(body);
    if (detail) modal.append(detail);

    const actions = node('div', '', 'codex-modal-actions');
    const cancelBtn = button(cancelLabel, () => close(false), 'btn-quiet');
    const confirmBtn = button(confirmLabel, () => close(true), danger ? 'btn-danger' : 'btn-gold compact');
    actions.append(cancelBtn);
    if (secondaryLabel) actions.append(button(secondaryLabel, () => close('secondary'), 'btn-quiet'));
    actions.append(confirmBtn);
    modal.append(actions);
    (danger ? cancelBtn : confirmBtn).focus();
  });
}
