// Settings: security, backup and restore, family, and reminders.

import { el } from './dom.js';
import {
  getSetting, setSetting, listDocuments, listFamily, saveFamilyMember, deleteFamilyMember,
} from '../db.js';
import { checkReminders, notificationsSupported, notificationsGranted } from '../reminders.js';
import {
  LOCK_EVENT, LOCK_OPTIONS, DEFAULT_LOCK_MINUTES, MIN_PIN_LENGTH, pinProblem, changePin,
} from '../lock.js';
import {
  createBackup, restoreBackup, backupPasswordProblem, backupFileName, downloadBlob,
} from '../backup.js';
import { formatTimestamp } from './format.js';

export async function render(container) {
  const rerender = () => {
    container.replaceChildren();
    render(container);
  };

  const [lockMinutes, lastBackupAt, documents, members] = await Promise.all([
    getSetting('lockMinutes', DEFAULT_LOCK_MINUTES),
    getSetting('lastBackupAt', null),
    listDocuments(),
    listFamily(),
  ]);

  container.append(
    el('section', { class: 'page' },
      el('div', { class: 'page-header' },
        el('div', {}, el('h1', { text: 'Settings' })),
      ),
      securityPanel(lockMinutes),
      backupPanel(lastBackupAt, rerender),
      familyPanel(documents, members, rerender),
      reminderPanel(),
    ),
  );
}

// --- Security --------------------------------------------------------------

function securityPanel(lockMinutes) {
  const select = el('select', {
    id: 'lock-minutes',
    on: { change: (event) => setSetting('lockMinutes', Number(event.target.value)) },
  }, LOCK_OPTIONS.map((minutes) => el('option', {
    value: String(minutes),
    text: `${minutes} minute${minutes === 1 ? '' : 's'}`,
    selected: minutes === lockMinutes ? true : null,
  })));

  return el('section', { class: 'panel' },
    el('h2', { text: 'Security' }),
    el('p', { class: 'muted', text: 'Documents are encrypted with your PIN. They lock when the app is idle, and you can lock them now.' }),
    el('div', { class: 'field settings-row' },
      el('label', { for: 'lock-minutes', text: 'Lock after' }),
      select,
    ),
    el('div', { class: 'btn-row' },
      el('button', {
        type: 'button', class: 'btn btn-secondary', text: 'Lock now',
        on: { click: () => window.dispatchEvent(new Event(LOCK_EVENT)) },
      }),
    ),
    changePinForm(),
    el('p', { class: 'field-hint', text: 'A forgotten PIN cannot be recovered. If you forget it, clear this site’s data in your browser, set a new PIN, then restore your latest backup.' }),
  );
}

function changePinForm() {
  const current = el('input', { id: 'current-pin', type: 'password', inputmode: 'numeric', autocomplete: 'current-password', class: 'pin-input', required: true });
  const next = el('input', { id: 'new-pin', type: 'password', inputmode: 'numeric', autocomplete: 'new-password', class: 'pin-input', required: true });
  const confirm = el('input', { id: 'confirm-new-pin', type: 'password', inputmode: 'numeric', autocomplete: 'new-password', class: 'pin-input', required: true });
  const message = statusLine();
  const submit = el('button', { type: 'submit', class: 'btn btn-secondary', text: 'Change PIN' });

  const form = el('form', {
    class: 'stack', novalidate: true,
    on: {
      submit: async (event) => {
        event.preventDefault();
        const a = current.value.trim();
        const b = next.value.trim();
        const problem = pinProblem(b);
        if (problem) return message.fail(problem);
        if (b !== confirm.value.trim()) return message.fail('The new PINs do not match.');
        if (a === b) return message.fail('Choose a PIN different from the current one.');

        submit.disabled = true;
        try {
          const changed = await changePin(a, b);
          if (!changed) return message.fail('The current PIN is not correct.');
          current.value = next.value = confirm.value = '';
          message.ok('PIN changed. Your documents are now encrypted with the new PIN.');
        } catch (error) {
          message.fail(error.message || 'The PIN could not be changed. Try again.');
        } finally {
          submit.disabled = false;
        }
      },
    },
  },
    fieldRow('current-pin', 'Current PIN', current),
    fieldRow('new-pin', 'New PIN', next, `At least ${MIN_PIN_LENGTH} digits.`),
    fieldRow('confirm-new-pin', 'Confirm new PIN', confirm),
    submit,
    message.node,
  );

  return el('details', { class: 'disclosure' },
    el('summary', { text: 'Change PIN' }),
    form,
  );
}

