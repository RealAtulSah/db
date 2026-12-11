/**
 * notifications.js - Lightweight accessible toast notification system
 */
const Notifications = (() => {
  let container = null;
  const MAX_VISIBLE = 5;
  const ALLOWED_TYPES = new Set(['success', 'error', 'warning', 'info']);
  const supportsPopover = typeof HTMLElement !== 'undefined' &&
    Object.hasOwn(HTMLElement.prototype, 'popover') &&
    typeof HTMLElement.prototype.showPopover === 'function';

  function init() {
    container = document.getElementById('notifications');
    if (!container) {
      container = document.createElement('div');
      container.id = 'notifications';
      container.className = 'notifications';
      container.setAttribute('aria-live', 'polite');
      container.setAttribute('aria-atomic', 'false');
      if (supportsPopover) {
        container.setAttribute('popover', 'manual');
      }
      document.body.appendChild(container);
    }
  }

  const ICONS = {
    success: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`,
    error: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`,
    warning: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
    info: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`
  };

  function syncTopLayer() {
    if (!container || !supportsPopover) return;
    try {
      if (container.children.length > 0) {
        if (container.matches(':popover-open')) {
          container.hidePopover();
        }
        container.showPopover();
      } else if (container.matches(':popover-open')) {
        container.hidePopover();
      }
    } catch (_) {
      // Ignore if element is disconnected or browser rejects popover state
    }
  }

  function show(type, title, message, duration = 4000) {
    if (!container) init();

    const safeType = ALLOWED_TYPES.has(type) ? type : 'info';
    const iconSvg = Object.prototype.hasOwnProperty.call(ICONS, safeType) ? ICONS[safeType] : ICONS.info;

    // Evict oldest notifications if cap exceeded
    while (container.children.length >= MAX_VISIBLE) {
      const oldest = container.firstElementChild;
      if (!oldest) break;
      oldest.remove();
    }

    const el = document.createElement('div');
    el.className = `notification notification--${safeType}`;
    el.setAttribute('role', safeType === 'error' ? 'alert' : 'status');

    const iconWrap = document.createElement('div');
    iconWrap.className = 'notification__icon';
    iconWrap.innerHTML = iconSvg;

    const contentWrap = document.createElement('div');
    contentWrap.className = 'notification__content';

    const titleEl = document.createElement('div');
    titleEl.className = 'notification__title';
    titleEl.textContent = title != null ? String(title) : '';
    contentWrap.appendChild(titleEl);

    if (message !== undefined && message !== null && message !== '') {
      const msgEl = document.createElement('div');
      msgEl.className = 'notification__message';
      msgEl.textContent = String(message);
      contentWrap.appendChild(msgEl);
    }

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'notification__close';
    closeBtn.setAttribute('aria-label', 'Dismiss notification');
    closeBtn.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
    closeBtn.addEventListener('click', () => dismiss(el));

    el.appendChild(iconWrap);
    el.appendChild(contentWrap);
    el.appendChild(closeBtn);
    container.appendChild(el);
    syncTopLayer();

    let timerId = null;
    const scheduleDismiss = () => {
      if (duration > 0) {
        clearTimeout(timerId);
        timerId = setTimeout(() => dismiss(el), duration);
      }
    };

    if (duration > 0) {
      scheduleDismiss();
      el.addEventListener('mouseenter', () => clearTimeout(timerId));
      el.addEventListener('mouseleave', scheduleDismiss);
      el.addEventListener('focusin', () => clearTimeout(timerId));
      el.addEventListener('focusout', scheduleDismiss);
    }

    return el;
  }

  function dismiss(el) {
    if (!el || !el.parentNode) return;
    el.classList.add('notification--exit');
    setTimeout(() => {
      if (el.parentNode) {
        el.remove();
        syncTopLayer();
      }
    }, 200);
  }

  return {
    init,
    syncTopLayer,
    show,
    dismiss,
    success: (title, msg, dur) => show('success', title, msg, dur),
    error:   (title, msg, dur) => show('error', title, msg, dur || 6000),
    warning: (title, msg, dur) => show('warning', title, msg, dur || 5000),
    info:    (title, msg, dur) => show('info', title, msg, dur),
  };
})();
