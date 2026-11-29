// Dashboard: reminder banner, status summary with chart, and the documents that expire next.

import { listDocuments } from '../db.js';
import { getStatus, countByStatus, countdownText, STATUS_LABELS } from '../status.js';
import { attentionItems } from '../reminders.js';
import { formatTimestamp } from './format.js';
import { el, emptyState } from './dom.js';
import { docRow, statusBadge } from './documents.js';

const NEXT_LIMIT = 5;
const STATUS_ORDER = ['expired', 'due', 'valid', 'none'];

// The chart and its theme listener belong to the current dashboard visit only.
let activeChart = null;
let themeListener = null;

export async function render(container) {
  const hashAtStart = location.hash;
  const docs = await listDocuments();
  if (location.hash !== hashAtStart) return;

  teardown();
  const { node, canvas, counts } = buildDashboard(docs, new Date());
  container.append(node);
  if (canvas) mountChart(canvas, counts);
}

function teardown() {
  if (activeChart) {
    activeChart.destroy();
    activeChart = null;
  }
  if (themeListener) {
    window.removeEventListener('themechange', themeListener);
    themeListener = null;
  }
}

async function mountChart(canvas, counts) {
  try {
    const { createStatusChart } = await import('./status-chart.js');
    const chart = await createStatusChart(canvas, counts);
    if (!canvas.isConnected) { // The user left the dashboard while the library loaded.
      chart.destroy();
      return;
    }

    activeChart = chart;
    themeListener = () => {
      if (canvas.isConnected) activeChart?.refreshColors();
    };
    window.addEventListener('themechange', themeListener);
  } catch (error) {
    console.warn('The status chart could not load. The counts below still show every status.', error);
    canvas.closest('.chart-box')?.remove();
  }
}

function buildDashboard(docs, today) {
  const header = el('div', { class: 'page-header' },
    el('div', {},
      el('h1', { text: 'Dashboard' }),
      el('p', { class: 'meta', text: `As of ${formatTimestamp(today.getTime())}` }),
    ),
  );

  if (docs.length === 0) {
    return {
      node: el('section', { class: 'page' },
        header,
        emptyState({
          title: 'Nothing to track yet',
          text: 'Once you add documents, their status and expiry countdowns appear here.',
          action: el('a', { class: 'btn btn-primary', href: '#/add', text: 'Add a document' }),
        }),
      ),
      canvas: null,
      counts: null,
    };
  }

  const counts = countByStatus(docs, today);
  const attention = attentionItems(docs, today);

  const summary = el('dl', { class: 'summary' },
    STATUS_ORDER.map((key) =>
      el('div', { class: `summary-cell summary-${key}` },
        el('dt', { text: STATUS_LABELS[key] }),
        el('dd', { text: String(counts[key]) }),
      )),
  );

  const canvas = el('canvas', {
    role: 'img',
    'aria-label': STATUS_ORDER.map((key) => `${counts[key]} ${STATUS_LABELS[key].toLowerCase()}`).join(', '),
  });

  const overview = el('div', { class: 'status-overview' },
    summary,
    el('div', { class: 'chart-box' }, canvas),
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

  const node = el('section', { class: 'page' },
    header,
    attention.length ? attentionBanner(attention, counts) : null,
    overview,
    el('section', { class: 'panel' },
      el('div', { class: 'section-head' },
        el('h2', { text: 'Next to expire' }),
        el('a', { class: 'back-link', href: '#/documents', text: 'All documents' }),
      ),
      nextList,
    ),
  );

  return { node, canvas, counts };
}

function attentionBanner(items, counts) {
  const count = items.length;
  const headline = count === 1 ? '1 document needs attention' : `${count} documents need attention`;
  const urgent = counts.expired > 0;

  return el('section', {
    class: urgent ? 'banner banner-urgent' : 'banner',
    'aria-labelledby': 'banner-title',
  },
    el('h2', { id: 'banner-title', text: headline }),
    el('ul', { class: 'banner-list' },
      items.map(({ doc, info }) =>
        el('li', {},
          el('a', { href: `#/doc/${encodeURIComponent(doc.id)}`, text: doc.title }),
          statusBadge(info.key),
          el('span', { class: 'muted', text: countdownText(info) }),
        ))),
  );
}