// --- Backup ----------------------------------------------------------------

function backupPanel(lastBackupAt, rerender) {
  const lastLine = lastBackupAt
    ? `Last backup: ${formatTimestamp(lastBackupAt)}.`
    : 'No backup yet. Create one so you can restore your documents on a new device or after a forgotten PIN.';

  return el('section', { class: 'panel' },
    el('h2', { text: 'Backup and restore' }),
    el('p', { class: lastBackupAt ? 'muted' : 'field-hint', text: lastLine }),
    el('p', { class: 'muted', text: 'A backup is one encrypted file, protected by its own password. It holds your documents, files and family list.' }),
    el('details', { class: 'disclosure' },
      el('summary', { text: 'Create a backup' }),
      backupForm(),
    ),
    el('details', { class: 'disclosure' },
      el('summary', { text: 'Restore from a backup or emergency pack' }),
      restoreForm(rerender),
    ),
  );
}

function backupForm() {
  const password = el('input', { id: 'backup-password', type: 'password', autocomplete: 'new-password', required: true });
  const confirm = el('input', { id: 'backup-password-confirm', type: 'password', autocomplete: 'new-password', required: true });
  const message = statusLine();
  const submit = el('button', { type: 'submit', class: 'btn btn-primary', text: 'Create and download backup' });

  return el('form', {
    class: 'stack', novalidate: true,
    on: {
      submit: async (event) => {
        event.preventDefault();
        const problem = backupPasswordProblem(password.value, confirm.value);
        if (problem) return message.fail(problem);

        submit.disabled = true;
        message.info('Encrypting your backup. This can take a few seconds.');
        try {
          const blob = await createBackup(password.value);
          downloadBlob(blob, backupFileName('full'));
          await setSetting('lastBackupAt', Date.now());
          password.value = confirm.value = '';
          message.ok('Backup downloaded. Keep the file and its password somewhere safe.');
        } catch (error) {
          message.fail(error.message || 'The backup could not be created.');
        } finally {
          submit.disabled = false;
        }
      },
    },
  },
    fieldRow('backup-password', 'Backup password', password, `At least ${MIN_PIN_LENGTH} characters. This is not your PIN, and it cannot be recovered.`),
    fieldRow('backup-password-confirm', 'Confirm backup password', confirm),
    submit,
    message.node,
  );
}

function restoreForm(rerender) {
  const file = el('input', { id: 'restore-file', type: 'file', accept: '.lvault,application/json' });
  const password = el('input', { id: 'restore-password', type: 'password', autocomplete: 'off', required: true });
  const replace = el('input', { id: 'restore-replace', type: 'checkbox' });
  const message = statusLine();
  const submit = el('button', { type: 'submit', class: 'btn btn-primary', text: 'Restore' });

  return el('form', {
    class: 'stack', novalidate: true,
    on: {
      submit: async (event) => {
        event.preventDefault();
        if (!file.files?.[0]) return message.fail('Choose a backup file first.');
        if (!password.value) return message.fail('Enter the backup password.');

        submit.disabled = true;
        message.info('Decrypting and restoring. This can take a moment.');
        try {
          const result = await restoreBackup(file.files[0], password.value, { allowReplace: replace.checked });
          message.ok(result.kind === 'emergency'
            ? `Added ${result.documents} document${result.documents === 1 ? '' : 's'} from the emergency pack.`
            : `Restored ${result.documents} document${result.documents === 1 ? '' : 's'} and ${result.files} file${result.files === 1 ? '' : 's'}.`);
          rerender();
        } catch (error) {
          message.fail(error.message || 'The backup could not be restored.');
        } finally {
          submit.disabled = false;
        }
      },
    },
  },
    fieldRow('restore-file', 'Backup file (.lvault)', file),
    fieldRow('restore-password', 'Backup password', password),
    el('label', { class: 'check' }, replace,
      'This is a full backup. Replace everything on this device with it.'),
    el('p', { class: 'field-hint', text: 'Emergency packs only add their documents. Full backups replace the current contents, so tick the box to confirm.' }),
    submit,
    message.node,
  );
}

