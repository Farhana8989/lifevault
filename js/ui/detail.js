// Single document view: details, masked number, reminders, notes, attachments, calendar and delete.

import { getDocument, deleteDocument, listFiles, removeFile } from '../db.js';
import { categoryLabel, formatDate, formatTimestamp, maskNumber, reminderSummary } from './format.js';
import { el, renderNotFound } from './dom.js';
import { buildIcs } from '../reminders.js';
import { attachFile, formatBytes, ACCEPT } from '../files.js';
import { t } from '../i18n.js';

export async function render(container, params = {}) {
  const hashAtStart = location.hash;
  const doc = await getDocument(params.id);
  if (location.hash !== hashAtStart) return;

  if (!doc) {
    renderNotFound(container);
    return;
  }
  const node = buildDetail(doc);
  container.append(node);
  await renderAttachments(node.querySelector('.file-area'), doc.id);
}

function buildDetail(doc) {
  const meta = [categoryLabel(doc.category), doc.issuer].filter(Boolean).join(' · ');
  const editHref = `#/edit/${encodeURIComponent(doc.id)}`;

  return el('section', { class: 'page' },
    el('div', { class: 'page-header' },
      el('div', {},
        el('a', { class: 'back-link', href: '#/documents', text: t('detail.backDocs') }),
        el('h1', { text: doc.title }),
        el('p', { class: 'meta', text: meta }),
      ),
      el('div', { class: 'btn-row' },
        doc.expiryDate
          ? el('button', { type: 'button', class: 'btn btn-secondary', text: t('detail.calendar'), on: { click: () => downloadIcs(doc) } })
          : null,
        el('a', { class: 'btn btn-secondary', href: editHref, text: t('detail.edit') }),
      ),
    ),

    el('section', { class: 'panel' },
      el('h2', { text: t('detail.details') }),
      el('dl', { class: 'facts' },
        fact(t('detail.factCategory'), categoryLabel(doc.category)),
        fact(t('detail.factNumber'), numberValue(doc.number)),
        fact(t('detail.factIssuer'), doc.issuer || '—'),
        fact(t('detail.factIssueDate'), doc.issueDate ? formatDate(doc.issueDate) : '—'),
        fact(t('detail.factExpiry'), doc.expiryDate ? formatDate(doc.expiryDate) : t('detail.noExpiryValue')),
      ),
    ),

    el('section', { class: 'panel' },
      el('h2', { text: t('detail.reminders') }),
      el('p', { text: reminderText(doc) }),
    ),

    doc.notes
      ? el('section', { class: 'panel' },
        el('h2', { text: t('detail.notes') }),
        el('p', { class: 'pre-wrap', text: doc.notes }),
      )
      : null,

    el('section', { class: 'panel' },
      el('h2', { text: t('detail.attachments') }),
      el('p', { class: 'field-hint', text: t('detail.attachHint') }),
      el('div', { class: 'file-area' }),
      uploader(doc.id),
    ),

    el('section', { class: 'panel' },
      el('h2', { text: t('detail.deleteTitle') }),
      el('p', { class: 'muted', text: t('detail.deleteHint') }),
      deleteControl(doc),
    ),

    el('p', { class: 'muted small', text: t('detail.updated', { date: formatTimestamp(doc.updatedAt) }) }),
  );
}

