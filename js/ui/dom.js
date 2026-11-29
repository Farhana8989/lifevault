// Small DOM helpers for building views without innerHTML, so stored text is never parsed as markup.

import { t } from '../i18n.js';

// el('button', { class: 'btn', text: 'Save', on: { click: handler } }, child, 'text')
// Props: class, text (textContent), on (event map), any other key becomes an attribute.
// false, null and undefined props are skipped; true becomes a bare attribute.
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') {
      node.className = value;
    } else if (key === 'text') {
      node.textContent = value;
    } else if (key === 'on') {
      for (const [type, handler] of Object.entries(value)) node.addEventListener(type, handler);
    } else {
      node.setAttribute(key, value === true ? '' : String(value));
    }
  }
  for (const child of children.flat()) {
    if (child !== null && child !== undefined && child !== false) node.append(child);
  }
  return node;
}

// A heading, a line of explanation and an optional action, used when a list has nothing to show.
export function emptyState({ title, text, action = null }) {
  return el('section', { class: 'empty-state' },
    el('h2', { text: title }),
    el('p', { class: 'muted', text }),
    action,
  );
}

export function renderNotFound(container) {
  container.append(
    el('section', { class: 'card placeholder' },
      el('h1', { text: t('common.notFoundTitle') }),
      el('p', { class: 'muted', text: t('common.notFoundText') }),
      el('a', { class: 'btn btn-secondary', href: '#/documents', text: t('common.backDocs') }),
    ),
  );
}
