// Settings. Reminders are the only section so far; language, PIN, backup and family arrive in later phases.

import { el } from './dom.js';
import { checkReminders, notificationsSupported, notificationsGranted } from '../reminders.js';

export function render(container) {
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

  container.append(
    el('section', { class: 'page' },
      el('div', { class: 'page-header' },
        el('div', {}, el('h1', { text: 'Settings' })),
      ),
      el('section', { class: 'panel' },
        el('h2', { text: 'Reminders' }),
        status,
        action,
      ),
    ),
  );
  update();
}