// Downloads a calendar file. The phone's calendar then alerts even when the app is closed.
function downloadIcs(doc) {
  const blob = new Blob([buildIcs(doc)], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const slug = doc.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'document';
  const link = el('a', { href: url, download: `${slug}-expiry.ics`, hidden: true });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function fact(label, value) {
  const detail = value instanceof Node ? value : String(value);
  return el('div', {},
    el('dt', { text: label }),
    el('dd', {}, detail),
  );
}

// The number is masked until the user asks to see it.
function numberValue(number) {
  if (!number) return '—';

  const shown = el('span', { class: 'mono', text: maskNumber(number) });
  const toggle = el('button', { type: 'button', class: 'link-btn', 'aria-pressed': 'false', text: t('detail.show') });
  toggle.addEventListener('click', () => {
    const revealed = toggle.getAttribute('aria-pressed') === 'true';
    toggle.setAttribute('aria-pressed', String(!revealed));
    toggle.textContent = revealed ? t('detail.show') : t('detail.hide');
    shown.textContent = revealed ? maskNumber(number) : number;
  });

  return el('span', { class: 'row-inline' }, shown, toggle);
}

function reminderText(doc) {
  if (!doc.expiryDate) return t('detail.noReminders');
  if (doc.reminderDays.length === 0) return t('detail.reminderNone');
  return t('detail.remindBefore', { days: reminderSummary(doc.reminderDays) });
}

// Delete asks for a second click, so a stray tap cannot remove a document.
function deleteControl(doc) {
  const slot = el('div', {});

  const showButton = () => {
    slot.replaceChildren(
      el('button', { type: 'button', class: 'btn btn-danger', text: t('detail.deleteBtn'), on: { click: showConfirm } }),
    );
  };

  const showConfirm = () => {
    const confirmButton = el('button', {
      type: 'button', class: 'btn btn-danger', text: t('detail.deleteConfirm'),
      on: {
        click: async () => {
          confirmButton.disabled = true;
          await deleteDocument(doc.id);
          location.hash = '#/documents';
        },
      },
    });
    const cancelButton = el('button', { type: 'button', class: 'btn btn-secondary', text: t('detail.cancel'), on: { click: showButton } });

    slot.replaceChildren(
      el('div', { class: 'confirm', role: 'group', 'aria-label': t('detail.confirmLabel') },
        el('p', { text: t('detail.deleteQ', { title: doc.title }) }),
        el('div', { class: 'btn-row' }, confirmButton, cancelButton),
      ),
    );
    cancelButton.focus();
  };

  showButton();
  return slot;
}

// --- Attachments -----------------------------------------------------------

// Object URLs stay alive while previews or downloads may use them, then get released.
const liveUrls = new Set();

function makeUrl(blob) {
  const url = URL.createObjectURL(blob);
  liveUrls.add(url);
  return url;
}

function releaseUrl(url, delay = 0) {
  setTimeout(() => {
    URL.revokeObjectURL(url);
    liveUrls.delete(url);
  }, delay);
}

function releaseAllUrls() {
  for (const url of liveUrls) URL.revokeObjectURL(url);
  liveUrls.clear();
}

async function renderAttachments(area, docId) {
  releaseAllUrls();
  const files = await listFiles(docId);
  if (!area.isConnected) return;

  area.replaceChildren();
  if (files.length === 0) {
    area.append(el('p', { class: 'muted', text: t('detail.noFiles') }));
    return;
  }
  area.append(el('ul', { class: 'file-list' }, files.map((file) => fileRow(file, area, docId))));
}

function fileRow(file, area, docId) {
  const isPdf = file.mimeType === 'application/pdf';
  const preview = el('div', { class: 'file-preview' });
  preview.hidden = true;

  const openOrView = el('button', { type: 'button', class: 'link-btn', text: isPdf ? t('detail.open') : t('detail.view') });
  openOrView.addEventListener('click', () => {
    if (isPdf) {
      const url = makeUrl(file.blob);
      window.open(url, '_blank', 'noopener');
      releaseUrl(url, 60000);
      return;
    }
    // Photos open inline. Clicking again hides the preview.
    if (preview.hidden) {
      if (!preview.firstChild) {
        const url = makeUrl(file.blob);
        preview.append(el('img', { src: url, alt: file.name, class: 'file-image' }));
      }
      preview.hidden = false;
      openOrView.textContent = t('detail.hide');
    } else {
      preview.hidden = true;
      openOrView.textContent = t('detail.view');
    }
  });

  const download = el('button', { type: 'button', class: 'link-btn', text: t('detail.download') });
  download.addEventListener('click', () => {
    const url = makeUrl(file.blob);
    const link = el('a', { href: url, download: file.name, hidden: true });
    document.body.append(link);
    link.click();
    link.remove();
    releaseUrl(url, 1000);
  });

  const removeArea = el('span', { class: 'row-inline' });
  const showRemove = () => {
    const remove = el('button', { type: 'button', class: 'link-btn', text: t('detail.remove') });
    remove.addEventListener('click', showConfirm);
    removeArea.replaceChildren(remove);
  };
  const showConfirm = () => {
    const confirmButton = el('button', { type: 'button', class: 'link-btn link-danger', text: t('detail.removeFile') });
    confirmButton.addEventListener('click', async () => {
      confirmButton.disabled = true;
      await removeFile(file.id);
      await renderAttachments(area, docId);
    });
    const cancel = el('button', { type: 'button', class: 'link-btn', text: t('detail.cancel') });
    cancel.addEventListener('click', showRemove);
    removeArea.replaceChildren(confirmButton, cancel);
    cancel.focus();
  };
  showRemove();

  return el('li', { class: 'file-item' },
    el('div', { class: 'file-head' },
      el('div', { class: 'file-main' },
        el('span', { class: 'file-name', text: file.name }),
        el('span', { class: 'doc-meta', text: `${isPdf ? t('detail.pdf') : t('detail.photo')} · ${formatBytes(file.size)}` }),
      ),
      el('div', { class: 'file-actions' }, openOrView, download, removeArea),
    ),
    preview,
  );
}

// The add control: picks a photo or PDF, stores it, and refreshes the list above it.
function uploader(docId) {
  const status = el('p', { class: 'field-hint', role: 'status', 'aria-live': 'polite' });
  const input = el('input', { type: 'file', accept: ACCEPT, class: 'sr-only', id: `attach-${docId}` });

  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    status.textContent = t('detail.saving', { name: file.name });
    try {
      await attachFile(docId, file);
      status.textContent = t('detail.added', { name: file.name });
      await renderAttachments(input.closest('.panel').querySelector('.file-area'), docId);
    } catch (error) {
      status.textContent = error.message;
    } finally {
      input.value = '';
    }
  });

  return el('div', { class: 'uploader' },
    input,
    el('label', { class: 'btn btn-secondary', for: `attach-${docId}`, text: t('detail.addFile') }),
    status,
  );
}
