// Single document view: details, masked number, reminders, notes and delete.

import { getDocument, deleteDocument } from '../db.js';
import { CATEGORY_LABELS, formatDate, formatTimestamp, maskNumber, reminderSummary } from './format.js';
import { el, renderNotFound } from './dom.js';

export async function render(container, params = {}) {
  const hashAtStart = location.hash;
  const doc = await getDocument(params.id);
  if (location.hash !== hashAtStart) return;

  if (!doc) {
    renderNotFound(container);
    return;
  }
  container.append(buildDetail(doc));
}

function buildDetail(doc) {
  const meta = [CATEGORY_LABELS[doc.category], doc.issuer].filter(Boolean).join(' · ');
  const editHref = `#/edit/${encodeURIComponent(doc.id)}`;

  return el('section', { class: 'page' },
    el('div', { class: 'page-header' },
      el('div', {},
        el('a', { class: 'back-link', href: '#/documents', text: 'Back to documents' }),
        el('h1', { text: doc.title }),
        el('p', { class: 'meta', text: meta }),
      ),
      el('div', { class: 'btn-row' },
        el('a', { class: 'btn btn-secondary', href: editHref, text: 'Edit' }),
      ),
    ),

    el('section', { class: 'panel' },
      el('h2', { text: 'Details' }),
      el('dl', { class: 'facts' },
        fact('Category', CATEGORY_LABELS[doc.category]),
        fact('Document number', numberValue(doc.number)),
        fact('Issuer', doc.issuer || '—'),
        fact('Issue date', doc.issueDate ? formatDate(doc.issueDate) : '—'),
        fact('Expiry date', doc.expiryDate ? formatDate(doc.expiryDate) : 'No expiry'),
      ),
    ),

    el('section', { class: 'panel' },
      el('h2', { text: 'Reminders' }),
      el('p', { text: reminderText(doc) }),
    ),

    doc.notes
      ? el('section', { class: 'panel' },
        el('h2', { text: 'Notes' }),
        el('p', { class: 'pre-wrap', text: doc.notes }),
      )
      : null,

    el('section', { class: 'panel' },
      el('h2', { text: 'Attachments' }),
      el('p', { class: 'muted', text: 'No files attached.' }),
    ),

    el('section', { class: 'panel' },
      el('h2', { text: 'Delete document' }),
      el('p', { class: 'muted', text: 'Removes this document and its attached files from this device.' }),
      deleteControl(doc),
    ),

    el('p', { class: 'muted small', text: `Last updated ${formatTimestamp(doc.updatedAt)}` }),
  );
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
  const toggle = el('button', { type: 'button', class: 'link-btn', 'aria-pressed': 'false', text: 'Show' });
  toggle.addEventListener('click', () => {
    const revealed = toggle.getAttribute('aria-pressed') === 'true';
    toggle.setAttribute('aria-pressed', String(!revealed));
    toggle.textContent = revealed ? 'Show' : 'Hide';
    shown.textContent = revealed ? maskNumber(number) : number;
  });

  return el('span', { class: 'row-inline' }, shown, toggle);
}

function reminderText(doc) {
  if (!doc.expiryDate) return 'This document does not expire, so no reminders are set.';
  if (doc.reminderDays.length === 0) return 'No reminders set.';
  return `Remind me ${reminderSummary(doc.reminderDays)} before expiry.`;
}

// Delete asks for a second click, so a stray tap cannot remove a document.
function deleteControl(doc) {
  const slot = el('div', {});

  const showButton = () => {
    slot.replaceChildren(
      el('button', { type: 'button', class: 'btn btn-danger', text: 'Delete document', on: { click: showConfirm } }),
    );
  };

  const showConfirm = () => {
    const confirmButton = el('button', {
      type: 'button', class: 'btn btn-danger', text: 'Delete permanently',
      on: {
        click: async () => {
          confirmButton.disabled = true;
          await deleteDocument(doc.id);
          location.hash = '#/documents';
        },
      },
    });
    const cancelButton = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Cancel', on: { click: showButton } });

    slot.replaceChildren(
      el('div', { class: 'confirm', role: 'group', 'aria-label': 'Confirm delete' },
        el('p', { text: `Delete "${doc.title}"? This cannot be undone.` }),
        el('div', { class: 'btn-row' }, confirmButton, cancelButton),
      ),
    );
    cancelButton.focus();
  };

  showButton();
  return slot;
}
