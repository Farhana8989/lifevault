// Reminder logic (PLAN.md section 7): which reminders are due, browser notifications,
// and the .ics calendar export.

import { listDocuments, getSetting, setSetting, isUnlocked } from './db.js';
import { getStatus, daysUntil, STATUS } from './status.js';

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
    const offsets = doc.reminderDays.filter((d) => daysLeft <= d && !log[`${doc.id}:${d}`]);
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
  if (daysLeft < 0) return `${doc.title} has expired`;
  if (daysLeft === 0) return `${doc.title} expires today`;
  if (daysLeft === 1) return `${doc.title} expires tomorrow`;
  return `${doc.title} expires in ${daysLeft} days`;
}

// Shows one notification per document that has new due reminders, then records them,
// so each reminder appears only once. Without permission nothing is recorded, and the
// reminders stay pending until the user turns notifications on.
export async function checkReminders(today = new Date()) {
  if (!isUnlocked()) return []; // Documents are unreadable while locked.

  const docs = await listDocuments();
  const log = (await getSetting(NOTIFIED_KEY, {})) ?? {};
  const pending = pendingReminders(docs, log, today);

  if (pending.length === 0 || !notificationsGranted()) return pending;

  const updated = { ...log };
  const stamp = Date.now();
  for (const { doc, daysLeft, offsets } of pending) {
    new Notification(notificationTitle(doc, daysLeft), {
      body: 'Open LifeVault for details.',
      tag: doc.id,
    });
    for (const d of offsets) updated[`${doc.id}:${d}`] = stamp;
  }
  await setSetting(NOTIFIED_KEY, updated);
  return pending;
}

// --- Calendar export -------------------------------------------------------

// Builds an iCalendar file with one event on the expiry date and one alarm per reminder day.
// The event starts at 09:00 local time, so each alarm fires at 09:00 on its day.
export function buildIcs(doc, now = new Date()) {
  if (!doc.expiryDate) throw new Error('This document has no expiry date.');

  const day = doc.expiryDate.replace(/-/g, '');
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const summary = escapeText(`${doc.title} expires`);
  const description = escapeText(`Renew or check ${doc.title} in LifeVault.`);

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
    lines.push(
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeText(`${doc.title} expires in ${d} day${d === 1 ? '' : 's'}`)}`,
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
