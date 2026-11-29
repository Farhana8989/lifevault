// Settings: security (auto-lock and lock now) and reminders. Language, backup and family arrive in later phases.

import { el } from './dom.js';
import { getSetting, setSetting } from '../db.js';
import { checkReminders, notificationsSupported, notificationsGranted } from '../reminders.js';
import { LOCK_EVENT, LOCK_OPTIONS, DEFAULT_LOCK_MINUTES } from '../lock.js';

export async function render(container) {
  const lockMinutes = await getSetting('lockMinutes', DEFAULT_LOCK_MINUTES);

  container.append(
    el('section', { class: 'page' },
      el('div', { class: 'page-header' },
        el('div', {}, el('h1', { text: 'Settings' })),
      ),
      securityPanel(lockMinutes),
      reminderPanel(),
    ),
  );
}

function securityPanel(lockMinutes) {
  const select = el('select', {
    id: 'lock-minutes',
    on: {
      change: (event) => setSetting('lockMinutes', Number(event.target.value)),
    },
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
        type: 'button',
        class: 'btn btn-secondary',
        text: 'Lock now',
        on: { click: () => window.dispatchEvent(new Event(LOCK_EVENT)) },
      }),
    ),
  );
}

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
