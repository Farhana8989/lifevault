// Document list: search, category filter, sort, and one row per document.

import { listDocuments, CATEGORY_KEYS } from '../db.js';
import { getStatus, countdownText, sortByExpiry, statusLabel } from '../status.js';
import { categoryLabel, formatDate } from './format.js';
import { el, emptyState } from './dom.js';
import { t } from '../i18n.js';

const SORT_KEYS = ['expiry', 'title', 'updated'];

export async function render(container) {
  const hashAtStart = location.hash;
  const docs = await listDocuments();
  if (location.hash !== hashAtStart) return;

  container.append(buildPage(docs, new Date()));
}

function buildPage(docs, today) {
  const header = el('div', { class: 'page-header' },
    el('div', {},
      el('h1', { text: t('docs.title') }),
      el('p', { class: 'meta', text: docs.length ? t('docs.stored', { n: docs.length }) : t('docs.none') }),
    ),
    el('div', { class: 'btn-row' },
      el('a', { class: 'btn btn-primary', href: '#/add', text: t('docs.add') }),
    ),
  );

  if (docs.length === 0) {
    return el('section', { class: 'page' },
      header,
      emptyState({
        title: t('docs.emptyTitle'),
        text: t('docs.emptyText'),
        action: el('a', { class: 'btn btn-primary', href: '#/add', text: t('docs.emptyAction') }),
      }),
    );
  }

  const state = { query: '', category: '', sort: 'expiry' };
  const list = el('ul', { class: 'doc-list' });
  const resultCount = el('p', { class: 'muted small', 'aria-live': 'polite' });
  const noMatch = el('p', { class: 'muted', hidden: true, text: t('docs.noMatch') });

  const update = () => {
    const shown = applyFilters(docs, state, today);
    list.replaceChildren(...shown.map((doc) => docRow(doc, today)));
    resultCount.textContent = t('docs.shown', { shown: shown.length, total: docs.length });
    noMatch.hidden = shown.length > 0;
  };

  const search = el('input', {
    id: 'search', type: 'search', autocomplete: 'off', placeholder: t('docs.searchPlaceholder'),
    on: { input: (event) => { state.query = event.target.value; update(); } },
  });

  const category = el('select', {
    id: 'category-filter',
    on: { change: (event) => { state.category = event.target.value; update(); } },
  },
    el('option', { value: '', text: t('docs.allCategories') }),
    CATEGORY_KEYS.map((key) => el('option', { value: key, text: categoryLabel(key) })),
  );

  const sort = el('select', {
    id: 'sort',
    on: { change: (event) => { state.sort = event.target.value; update(); } },
  },
    SORT_KEYS.map((key) => el('option', { value: key, text: t(`docs.sort.${key}`) })),
  );

  const toolbar = el('div', { class: 'toolbar' },
    field('search', t('docs.search'), search),
    field('category-filter', t('docs.category'), category),
    field('sort', t('docs.sortBy'), sort),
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
// compact: title, issuer and countdown only (used on the dashboard). The full row adds the status badge and date.
export function docRow(doc, today = new Date(), { compact = false } = {}) {
  const info = getStatus(doc, today);
  const meta = [categoryLabel(doc.category), doc.issuer].filter(Boolean).join(' · ');

  return el('li', { class: 'doc-item' },
    el('a', { class: 'doc-row', href: `#/doc/${encodeURIComponent(doc.id)}` },
      el('div', { class: 'doc-main' },
        el('span', { class: 'doc-title', text: doc.title }),
        el('span', { class: 'doc-meta', text: meta }),
      ),
      compact
        ? el('div', { class: 'doc-status' },
          el('span', { class: 'doc-countdown', text: countdownText(info) }))
        : el('div', { class: 'doc-status' },
          statusBadge(info.key),
          el('span', { class: 'doc-countdown', text: countdownText(info) }),
          doc.expiryDate ? el('span', { class: 'doc-meta', text: formatDate(doc.expiryDate) }) : null,
        ),
    ),
  );
}

export function statusBadge(key) {
  return el('span', { class: `badge badge-${key}`, text: statusLabel(key) });
}

function applyFilters(docs, { query, category, sort }, today) {
  const needle = query.trim().toLowerCase();

  let shown = docs.filter((doc) => {
    if (category && doc.category !== category) return false;
    if (!needle) return true;
    return [doc.title, doc.issuer, categoryLabel(doc.category)]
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
