// Add and edit form. Saves through db.js and returns to the document's detail view.

import { getDocument, saveDocument, DEFAULT_REMINDERS, CATEGORY_KEYS } from '../db.js';
import { CATEGORY_LABELS, REMINDER_OPTIONS } from './format.js';
import { el, renderNotFound } from './dom.js';

const NOTES_MAX = 1000;

export async function render(container, params = {}) {
  const hashAtStart = location.hash;
  const doc = params.id ? await getDocument(params.id) : null;
  if (location.hash !== hashAtStart) return; // The user navigated away while loading.

  if (params.id && !doc) {
    renderNotFound(container);
    return;
  }
  container.append(buildForm(doc));
}

function buildForm(doc) {
  const editing = Boolean(doc);
  const startCategory = doc?.category ?? CATEGORY_KEYS[0];
  let remindersTouched = editing;

  // Title
  const titleInput = el('input', {
    id: 'title', type: 'text', maxlength: 80, autocomplete: 'off', required: true,
    value: doc?.title ?? '',
  });

  // Category
  const categorySelect = el('select', { id: 'category', required: true },
    CATEGORY_KEYS.map((key) => el('option', { value: key, text: CATEGORY_LABELS[key] })));
  categorySelect.value = startCategory;

  // Identity details
  const numberInput = el('input', { id: 'number', type: 'text', autocomplete: 'off', value: doc?.number ?? '' });
  const issuerInput = el('input', { id: 'issuer', type: 'text', autocomplete: 'off', value: doc?.issuer ?? '' });

  // Dates
  const issueInput = el('input', { id: 'issue-date', type: 'date', value: doc?.issueDate ?? '' });
  const expiryInput = el('input', { id: 'expiry-date', type: 'date', value: doc?.expiryDate ?? '' });
  const noExpiryInput = el('input', { id: 'no-expiry', type: 'checkbox' });
  noExpiryInput.checked = editing && doc.expiryDate === null;
  expiryInput.disabled = noExpiryInput.checked;
  noExpiryInput.addEventListener('change', () => {
    expiryInput.disabled = noExpiryInput.checked;
    if (noExpiryInput.checked) expiryInput.value = '';
  });

  // Reminders: defaults follow the category until the user changes one of them.
  const startReminders = doc?.reminderDays ?? DEFAULT_REMINDERS[startCategory];
  const reminderInputs = REMINDER_OPTIONS.map((days) => {
    const input = el('input', { type: 'checkbox', name: 'reminder', value: String(days) });
    input.checked = startReminders.includes(days);
    input.addEventListener('change', () => { remindersTouched = true; });
    return { days, input };
  });

  categorySelect.addEventListener('change', () => {
    if (remindersTouched) return;
    const defaults = DEFAULT_REMINDERS[categorySelect.value];
    for (const { days, input } of reminderInputs) input.checked = defaults.includes(days);
  });

  // Notes with a live character count
  const notesInput = el('textarea', { id: 'notes', rows: 4, maxlength: NOTES_MAX });
  notesInput.value = doc?.notes ?? '';
  const notesCount = el('p', { class: 'field-count', text: countText(notesInput.value) });
  notesInput.addEventListener('input', () => { notesCount.textContent = countText(notesInput.value); });

  const errorBox = el('div', { class: 'form-error', role: 'alert', tabindex: -1, hidden: true });
  const submitButton = el('button', { type: 'submit', class: 'btn btn-primary', text: editing ? 'Save changes' : 'Save document' });

  const showError = (message) => {
    errorBox.textContent = message;
    errorBox.hidden = false;
    errorBox.focus();
  };

  const form = el('form', {
    class: 'form', novalidate: true,
    on: {
      submit: async (event) => {
        event.preventDefault();
        errorBox.hidden = true;

        if (!titleInput.value.trim()) {
          titleInput.setAttribute('aria-invalid', 'true');
          showError('Enter a title for this document.');
          titleInput.focus();
          return;
        }
        titleInput.removeAttribute('aria-invalid');

        submitButton.disabled = true;
        try {
          const saved = await saveDocument({
            id: doc?.id,
            title: titleInput.value,
            category: categorySelect.value,
            number: numberInput.value.trim(),
            issuer: issuerInput.value.trim(),
            issueDate: issueInput.value || null,
            expiryDate: noExpiryInput.checked ? null : (expiryInput.value || null),
            reminderDays: reminderInputs.filter(({ input }) => input.checked).map(({ days }) => days),
            notes: notesInput.value.trim(),
          });
          location.hash = `#/doc/${encodeURIComponent(saved.id)}`;
        } catch (error) {
          showError(error.message);
          submitButton.disabled = false;
        }
      },
    },
  },
    el('div', { class: 'form-grid' },
      field('title', 'Title', titleInput, { class: 'span-2' }),
      field('category', 'Category', categorySelect),
      field('number', 'Document number', numberInput, { optional: true, hint: 'Stored on this device. Shown masked by default.' }),
      field('issuer', 'Issuer', issuerInput, { optional: true, class: 'span-2' }),
      field('issue-date', 'Issue date', issueInput, { optional: true }),
      el('div', { class: 'field' },
        el('label', { for: 'expiry-date', text: 'Expiry date' }),
        expiryInput,
        el('label', { class: 'check' }, noExpiryInput, 'This document does not expire'),
      ),
    ),
    el('fieldset', { class: 'field' },
      el('legend', { text: 'Remind me before expiry' }),
      el('div', { class: 'check-grid' },
        reminderInputs.map(({ days, input }) =>
          el('label', { class: 'check' }, input, `${days} day${days === 1 ? '' : 's'}`))),
      el('p', { class: 'field-hint', text: 'The defaults depend on the category. Reminders are not sent for documents that do not expire.' }),
    ),
    field('notes', 'Notes', notesInput, { optional: true, extra: notesCount }),
    errorBox,
    el('div', { class: 'form-actions' },
      el('a', { class: 'btn btn-secondary', href: editing ? `#/doc/${encodeURIComponent(doc.id)}` : '#/documents', text: 'Cancel' }),
      submitButton,
    ),
  );

  return el('section', { class: 'page' },
    el('div', {},
      el('a', { class: 'back-link', href: editing ? `#/doc/${encodeURIComponent(doc.id)}` : '#/documents', text: editing ? 'Back to document' : 'Back to documents' }),
      el('h1', { text: editing ? 'Edit document' : 'Add document' }),
      el('p', { class: 'meta', text: 'Fields marked optional can be left blank.' }),
    ),
    form,
  );
}

function field(id, labelText, control, { optional = false, hint, extra, class: className } = {}) {
  return el('div', { class: ['field', className].filter(Boolean).join(' ') },
    el('label', { for: id },
      labelText,
      optional ? el('span', { class: 'field-optional', text: ' (optional)' }) : null,
    ),
    control,
    hint ? el('p', { class: 'field-hint', text: hint }) : null,
    extra ?? null,
  );
}

function countText(value) {
  return `${value.length} of ${NOTES_MAX}`;
}
