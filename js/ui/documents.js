// Document list: search, category filter, sort, and one row per document.

import { listDocuments, CATEGORY_KEYS } from '../db.js';
import { getStatus, countdownText, sortByExpiry, STATUS_LABELS } from '../status.js';
import { CATEGORY_LABELS, formatDate } from './format.js';
import { el, emptyState } from './dom.js';

const SORT_OPTIONS = [
  ['expiry', 'Expiry date, soonest first'],
  ['title', 'Title, A to Z'],
  ['updated', 'Recently updated'],
];

export async function render(container) {
  const hashAtStart = location.hash;
  const docs = await listDocuments();
  if (location.hash !== hashAtStart) return;

  container.append(buildPage(docs, new Date()));
}

function buildPage(docs, today) {
  const header = el('div', { class: 'page-header' },
    el('div', {},
      el('h1', { text: 'Documents' }),
      el('p', { class: 'meta', text: docs.length ? `${docs.length} stored on this device` : 'Nothing stored yet' }),
    ),
    el('div', { class: 'btn-row' },
      el('a', { class: 'btn btn-primary', href: '#/add', text: 'Add document' }),
    ),
  );

  if (docs.length === 0) {
    return el('section', { class: 'page' },
      header,
      emptyState({
        title: 'No documents yet',
        text: 'Add a passport, national ID, driving licence, insurance policy or bill to start tracking expiry dates.',
        action: el('a', { class: 'btn btn-primary', href: '#/add', text: 'Add your first document' }),
      }),
    );
  }

  const state = { query: '', category: '', sort: 'expiry' };
  const list = el('ul', { class: 'doc-list' });
  const resultCount = el('p', { class: 'muted small', 'aria-live': 'polite' });
  const noMatch = el('p', { class: 'muted', hidden: true, text: 'No documents match these filters.' });

  const update = () => {
    const shown = applyFilters(docs, state, today);
    list.replaceChildren(...shown.map((doc) => docRow(doc, today)));
    resultCount.textContent = `${shown.length} of ${docs.length} documents`;
    noMatch.hidden = shown.length > 0;
  };

  const search = el('input', {
    id: 'search', type: 'search', autocomplete: 'off', placeholder: 'Title, issuer or category',
    on: { input: (event) => { state.query = event.target.value; update(); } },
  });

  const category = el('select', {
    id: 'category-filter',
    on: { change: (event) => { state.category = event.target.value; update(); } },
  },
    el('option', { value: '', text: 'All categories' }),
    CATEGORY_KEYS.map((key) => el('option', { value: key, text: CATEGORY_LABELS[key] })),
  );

  const sort = el('select', {
    id: 'sort',
    on: { change: (event) => { state.sort = event.target.value; update(); } },
  },
    SORT_OPTIONS.map(([value, text]) => el('option', { value, text })),
  );

  const toolbar = el('div', { class: 'toolbar' },
    field('search', 'Search', search),
    field('category-filter', 'Category', category),
    field('sort', 'Sort by', sort),
  );

  update();

  return el('section', { class: 'page' },
    header,
    toolbar,
    el('div', { class: 'list-meta' }, resultCount),
    noMatch,
    list,
  );
}

// Exported so the dashboard uses the same row.
export function docRow(doc, today = new Date()) {
  const info = getStatus(doc, today);
  const meta = [CATEGORY_LABELS[doc.category], doc.issuer].filter(Boolean).join(' · ');

  return el('li', { class: 'doc-item' },
    el('a', { class: 'doc-row', href: `#/doc/${encodeURIComponent(doc.id)}` },
      el('div', { class: 'doc-main' },
        el('span', { class: 'doc-title', text: doc.title }),
        el('span', { class: 'doc-meta', text: meta }),
      ),
      el('div', { class: 'doc-status' },
        statusBadge(info.key),
        el('span', { class: 'doc-countdown', text: countdownText(info) }),
        doc.expiryDate ? el('span', { class: 'doc-meta', text: formatDate(doc.expiryDate) }) : null,
      ),
    ),
  );
}

export function statusBadge(key) {
  return el('span', { class: `badge badge-${key}`, text: STATUS_LABELS[key] });
}

function applyFilters(docs, { query, category, sort }, today) {
  const needle = query.trim().toLowerCase();

  let shown = docs.filter((doc) => {
    if (category && doc.category !== category) return false;
    if (!needle) return true;
    return [doc.title, doc.issuer, CATEGORY_LABELS[doc.category]]
      .some((text) => (text ?? '').toLowerCase().includes(needle));
  });

  if (sort === 'title') {
    shown = shown.sort((a, b) => a.title.localeCompare(b.title));
  } else if (sort === 'updated') {
    shown = shown.sort((a, b) => b.updatedAt - a.updatedAt);
  } else {
    shown = sortByExpiry(shown, today);
  }
  return shown;
}

function field(id, labelText, control) {
  return el('div', { class: 'field' },
    el('label', { for: id, text: labelText }),
    control,
  );
}
