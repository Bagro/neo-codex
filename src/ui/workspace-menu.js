export function createWorkspaceMenu(node) {
  let activeMenuClose;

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
        option.setAttribute('role', item.toggle ? 'menuitemcheckbox' : item.checked !== undefined ? 'menuitemradio' : 'menuitem');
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
        if (returnTo?.isConnected) returnTo.focus({ preventScroll: true });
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

  return { popMenu, openMenuAt };
}