// --- Family ----------------------------------------------------------------

function familyPanel(documents, members, rerender) {
  const list = members.length
    ? el('ul', { class: 'member-list' }, members.map((member) => memberRow(member, documents, rerender)))
    : el('p', { class: 'muted', text: 'No family members yet. Add someone who should be able to see certain documents in an emergency.' });

  return el('section', { class: 'panel' },
    el('h2', { text: 'Family' }),
    el('p', { class: 'muted', text: 'Choose which documents each person can receive, then create an emergency pack for them. The pack is encrypted with a password you share with them separately.' }),
    list,
    el('details', { class: 'disclosure' },
      el('summary', { text: 'Add a family member' }),
      addMemberForm(documents, rerender),
    ),
  );
}

function memberRow(member, documents, rerender) {
  const shared = documents.filter((doc) => member.sharedDocIds.includes(doc.id));
  const meta = [member.relation, member.phone].filter(Boolean).join(' · ');

  const packArea = el('div', {});
  const packToggle = el('button', {
    type: 'button', class: 'link-btn', text: 'Emergency pack',
    on: {
      click: () => {
        packArea.hidden = !packArea.hidden;
        if (!packArea.hidden && !packArea.firstChild) packArea.append(emergencyPackForm(member));
      },
    },
  });
  packArea.hidden = true;

  const removeSlot = el('span', { class: 'row-inline' });
  const showRemove = () => {
    const remove = el('button', { type: 'button', class: 'link-btn', text: 'Remove' });
    remove.addEventListener('click', showConfirm);
    removeSlot.replaceChildren(remove);
  };
  const showConfirm = () => {
    const confirmButton = el('button', { type: 'button', class: 'link-btn link-danger', text: 'Remove this person' });
    confirmButton.addEventListener('click', async () => {
      await deleteFamilyMember(member.id);
      rerender();
    });
    const cancel = el('button', { type: 'button', class: 'link-btn', text: 'Cancel', on: { click: showRemove } });
    removeSlot.replaceChildren(confirmButton, cancel);
  };
  showRemove();

  return el('li', { class: 'member-item' },
    el('div', { class: 'file-head' },
      el('div', { class: 'file-main' },
        el('span', { class: 'file-name', text: member.name }),
        meta ? el('span', { class: 'doc-meta', text: meta }) : null,
        el('span', { class: 'doc-meta', text: shared.length
          ? `Can receive: ${shared.map((doc) => doc.title).join(', ')}`
          : 'No documents shared yet' }),
      ),
      el('div', { class: 'file-actions' }, packToggle, removeSlot),
    ),
    packArea,
  );
}

function emergencyPackForm(member) {
  const password = el('input', { id: `pack-password-${member.id}`, type: 'password', autocomplete: 'new-password', required: true });
  const confirm = el('input', { id: `pack-confirm-${member.id}`, type: 'password', autocomplete: 'new-password', required: true });
  const message = statusLine();
  const submit = el('button', { type: 'submit', class: 'btn btn-primary', text: 'Create emergency pack' });

  return el('form', {
    class: 'stack', novalidate: true,
    on: {
      submit: async (event) => {
        event.preventDefault();
        if (member.sharedDocIds.length === 0) return message.fail('Choose documents for this person first.');
        const problem = backupPasswordProblem(password.value, confirm.value);
        if (problem) return message.fail(problem);

        submit.disabled = true;
        message.info('Encrypting the pack.');
        try {
          const blob = await createBackup(password.value, { docIds: member.sharedDocIds });
          downloadBlob(blob, backupFileName('emergency'));
          password.value = confirm.value = '';
          message.ok(`Pack downloaded for ${member.name}. Send the password separately.`);
        } catch (error) {
          message.fail(error.message || 'The pack could not be created.');
        } finally {
          submit.disabled = false;
        }
      },
    },
  },
    fieldRow(password.id, `Password for ${member.name}`, password, 'Send this password to them separately from the file.'),
    fieldRow(confirm.id, 'Confirm password', confirm),
    submit,
    message.node,
  );
}

