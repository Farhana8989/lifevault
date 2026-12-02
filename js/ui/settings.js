// Settings: language, security, backup and restore, family, and reminders.

import { el } from './dom.js';
import {
  getSetting, setSetting, listDocuments, listFamily, saveFamilyMember, deleteFamilyMember,
} from '../db.js';
import { checkReminders, notificationsSupported, notificationsGranted } from '../reminders.js';
import {
  LOCK_EVENT, LOCK_OPTIONS, DEFAULT_LOCK_MINUTES, MIN_PIN_LENGTH, pinProblem, changePin, minuteLabel,
} from '../lock.js';
import {
  createBackup, restoreBackup, backupPasswordProblem, backupFileName, downloadBlob, MIN_BACKUP_PASSWORD,
} from '../backup.js';
import { formatTimestamp } from './format.js';
import {
  canPromptInstall, isInstalled, promptInstall, onInstallChange,
} from '../install.js';
import { t, tp, getLanguage, setLanguage, applyStaticStrings } from '../i18n.js';

export const LANGUAGE_EVENT = 'lifevault:language';

export async function render(container) {
  const rerender = () => {
    container.replaceChildren();
    render(container);
  };

  const [lockMinutes, lastBackupAt, documents, members, language] = await Promise.all([
    getSetting('lockMinutes', DEFAULT_LOCK_MINUTES),
    getSetting('lastBackupAt', null),
    listDocuments(),
    listFamily(),
    getSetting('language', getLanguage()),
  ]);

  container.append(
    el('section', { class: 'page' },
      el('div', { class: 'page-header' },
        el('div', {}, el('h1', { text: t('settings.title') })),
      ),
      betaPanel(),
      appPanel(),
      languagePanel(language),
      securityPanel(lockMinutes),
      backupPanel(lastBackupAt, rerender),
      familyPanel(documents, members, rerender),
      reminderPanel(),
    ),
  );
}

// --- Beta notice -----------------------------------------------------------

const FEEDBACK_URL = 'https://github.com/Farhana8989/lifevault/issues/new';

function betaPanel() {
  return el('section', { class: 'panel' },
    el('h2', { text: t('settings.beta.title') }),
    el('p', { class: 'muted', text: t('settings.beta.text') }),
    el('div', { class: 'btn-row' },
      el('a', {
        class: 'btn btn-secondary', href: FEEDBACK_URL, target: '_blank', rel: 'noopener noreferrer',
        text: t('settings.beta.feedback'),
      }),
    ),
    el('p', { class: 'field-hint', text: t('settings.beta.hint') }),
  );
}

// --- App install -----------------------------------------------------------

function appPanel() {
  const status = el('p', { class: 'muted' });
  const action = el('div', { class: 'btn-row' });

  const update = () => {
    action.replaceChildren();
    if (isInstalled()) {
      status.textContent = t('settings.app.installed');
      return;
    }
    if (canPromptInstall()) {
      status.textContent = t('settings.app.canInstall');
      action.append(el('button', {
        type: 'button', class: 'btn btn-primary', text: t('settings.app.install'),
        on: {
          click: async () => {
            const outcome = await promptInstall();
            if (outcome === 'accepted') status.textContent = t('settings.app.installed');
          },
        },
      }));
      return;
    }
    status.textContent = t('settings.app.manual');
  };

  update();
  onInstallChange(() => {
    if (status.isConnected) update();
  });
  return el('section', { class: 'panel' },
    el('h2', { text: t('settings.app.title') }),
    status,
    action,
  );
}

// --- Language --------------------------------------------------------------

function languagePanel(current) {
  const select = el('select', {
    id: 'language',
    on: {
      change: async (event) => {
        const lang = event.target.value;
        await setSetting('language', lang);
        setLanguage(lang);
        applyStaticStrings();
        window.dispatchEvent(new Event(LANGUAGE_EVENT));
      },
    },
  },
    el('option', { value: 'en', text: t('settings.lang.en'), selected: current === 'en' ? true : null }),
    el('option', { value: 'bn', text: t('settings.lang.bn'), selected: current === 'bn' ? true : null }),
  );

  return el('section', { class: 'panel' },
    el('h2', { text: t('settings.lang.title') }),
    el('p', { class: 'muted', text: t('settings.lang.text') }),
    el('div', { class: 'field settings-row' },
      el('label', { for: 'language', text: t('settings.lang.select') }),
      select,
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
    text: minuteLabel(minutes),
    selected: minutes === lockMinutes ? true : null,
  })));

  return el('section', { class: 'panel' },
    el('h2', { text: t('settings.security.title') }),
    el('p', { class: 'muted', text: t('settings.security.text') }),
    el('div', { class: 'field settings-row' },
      el('label', { for: 'lock-minutes', text: t('settings.lockAfter') }),
      select,
    ),
    el('div', { class: 'btn-row' },
      el('button', {
        type: 'button', class: 'btn btn-secondary', text: t('settings.lockNow'),
        on: { click: () => window.dispatchEvent(new Event(LOCK_EVENT)) },
      }),
    ),
    changePinForm(),
    el('p', { class: 'field-hint', text: t('settings.forgot') }),
  );
}

