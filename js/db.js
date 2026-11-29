// Data layer: Dexie schema and data access. UI modules call these functions and never touch IndexedDB.
// Phase 7 will make this module encrypt records before they are stored.

import Dexie from 'https://cdn.jsdelivr.net/npm/dexie@4.4.7/dist/dexie.mjs';

const db = new Dexie('lifevault');

db.version(1).stores({
  documents: 'id, category, expiryDate, updatedAt',
  files: 'id, docId',
  family: 'id',
  settings: 'key',
});

const SAMPLE_FLAG = 'sampleDataSeeded';
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// Categories and their default reminder days (PLAN.md section 5).
export const DEFAULT_REMINDERS = {
  nid: [30, 7],
  passport: [180, 90, 30],
  licence: [60, 30, 7],
  vehicle: [30, 7, 1],
  insurance: [30, 7, 1],
  bill: [7, 3, 1],
  certificate: [30],
  other: [30, 7, 1],
};

export const CATEGORY_KEYS = Object.keys(DEFAULT_REMINDERS);

// Opens the database and seeds the sample documents on first run only.
export async function openDatabase() {
  await db.open();
  await db.transaction('rw', db.settings, db.documents, async () => {
    const seeded = await db.settings.get(SAMPLE_FLAG);
    if (!seeded) {
      await db.documents.bulkPut(buildSamples(new Date()));
      await db.settings.put({ key: SAMPLE_FLAG, value: true });
    }
  });
}

export function listDocuments() {
  return db.documents.toArray();
}

export function getDocument(id) {
  return db.documents.get(id);
}

// Creates or updates a document. Missing fields get defaults; invalid input throws an Error.
export async function saveDocument(input) {
  const now = Date.now();
  const existing = input.id ? await db.documents.get(input.id) : undefined;

  const record = {
    id: existing?.id ?? input.id ?? crypto.randomUUID(),
    title: (input.title ?? '').trim(),
    category: input.category,
    number: input.number ?? '',
    issuer: input.issuer ?? '',
    issueDate: input.issueDate || null,
    expiryDate: input.expiryDate || null,
    reminderDays: input.reminderDays ?? DEFAULT_REMINDERS[input.category] ?? DEFAULT_REMINDERS.other,
    fileIds: existing?.fileIds ?? [],
    notes: input.notes ?? '',
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  validate(record);
  await db.documents.put(record);
  return record;
}

// Removes a document together with its attached files.
export async function deleteDocument(id) {
  await db.transaction('rw', db.documents, db.files, async () => {
    await db.files.where('docId').equals(id).delete();
    await db.documents.delete(id);
  });
}

// Stores a file for a document and links it from the document's fileIds, in one transaction.
export async function addFile({ docId, name, mimeType, blob }) {
  const record = {
    id: crypto.randomUUID(),
    docId,
    name,
    mimeType,
    size: blob.size,
    blob,
    createdAt: Date.now(),
  };

  await db.transaction('rw', db.documents, db.files, async () => {
    const doc = await db.documents.get(docId);
    if (!doc) throw new Error('This document no longer exists.');
    await db.files.put(record);
    await db.documents.update(docId, { fileIds: [...doc.fileIds, record.id], updatedAt: Date.now() });
  });
  return record;
}

export function listFiles(docId) {
  return db.files.where('docId').equals(docId).sortBy('createdAt');
}

export async function removeFile(fileId) {
  await db.transaction('rw', db.documents, db.files, async () => {
    const file = await db.files.get(fileId);
    if (!file) return;
    await db.files.delete(fileId);
    const doc = await db.documents.get(file.docId);
    if (doc) {
      await db.documents.update(file.docId, { fileIds: doc.fileIds.filter((id) => id !== fileId), updatedAt: Date.now() });
    }
  });
}

export async function getSetting(key, fallback = null) {
  const row = await db.settings.get(key);
  return row === undefined ? fallback : row.value;
}

export async function setSetting(key, value) {
  await db.settings.put({ key, value });
}

function validate(doc) {
  if (!doc.title || doc.title.length > 80) {
    throw new Error('Title is required and must be 80 characters or fewer.');
  }
  if (!CATEGORY_KEYS.includes(doc.category)) {
    throw new Error('Choose a valid category.');
  }
  if (doc.notes.length > 1000) {
    throw new Error('Notes must be 1000 characters or fewer.');
  }
  for (const field of ['issueDate', 'expiryDate']) {
    if (doc[field] !== null && !DATE_PATTERN.test(doc[field])) {
      throw new Error(`${field} must be a YYYY-MM-DD date.`);
    }
  }
  if (doc.issueDate && doc.expiryDate && doc.expiryDate <= doc.issueDate) {
    throw new Error('Expiry date must be after the issue date.');
  }
}

// --- Sample data -----------------------------------------------------------

// Formats a date as YYYY-MM-DD in local time.
function toIsoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function daysFrom(today, offset) {
  const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
  return toIsoDate(date);
}

// Five fictional documents covering expired, due-soon, valid and no-expiry states.
function buildSamples(today) {
  const now = Date.now();
  const base = (fields) => ({
    fileIds: [],
    notes: '',
    createdAt: now,
    updatedAt: now,
    number: '',
    issuer: '',
    issueDate: null,
    ...fields,
    reminderDays: DEFAULT_REMINDERS[fields.category],
  });

  return [
    base({ id: crypto.randomUUID(), title: 'Passport', category: 'passport', number: 'A0000089', issuer: 'Sample Passport Office', issueDate: daysFrom(today, -1000), expiryDate: daysFrom(today, 200) }),
    base({ id: crypto.randomUUID(), title: 'National ID', category: 'nid', number: '1990123456789', issuer: 'Sample Election Office', expiryDate: daysFrom(today, 15) }),
    base({ id: crypto.randomUUID(), title: 'Driving licence', category: 'licence', number: 'DL-12-345678', issuer: 'Sample Transport Authority', issueDate: daysFrom(today, -700), expiryDate: daysFrom(today, -3) }),
    base({ id: crypto.randomUUID(), title: 'Car insurance', category: 'insurance', number: 'POL-99871', issuer: 'Sample Insurance Co.', issueDate: daysFrom(today, -340), expiryDate: daysFrom(today, 400) }),
    base({ id: crypto.randomUUID(), title: 'Internet bill', category: 'bill', issuer: 'Sample ISP', notes: 'Monthly subscription, auto-pay on.', expiryDate: null }),
  ];
}
