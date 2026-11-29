// Dashboard: reminder banner, status summary, and the documents that expire next.

import { listDocuments } from '../db.js';
import { getStatus, countByStatus, statusLabel } from '../status.js';
import { attentionItems } from '../reminders.js';
import { formatTimestamp } from './format.js';
import { el, emptyState } from './dom.js';
import { docRow, statusBadge } from './documents.js';
import { t, tp, formatNumber } from '../i18n.js';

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
      el('h1', { text: t('dash.title') }),
      el('p', { class: 'meta', text: t('dash.asOf', { date: formatTimestamp(today.getTime()) }) }),
    ),
  );

  if (docs.length === 0) {
    return el('section', { class: 'page' },
      header,
      emptyState({
        title: t('dash.emptyTitle'),
        text: t('dash.emptyText'),
        action: el('a', { class: 'btn btn-primary', href: '#/add', text: t('dash.emptyAction') }),
      }),
    );
  }

  const counts = countByStatus(docs, today);
  const attention = attentionItems(docs, today);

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

  return el('section', { class: 'page' },
    header,
    attention.length ? attentionBanner(attention) : null,
    statusSummary(counts, docs.length),
    el('section', { class: 'panel' },
      el('div', { class: 'section-head' },
        el('h2', { text: t('dash.next') }),
        el('a', { class: 'back-link', href: '#/documents', text: t('dash.allDocs') }),
      ),
      nextList,
    ),
  );
}

// A single stacked bar, then a plain table of counts. The table is the data; the bar is only a summary of it.
function statusSummary(counts, total) {
  const label = STATUS_ORDER
    .map((key) => t('dash.countPhrase', { n: counts[key], label: statusLabel(key).toLowerCase() }))
    .join(', ');

  const bar = el('div', { class: 'stack-bar', role: 'img', 'aria-label': `${t('dash.chart')}: ${label}` },
    STATUS_ORDER
      .filter((key) => counts[key] > 0)
      .map((key) => el('span', {
        class: `stack-seg status-${key}`,
        style: `width: ${(counts[key] / total) * 100}%`,
      })));

  const table = el('table', { class: 'counts' },
    el('thead', {}, el('tr', {},
      el('th', { scope: 'col', text: t('dash.statusHeading') }),
      el('th', { scope: 'col', text: t('dash.countHeading') }),
    )),
    el('tbody', {}, STATUS_ORDER.map((key) => el('tr', {},
      el('td', {}, el('span', { class: `dot status-${key}`, 'aria-hidden': 'true' }), statusLabel(key)),
      el('td', { text: formatNumber(counts[key]) }),
    ))),
  );

  return el('section', { class: 'panel status-summary' }, bar, table);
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