function changePinForm() {
  const current = el('input', { id: 'current-pin', type: 'password', inputmode: 'numeric', autocomplete: 'current-password', class: 'pin-input', required: true });
  const next = el('input', { id: 'new-pin', type: 'password', inputmode: 'numeric', autocomplete: 'new-password', class: 'pin-input', required: true });
  const confirm = el('input', { id: 'confirm-new-pin', type: 'password', inputmode: 'numeric', autocomplete: 'new-password', class: 'pin-input', required: true });
  const message = statusLine();
  const submit = el('button', { type: 'submit', class: 'btn btn-secondary', text: t('settings.changePin') });

  const form = el('form', {
    class: 'stack', novalidate: true,
    on: {
      submit: async (event) => {
        event.preventDefault();
        const a = current.value.trim();
        const b = next.value.trim();
        const problem = pinProblem(b);
        if (problem) return message.fail(problem);
        if (b !== confirm.value.trim()) return message.fail(t('settings.pinMismatch'));
        if (a === b) return message.fail(t('settings.pinSame'));

        submit.disabled = true;
        try {
          const changed = await changePin(a, b);
          if (!changed) return message.fail(t('settings.pinWrong'));
          current.value = next.value = confirm.value = '';
          message.ok(t('settings.pinDone'));
        } catch (error) {
          message.fail(error.message || t('settings.pinFail'));
        } finally {
          submit.disabled = false;
        }
      },
    },
  },
    fieldRow('current-pin', t('settings.currentPin'), current),
    fieldRow('new-pin', t('settings.newPin'), next, t('pin.hint', { min: MIN_PIN_LENGTH })),
    fieldRow('confirm-new-pin', t('settings.confirmNewPin'), confirm),
    submit,
    message.node,
  );

  return el('details', { class: 'disclosure' },
    el('summary', { text: t('settings.changePin') }),
    form,
  );
}

// --- Backup ----------------------------------------------------------------

function backupPanel(lastBackupAt, rerender) {
  const lastLine = lastBackupAt
    ? t('settings.backup.last', { date: formatTimestamp(lastBackupAt) })
    : t('settings.backup.none');

  return el('section', { class: 'panel' },
    el('h2', { text: t('settings.backup.title') }),
    el('p', { class: lastBackupAt ? 'muted' : 'field-hint', text: lastLine }),
    el('p', { class: 'muted', text: t('settings.backup.text') }),
    el('details', { class: 'disclosure' },
      el('summary', { text: t('settings.backup.createSummary') }),
      backupForm(),
    ),
    el('details', { class: 'disclosure' },
      el('summary', { text: t('settings.backup.restoreSummary') }),
      restoreForm(rerender),
    ),
  );
}

function backupForm() {
  const password = el('input', { id: 'backup-password', type: 'password', autocomplete: 'new-password', required: true });
  const confirm = el('input', { id: 'backup-password-confirm', type: 'password', autocomplete: 'new-password', required: true });
  const message = statusLine();
  const submit = el('button', { type: 'submit', class: 'btn btn-primary', text: t('settings.backup.create') });

  return el('form', {
    class: 'stack', novalidate: true,
    on: {
      submit: async (event) => {
        event.preventDefault();
        const problem = backupPasswordProblem(password.value, confirm.value);
        if (problem) return message.fail(problem);

        submit.disabled = true;
        message.info(t('settings.backup.encrypting'));
        try {
          const blob = await createBackup(password.value);
          downloadBlob(blob, backupFileName('full'));
          await setSetting('lastBackupAt', Date.now());
          password.value = confirm.value = '';
          message.ok(t('settings.backup.done'));
        } catch (error) {
          message.fail(error.message || t('settings.backup.fail'));
        } finally {
          submit.disabled = false;
        }
      },
    },
  },
    fieldRow('backup-password', t('settings.backup.pw'), password, t('settings.backup.pwHint', { min: MIN_BACKUP_PASSWORD })),
    fieldRow('backup-password-confirm', t('settings.backup.pwConfirm'), confirm),
    submit,
    message.node,
  );
}

function restoreForm(rerender) {
  const file = el('input', { id: 'restore-file', type: 'file', accept: '.lvault,application/json' });
  const password = el('input', { id: 'restore-password', type: 'password', autocomplete: 'off', required: true });
  const replace = el('input', { id: 'restore-replace', type: 'checkbox' });
  const message = statusLine();
  const submit = el('button', { type: 'submit', class: 'btn btn-primary', text: t('settings.restore.submit') });

  return el('form', {
    class: 'stack', novalidate: true,
    on: {
      submit: async (event) => {
        event.preventDefault();
        if (!file.files?.[0]) return message.fail(t('settings.restore.chooseFile'));
        if (!password.value) return message.fail(t('settings.restore.needPw'));

        submit.disabled = true;
        message.info(t('settings.restore.busy'));
        try {
          const result = await restoreBackup(file.files[0], password.value, { allowReplace: replace.checked });
          message.ok(result.kind === 'emergency'
            ? t('settings.restore.pack', { docs: tp('doc', result.documents) })
            : t('settings.restore.full', { docs: tp('doc', result.documents), files: tp('file', result.files) }));
          rerender();
        } catch (error) {
          message.fail(error.message || t('settings.restore.fail'));
        } finally {
          submit.disabled = false;
        }
      },
    },
  },
    fieldRow('restore-file', t('settings.restore.file'), file),
    fieldRow('restore-password', t('settings.restore.pw'), password),
    el('label', { class: 'check' }, replace, t('settings.restore.replace')),
    el('p', { class: 'field-hint', text: t('settings.restore.hint') }),
    submit,
    message.node,
  );
}