function addMemberForm(documents, rerender) {
  const name = el('input', { id: 'family-name', type: 'text', autocomplete: 'off', maxlength: 80, required: true });
  const relation = el('input', { id: 'family-relation', type: 'text', autocomplete: 'off', maxlength: 40 });
  const phone = el('input', { id: 'family-phone', type: 'tel', autocomplete: 'off', maxlength: 30 });
  const boxes = documents.map((doc) => ({
    id: doc.id,
    input: el('input', { type: 'checkbox', value: doc.id }),
    label: doc.title,
  }));
  const message = statusLine();
  const submit = el('button', { type: 'submit', class: 'btn btn-primary', text: 'Save family member' });

  return el('form', {
    class: 'stack', novalidate: true,
    on: {
      submit: async (event) => {
        event.preventDefault();
        submit.disabled = true;
        try {
          await saveFamilyMember({
            name: name.value,
            relation: relation.value,
            phone: phone.value,
            sharedDocIds: boxes.filter((b) => b.input.checked).map((b) => b.id),
          });
          rerender();
        } catch (error) {
          message.fail(error.message);
          submit.disabled = false;
        }
      },
    },
  },
    fieldRow('family-name', 'Name', name),
    fieldRow('family-relation', 'Relation', relation, 'For example, spouse or brother.'),
    fieldRow('family-phone', 'Phone (optional)', phone),
    el('fieldset', { class: 'field' },
      el('legend', { text: 'Documents they can receive' }),
      documents.length
        ? el('div', { class: 'check-stack' }, boxes.map((b) => el('label', { class: 'check' }, b.input, b.label)))
        : el('p', { class: 'muted', text: 'Add a document first.' }),
    ),
    submit,
    message.node,
  );
}

// --- Reminders -------------------------------------------------------------

function reminderPanel() {
  const status = el('p', { class: 'muted' });
  const action = el('div', { class: 'btn-row' });

  const update = () => {
    action.replaceChildren();

    if (!notificationsSupported()) {
      status.textContent = 'This browser does not support notifications. Reminders still appear on the dashboard and in calendar files.';
      return;
    }

    const permission = Notification.permission;
    if (notificationsGranted()) {
      status.textContent = 'Notifications are on. You get one notification each time a document enters its reminder window.';
    } else if (permission === 'denied') {
      status.textContent = 'Notifications are blocked for this site. Allow them in your browser settings. Reminders still appear on the dashboard.';
    } else {
      status.textContent = 'Notifications are off. Turn them on to get a reminder even when LifeVault is not open.';
      action.append(el('button', {
        type: 'button',
        class: 'btn btn-primary',
        text: 'Turn on notifications',
        on: {
          click: async () => {
            // Browsers only show the permission prompt in response to this click.
            await Notification.requestPermission();
            if (notificationsGranted()) checkReminders();
            update();
          },
        },
      }));
    }
  };

  update();
  return el('section', { class: 'panel' },
    el('h2', { text: 'Reminders' }),
    status,
    action,
  );
}

// --- Shared helpers --------------------------------------------------------

function fieldRow(id, label, control, hint) {
  return el('div', { class: 'field' },
    el('label', { for: id, text: label }),
    control,
    hint ? el('p', { class: 'field-hint', text: hint }) : null,
  );
}

// A one-line status message that announces itself to screen readers.
function statusLine() {
  const node = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  return {
    node,
    ok(text) { node.className = 'form-status form-status-ok'; node.textContent = text; },
    info(text) { node.className = 'form-status'; node.textContent = text; },
    fail(text) { node.className = 'form-status form-status-error'; node.textContent = text; },
  };
}
