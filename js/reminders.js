// Reminder logic (PLAN.md section 7): which reminders are due, browser notifications,
// and the .ics calendar export.

import { listDocuments, getSetting, setSetting, isUnlocked } from './db.js';
import { getStatus, daysUntil, reminderKey, STATUS } from './status.js';
import { t } from './i18n.js';

export const NOTIFIED_KEY = 'notifiedLog';
export const CHECK_INTERVAL_MS = 60 * 60 * 1000;

// Documents that are expired or inside their reminder window, most urgent first. Drives the banner.
export function attentionItems(docs, today = new Date()) {
  return docs
    .map((doc) => ({ doc, info: getStatus(doc, today) }))
    .filter(({ info }) => info.key === STATUS.EXPIRED || info.key === STATUS.DUE)
    .sort((a, b) => a.info.daysLeft - b.info.daysLeft);
}

// Reminder offsets that are due and have not been notified yet, grouped by document.
// A reminder for offset d is due when daysLeft <= d. Expired documents stay due.
export function pendingReminders(docs, log, today = new Date()) {
  const pending = [];
  for (const doc of docs) {
    if (!doc.expiryDate) continue;
    const daysLeft = daysUntil(doc.expiryDate, today);
    const offsets = doc.reminderDays.filter((d) => daysLeft <= d && !log[reminderKey(doc, d)]);
    if (offsets.length) pending.push({ doc, daysLeft, offsets });
  }
  return pending;
}

export function notificationsSupported() {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function notificationsGranted() {
  return notificationsSupported() && Notification.permission === 'granted';
}

function notificationTitle(doc, daysLeft) {
  if (daysLeft < 0) return t('notify.expired', { title: doc.title });
  if (daysLeft === 0) return t('notify.today', { title: doc.title });
  if (daysLeft === 1) return t('notify.tomorrow', { title: doc.title });
  return t('notify.inDays.other', { title: doc.title, n: daysLeft });
}

// Shows one notification per document that has new due reminders, then records them,
// so each reminder appears only once. Without permission nothing is recorded, and the
// reminders stay pending until the user turns notifications on.
export async function checkReminders(today = new Date()) {
  if (!isUnlocked()) return []; // Documents are unreadable while locked.

  const docs = await listDocuments();
  const stored = (await getSetting(NOTIFIED_KEY, {})) ?? {};
  // Forget entries for deleted documents and for expiry dates they no longer have, so the log stays small.
  const currentExpiry = new Map(docs.map((doc) => [doc.id, doc.expiryDate]));
  const log = Object.fromEntries(Object.entries(stored).filter(([key]) => {
    const [id, expiry] = key.split(':');
    return currentExpiry.has(id) && currentExpiry.get(id) === expiry;
  }));
  const pruned = Object.keys(log).length !== Object.keys(stored).length;
  const pending = pendingReminders(docs, log, today);

  if (pending.length === 0 || !notificationsGranted()) {
    if (pruned) await setSetting(NOTIFIED_KEY, log);
    return pending;
  }

  const updated = { ...log };
  const stamp = Date.now();
  for (const { doc, daysLeft, offsets } of pending) {
    new Notification(notificationTitle(doc, daysLeft), {
      body: t('notify.body'),
      tag: doc.id,
    });
    for (const d of offsets) updated[reminderKey(doc, d)] = stamp;
  }
  await setSetting(NOTIFIED_KEY, updated);
  return pending;
}

// --- Calendar export -------------------------------------------------------

// Builds an iCalendar file with one event on the expiry date and one alarm per reminder day.
// The event starts at 09:00 local time, so each alarm fires at 09:00 on its day.
export function buildIcs(doc, now = new Date()) {
  if (!doc.expiryDate) throw new Error(t('detail.noReminders'));

  const day = doc.expiryDate.replace(/-/g, '');
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const summary = escapeText(t('ics.summary', { title: doc.title }));
  const description = escapeText(t('ics.desc', { title: doc.title }));

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//LifeVault//Expiry reminders//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${doc.id}@lifevault`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${day}T090000`,
    `DTEND:${day}T100000`,
    `SUMMARY:${summary}`,
    `DESCRIPTION:${description}`,
  ];

  for (const d of [...doc.reminderDays].sort((a, b) => b - a)) {
    const alarm = escapeText(t(d === 1 ? 'notify.inDays.one' : 'notify.inDays.other', { title: doc.title, n: d }));
    lines.push(
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${alarm}`,
      `TRIGGER:-P${d}D`,
      'END:VALARM',
    );
  }

  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

function escapeText(value) {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}
