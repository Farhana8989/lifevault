// Dashboard: status summary and the documents that expire next.

import { listDocuments } from '../db.js';
import { getStatus, countByStatus, STATUS_LABELS } from '../status.js';
import { formatTimestamp } from './format.js';
import { el, emptyState } from './dom.js';
import { docRow } from './documents.js';

const NEXT_LIMIT = 5;
const STATUS_ORDER = ['expired', 'due', 'valid', 'none'];

export async function render(container) {
  const hashAtStart = location.hash;
  const docs = await listDocuments();
  if (location.hash !== hashAtStart) return;

  container.append(buildDashboard(docs, new Date()));
}

function buildDashboard(docs, today) {
  const header = el('div', { class: 'page-header' },
    el('div', {},
      el('h1', { text: 'Dashboard' }),
      el('p', { class: 'meta', text: `As of ${formatTimestamp(today.getTime())}` }),
    ),
  );

  if (docs.length === 0) {
    return el('section', { class: 'page' },
      header,
      emptyState({
        title: 'Nothing to track yet',
        text: 'Once you add documents, their status and expiry countdowns appear here.',
        action: el('a', { class: 'btn btn-primary', href: '#/add', text: 'Add a document' }),
      }),
    );
  }

  const counts = countByStatus(docs, today);
  const total = docs.length;

  const summary = el('dl', { class: 'summary' },
    STATUS_ORDER.map((key) =>
      el('div', { class: `summary-cell summary-${key}` },
        el('dt', { text: STATUS_LABELS[key] }),
        el('dd', { text: String(counts[key]) }),
      )),
  );

  const bar = el('div', {
    class: 'status-bar',
    role: 'img',
    'aria-label': STATUS_ORDER.map((key) => `${counts[key]} ${STATUS_LABELS[key].toLowerCase()}`).join(', '),
  },
    STATUS_ORDER.filter((key) => counts[key] > 0).map((key) =>
      el('span', { class: `status-seg status-${key}`, style: `width: ${(counts[key] / total) * 100}%` })),
  );

  // Documents with an expiry date, soonest first. Expired documents lead.
  const dated = docs
    .map((doc) => ({ doc, info: getStatus(doc, today) }))
    .filter(({ info }) => info.daysLeft !== null)
    .sort((a, b) => a.info.daysLeft - b.info.daysLeft)
    .slice(0, NEXT_LIMIT)
    .map(({ doc }) => doc);

  const nextList = dated.length
    ? el('ul', { class: 'doc-list' }, dated.map((doc) => docRow(doc, today)))
    : el('p', { class: 'muted', text: 'None of your documents have an expiry date.' });

  return el('section', { class: 'page' },
    header,
    summary,
    bar,
    el('section', { class: 'panel' },
      el('div', { class: 'section-head' },
        el('h2', { text: 'Next to expire' }),
        el('a', { class: 'back-link', href: '#/documents', text: 'All documents' }),
      ),
      nextList,
    ),
  );
}
