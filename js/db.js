// Data layer: Dexie schema, encryption at rest, and data access. UI modules call these functions and never touch IndexedDB.
//
// Documents and file contents are encrypted with a key derived from the PIN (PLAN.md section 8).
// Only category, expiryDate and updatedAt stay readable, so the indexes keep working.
// While unlocked, decrypted documents are held in memory. Locking clears both the key and the memory.

import Dexie from 'https://cdn.jsdelivr.net/npm/dexie@4.4.7/dist/dexie.mjs';
import { sealBytes, openBytes, sealJson, openJson } from './crypto.js';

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

// The key exists only while unlocked. It is never written to storage.
let sessionKey = null;
const documents = new Map();

export function isUnlocked() {
  return sessionKey !== null;
}

function requireUnlocked() {
  if (!sessionKey) throw new Error('LifeVault is locked.');
}

export function openDatabase() {
  return db.open();
}

// Decrypts every stored document into memory with a key that has already been verified against the PIN check.
export async function unlockDatabase(key) {
  const rows = await db.documents.toArray();
  const records = await Promise.all(rows.map((row) => openJson(key, row.iv, row.data)));
  documents.clear();
  for (const record of records) documents.set(record.id, record);
  sessionKey = key;
}

export function lockDatabase() {
  sessionKey = null;
  documents.clear();
}

// First-time PIN setup. Encrypts any plaintext rows left by earlier versions, and saves the salt and PIN check,
// all in one transaction. Nothing is written unless every row seals successfully.
export async function enableEncryption({ key, salt, check }) {
  const docRows = await db.documents.toArray();
  const fileRows = await db.files.toArray();

  // Seal before the transaction opens: awaiting crypto inside a transaction can commit it early.
  const sealedDocs = [];
  for (const row of docRows) sealedDocs.push(row.iv ? row : await sealDocumentRecord(key, row));
  const sealedFiles = [];
  for (const row of fileRows) sealedFiles.push(row.iv ? row : await sealLegacyFile(key, row));

  await db.transaction('rw', db.documents, db.files, db.settings, async () => {
    await db.documents.bulkPut(sealedDocs);
    await db.files.bulkPut(sealedFiles);
    await db.settings.put({ key: 'pinSalt', value: salt });
    await db.settings.put({ key: 'pinCheck', value: check });
  });

  await unlockDatabase(key);
}

export function listDocuments() {
  requireUnlocked();
  return [...documents.values()];
}

export function getDocument(id) {
  requireUnlocked();
  const doc = documents.get(id);
  return doc ? { ...doc } : undefined;
}

// Creates or updates a document. Missing fields get defaults; invalid input throws an Error.
export async function saveDocument(input) {
  requireUnlocked();
  const now = Date.now();
  const existing = input.id ? documents.get(input.id) : undefined;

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
  const sealed = await sealDocumentRecord(sessionKey, record);
  await db.documents.put(sealed);
  documents.set(record.id, record);
  return { ...record };
}

// Removes a document together with its attached files.
export async function deleteDocument(id) {
  requireUnlocked();
  await db.transaction('rw', db.documents, db.files, async () => {
    await db.files.where('docId').equals(id).delete();
    await db.documents.delete(id);
  });
  documents.delete(id);
}

export async function getSetting(key, fallback = null) {
  const row = await db.settings.get(key);
  return row === undefined ? fallback : row.value;
}

export async function setSetting(key, value) {
  await db.settings.put({ key, value });
}

// Adds the sample documents once, the first time the app is unlocked.
export async function seedSamplesIfNeeded() {
  requireUnlocked();
  if (await getSetting(SAMPLE_FLAG, false)) return;
  for (const sample of buildSamples(new Date())) {
    await saveDocument(sample);
  }
  await setSetting(SAMPLE_FLAG, true);
}

// Stores a file for a document. The file bytes and its name, type and size are encrypted separately.
export async function addFile({ docId, name, mimeType, blob }) {
  requireUnlocked();
  const doc = documents.get(docId);
  if (!doc) throw new Error('This document no longer exists.');

  const bytes = await blob.arrayBuffer();
  const content = await sealBytes(sessionKey, bytes);
  const meta = await sealJson(sessionKey, { name, mimeType, size: blob.size, createdAt: Date.now() });

  const row = {
    id: crypto.randomUUID(),
    docId,
    metaIv: meta.iv,
    meta: meta.data,
    iv: content.iv,
    data: content.data,
  };
  const updatedDoc = { ...doc, fileIds: [...doc.fileIds, row.id], updatedAt: Date.now() };
  const sealedDoc = await sealDocumentRecord(sessionKey, updatedDoc);

  await db.transaction('rw', db.documents, db.files, async () => {
    await db.files.put(row);
    await db.documents.put(sealedDoc);
  });
  documents.set(docId, updatedDoc);
  return { id: row.id, name, mimeType, size: blob.size };
}

export async function listFiles(docId) {
  requireUnlocked();
  const rows = await db.files.where('docId').equals(docId).toArray();
  const files = await Promise.all(rows.map((row) => openFileRow(sessionKey, row)));
  return files.sort((a, b) => a.createdAt - b.createdAt);
}

export async function removeFile(fileId) {
  requireUnlocked();
  const row = await db.files.get(fileId);
  if (!row) return;

  const doc = documents.get(row.docId);
  const sealedDoc = doc
    ? await sealDocumentRecord(sessionKey, {
      ...doc,
      fileIds: doc.fileIds.filter((id) => id !== fileId),
      updatedAt: Date.now(),
    })
    : null;

  await db.transaction('rw', db.documents, db.files, async () => {
    await db.files.delete(fileId);
    if (sealedDoc) await db.documents.put(sealedDoc);
  });

  if (doc) {
    documents.set(doc.id, { ...doc, fileIds: doc.fileIds.filter((id) => id !== fileId), updatedAt: Date.now() });
  }
}

// --- Encryption helpers ----------------------------------------------------

async function sealDocumentRecord(key, record) {
  const { iv, data } = await sealJson(key, record);
  return {
    id: record.id,
    category: record.category,
    expiryDate: record.expiryDate,
    updatedAt: record.updatedAt,
    iv,
    data,
  };
}

async function openFileRow(key, row) {
  const meta = await openJson(key, row.metaIv, row.meta);
  const bytes = await openBytes(key, row.iv, row.data);
  return {
    id: row.id,
    docId: row.docId,
    name: meta.name,
    mimeType: meta.mimeType,
    size: meta.size,
    createdAt: meta.createdAt,
    blob: new Blob([bytes], { type: meta.mimeType }),
  };
}

// Converts a file stored by an earlier, unencrypted version into the encrypted layout.
async function sealLegacyFile(key, row) {
  const bytes = await row.blob.arrayBuffer();
  const content = await sealBytes(key, bytes);
  const meta = await sealJson(key, {
    name: row.name,
    mimeType: row.mimeType,
    size: row.size,
    createdAt: row.createdAt,
  });
  return {
    id: row.id,
    docId: row.docId,
    metaIv: meta.iv,
    meta: meta.data,
    iv: content.iv,
    data: content.data,
  };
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
  const base = (fields) => ({
    notes: '',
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
