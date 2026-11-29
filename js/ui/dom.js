// Small DOM helpers for building views without innerHTML, so stored text is never parsed as markup.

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

export function renderNotFound(container) {
  container.append(
    el('section', { class: 'card placeholder' },
      el('h1', { text: 'Document not found' }),
      el('p', { class: 'muted', text: 'It may have been deleted.' }),
      el('a', { class: 'btn btn-secondary', href: '#/documents', text: 'Back to documents' }),
    ),
  );
}
