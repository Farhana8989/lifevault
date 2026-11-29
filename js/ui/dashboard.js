// Dashboard: reminder banner, one status block (chart and legend), and the documents that expire next.

import { listDocuments } from '../db.js';
import { getStatus, countByStatus, statusLabel } from '../status.js';
import { attentionItems } from '../reminders.js';
import { formatTimestamp } from './format.js';
import { el, emptyState } from './dom.js';
import { docRow, statusBadge } from './documents.js';
import { t, tp } from '../i18n.js';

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
    console.warn('The status chart could not load. The legend below still shows every status.', error);
    canvas.closest('.chart-box')?.remove();
  }
}

function buildDashboard(docs, today) {
  const header = el('div', { class: 'page-header' },
    el('div', {},
      el('h1', { text: t('dash.title') }),
      el('p', { class: 'meta', text: t('dash.asOf', { date: formatTimestamp(today.getTime()) }) }),
    ),
  );

  if (docs.length === 0) {
    return {
      node: el('section', { class: 'page' },
        header,
        emptyState({
          title: t('dash.emptyTitle'),
          text: t('dash.emptyText'),
          action: el('a', { class: 'btn btn-primary', href: '#/add', text: t('dash.emptyAction') }),
        }),
      ),
      canvas: null,
      counts: null,
    };
  }

  const counts = countByStatus(docs, today);
  const attention = attentionItems(docs, today);

  const canvas = el('canvas', {
    role: 'img',
    'aria-label': t('dash.chart') + ': ' + STATUS_ORDER
      .map((key) => t('dash.countPhrase', { n: counts[key], label: statusLabel(key).toLowerCase() }))
      .join(', '),
  });

  const legend = el('ul', { class: 'legend' }, STATUS_ORDER.map((key) =>
    el('li', {},
      el('span', { class: 'legend-name' },
        el('span', { class: `legend-dot status-${key}`, 'aria-hidden': 'true' }),
        statusLabel(key),
      ),
      el('span', { class: 'legend-count', text: String(counts[key]) }),
    )));

  const statusBlock = el('section', { class: 'status-block' },
    el('div', { class: 'chart-box' }, canvas),
    legend,
  );

  // Documents with an expiry date, soonest first. Expired documents lead.
  const dated = docs
    .map((doc) => ({ doc, info: getStatus(doc, today) }))
    .filter(({ info }) => info.daysLeft !== null)
    .sort((a, b) => a.info.daysLeft - b.info.daysLeft)
    .slice(0, NEXT_LIMIT)
    .map(({ doc }) => doc);

  const nextList = dated.length
    ? el('ul', { class: 'doc-list' }, dated.map((doc) => docRow(doc, today, { compact: true })))
    : el('p', { class: 'muted', text: t('dash.noExpiry') });

  const node = el('section', { class: 'page' },
    header,
    attention.length ? attentionBanner(attention) : null,
    statusBlock,
    el('section', { class: 'panel' },
      el('div', { class: 'section-head' },
        el('h2', { text: t('dash.next') }),
        el('a', { class: 'back-link', href: '#/documents', text: t('dash.allDocs') }),
      ),
      nextList,
    ),
  );

  return { node, canvas, counts };
}

function attentionBanner(items) {
  return el('section', { class: 'banner', 'aria-labelledby': 'banner-title' },
    el('h2', { id: 'banner-title', text: tp('dash.attention', items.length) }),
    el('ul', { class: 'banner-list' },
      items.map(({ doc, info }) =>
        el('li', {},
          el('a', { href: `#/doc/${encodeURIComponent(doc.id)}`, text: doc.title }),
          statusBadge(info.key),
        ))),
  );
}