// --- Family ----------------------------------------------------------------

function familyPanel(documents, members, rerender) {
  const list = members.length
    ? el('ul', { class: 'member-list' }, members.map((member) => memberRow(member, documents, rerender)))
    : el('p', { class: 'muted', text: t('settings.family.none') });

  return el('section', { class: 'panel' },
    el('h2', { text: t('settings.family.title') }),
    el('p', { class: 'muted', text: t('settings.family.text') }),
    list,
    el('details', { class: 'disclosure' },
      el('summary', { text: t('settings.family.add') }),
      addMemberForm(documents, rerender),
    ),
  );
}

function memberRow(member, documents, rerender) {
  const shared = documents.filter((doc) => member.sharedDocIds.includes(doc.id));
  const meta = [member.relation, member.phone].filter(Boolean).join(' · ');

  const packArea = el('div', {});
  const packToggle = el('button', {
    type: 'button', class: 'link-btn', text: t('settings.family.emergency'),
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
    const remove = el('button', { type: 'button', class: 'link-btn', text: t('settings.family.remove') });
    remove.addEventListener('click', showConfirm);
    removeSlot.replaceChildren(remove);
  };
  const showConfirm = () => {
    const confirmButton = el('button', { type: 'button', class: 'link-btn link-danger', text: t('settings.family.removeConfirm') });
    confirmButton.addEventListener('click', async () => {
      await deleteFamilyMember(member.id);
      rerender();
    });
    const cancel = el('button', { type: 'button', class: 'link-btn', text: t('detail.cancel'), on: { click: showRemove } });
    removeSlot.replaceChildren(confirmButton, cancel);
  };
  showRemove();

  return el('li', { class: 'member-item' },
    el('div', { class: 'file-head' },
      el('div', { class: 'file-main' },
        el('span', { class: 'file-name', text: member.name }),
        meta ? el('span', { class: 'doc-meta', text: meta }) : null,
        el('span', { class: 'doc-meta', text: shared.length
          ? t('settings.family.canReceive', { list: shared.map((doc) => doc.title).join(t('list.sep')) })
          : t('settings.family.noneShared') }),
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
  const submit = el('button', { type: 'submit', class: 'btn btn-primary', text: t('settings.family.createPack') });

  return el('form', {
    class: 'stack', novalidate: true,
    on: {
      submit: async (event) => {
        event.preventDefault();
        if (member.sharedDocIds.length === 0) return message.fail(t('settings.family.chooseFirst'));
        const problem = backupPasswordProblem(password.value, confirm.value);
        if (problem) return message.fail(problem);

        submit.disabled = true;
        message.info(t('settings.family.encrypting'));
        try {
          const blob = await createBackup(password.value, { docIds: member.sharedDocIds });
          downloadBlob(blob, backupFileName('emergency'));
          password.value = confirm.value = '';
          message.ok(t('settings.family.packDone', { name: member.name }));
        } catch (error) {
          message.fail(error.message || t('settings.family.packFail'));
        } finally {
          submit.disabled = false;
        }
      },
    },
  },
    fieldRow(password.id, t('settings.family.packPw', { name: member.name }), password, t('settings.family.packHint')),
    fieldRow(confirm.id, t('settings.family.packConfirm'), confirm),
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
  const submit = el('button', { type: 'submit', class: 'btn btn-primary', text: t('family.save') });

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
    fieldRow('family-name', t('family.name'), name),
    fieldRow('family-relation', t('family.relation'), relation, t('family.relationHint')),
    fieldRow('family-phone', t('family.phone'), phone),
    el('fieldset', { class: 'field' },
      el('legend', { text: t('family.docsCan') }),
      documents.length
        ? el('div', { class: 'check-stack' }, boxes.map((b) => el('label', { class: 'check' }, b.input, b.label)))
        : el('p', { class: 'muted', text: t('family.addDocFirst') }),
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
      status.textContent = t('settings.reminders.unsupported');
      return;
    }

    const permission = Notification.permission;
    if (notificationsGranted()) {
      status.textContent = t('settings.reminders.on');
    } else if (permission === 'denied') {
      status.textContent = t('settings.reminders.blocked');
    } else {
      status.textContent = t('settings.reminders.off');
      action.append(el('button', {
        type: 'button',
        class: 'btn btn-primary',
        text: t('settings.reminders.enable'),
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
    el('h2', { text: t('settings.reminders.title') }),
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
