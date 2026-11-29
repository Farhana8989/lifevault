// Data layer: Dexie schema, encryption at rest, and data access. UI modules call these functions and never touch IndexedDB.
//
// Documents, family members and file contents are encrypted with a key derived from the PIN (PLAN.md section 8).
// Only category, expiryDate and updatedAt stay readable on documents, so the indexes keep working.
// While unlocked, decrypted records live in memory. Locking clears both the key and the memory.

import Dexie from 'https://cdn.jsdelivr.net/npm/dexie@4.4.7/dist/dexie.mjs';
import { sealBytes, openBytes, sealJson, openJson } from './crypto.js';
import { t } from './i18n.js';

const db = new Dexie('lifevault');

db.version(1).stores({
  documents: 'id, category, expiryDate, updatedAt',
  files: 'id, docId',
  family: 'id',
  settings: 'key',
});

const SAMPLE_FLAG = 'sampleDataSeeded';
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// Settings that a backup carries. PIN material and lock state never leave the device.
const BACKUP_SETTINGS = ['theme', 'lockMinutes'];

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
const family = new Map();

export function isUnlocked() {
  return sessionKey !== null;
}

function requireUnlocked() {
  if (!sessionKey) throw new Error(t('err.locked'));
}

export function openDatabase() {
  return db.open();
}

export function closeDatabase() {
  lockDatabase();
  db.close();
}

// Decrypts every stored document and family member into memory with a key that has already been verified.
export async function unlockDatabase(key) {
  const [docRows, familyRows] = await Promise.all([db.documents.toArray(), db.family.toArray()]);
  const records = await Promise.all(docRows.map((row) => openJson(key, row.iv, row.data)));
  const members = await Promise.all(familyRows.map((row) => openJson(key, row.iv, row.data)));

  documents.clear();
  for (const record of records) documents.set(record.id, record);
  family.clear();
  for (const member of members) family.set(member.id, member);
  sessionKey = key;
}

export function lockDatabase() {
  sessionKey = null;
  documents.clear();
  family.clear();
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
  for (const row of fileRows) sealedFiles.push(row.iv ? row : await sealFileRecord(key, row));

  await db.transaction('rw', db.documents, db.files, db.settings, async () => {
    await db.documents.bulkPut(sealedDocs);
    await db.files.bulkPut(sealedFiles);
    await db.settings.put({ key: 'pinSalt', value: salt });
    await db.settings.put({ key: 'pinCheck', value: check });
  });

  await unlockDatabase(key);
}

// Changes the PIN. Every document, family member and file is re-sealed with the new key in one transaction.
export async function rekeyDatabase({ key, salt, check }) {
  requireUnlocked();
  const sealedDocs = [];
  for (const doc of documents.values()) sealedDocs.push(await sealDocumentRecord(key, doc));
  const sealedMembers = [];
  for (const member of family.values()) sealedMembers.push(await sealFamilyRecord(key, member));
  const sealedFiles = [];
  for (const file of await listAllFiles()) sealedFiles.push(await sealFileRecord(key, file));

  await db.transaction('rw', db.documents, db.files, db.family, db.settings, async () => {
    await db.documents.clear();
    await db.files.clear();
    await db.family.clear();
    await db.documents.bulkPut(sealedDocs);
    await db.family.bulkPut(sealedMembers);
    await db.files.bulkPut(sealedFiles);
    await db.settings.put({ key: 'pinSalt', value: salt });
    await db.settings.put({ key: 'pinCheck', value: check });
  });

  sessionKey = key;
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

// Removes a document, its attached files, and its place in any family member's shared list.
export async function deleteDocument(id) {
  requireUnlocked();
  const sharers = [...family.values()]
    .filter((member) => member.sharedDocIds.includes(id))
    .map((member) => ({ ...member, sharedDocIds: member.sharedDocIds.filter((docId) => docId !== id) }));
  const sealedSharers = [];
  for (const member of sharers) sealedSharers.push(await sealFamilyRecord(sessionKey, member));

  await db.transaction('rw', db.documents, db.files, db.family, async () => {
    await db.files.where('docId').equals(id).delete();
    await db.documents.delete(id);
    if (sealedSharers.length) await db.family.bulkPut(sealedSharers);
  });

  documents.delete(id);
  for (const member of sharers) family.set(member.id, member);
}

export function listFamily() {
  requireUnlocked();
  return [...family.values()];
}

export async function saveFamilyMember(input) {
  requireUnlocked();
  const member = {
    id: input.id ?? crypto.randomUUID(),
    name: (input.name ?? '').trim(),
    relation: (input.relation ?? '').trim(),
    phone: (input.phone ?? '').trim(),
    sharedDocIds: input.sharedDocIds ?? [],
  };
  if (!member.name || member.name.length > 80) {
    throw new Error(t('err.familyName'));
  }

  const sealed = await sealFamilyRecord(sessionKey, member);
  await db.family.put(sealed);
  family.set(member.id, member);
  return { ...member };
}

export async function deleteFamilyMember(id) {
  requireUnlocked();
  await db.family.delete(id);
  family.delete(id);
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

// Stores a file for a document. The bytes and the name, type and size are encrypted separately.
export async function addFile({ docId, name, mimeType, blob }) {
  requireUnlocked();
  const doc = documents.get(docId);
  if (!doc) throw new Error(t('err.docGone'));

  const file = { id: crypto.randomUUID(), docId, name, mimeType, size: blob.size, createdAt: Date.now(), blob };
  const sealedFile = await sealFileRecord(sessionKey, file);
  const updatedDoc = { ...doc, fileIds: [...doc.fileIds, file.id], updatedAt: Date.now() };
  const sealedDoc = await sealDocumentRecord(sessionKey, updatedDoc);

  await db.transaction('rw', db.documents, db.files, async () => {
    await db.files.put(sealedFile);
    await db.documents.put(sealedDoc);
  });
  documents.set(docId, updatedDoc);
  return { id: file.id, name, mimeType, size: file.size };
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
  const updatedDoc = doc
    ? { ...doc, fileIds: doc.fileIds.filter((id) => id !== fileId), updatedAt: Date.now() }
    : null;
  const sealedDoc = updatedDoc ? await sealDocumentRecord(sessionKey, updatedDoc) : null;

  await db.transaction('rw', db.documents, db.files, async () => {
    await db.files.delete(fileId);
    if (sealedDoc) await db.documents.put(sealedDoc);
  });
  if (updatedDoc) documents.set(updatedDoc.id, updatedDoc);
}

// --- Backup support --------------------------------------------------------

// Returns decrypted data for a backup. docIds limits it to a set of documents (an emergency pack),
// which then carries no family list and no settings.
export async function buildPayload({ docIds = null } = {}) {
  requireUnlocked();
  const keep = (id) => !docIds || docIds.includes(id);

  const docs = [...documents.values()].filter((doc) => keep(doc.id));
  const docIdSet = new Set(docs.map((doc) => doc.id));
  const files = (await listAllFiles()).filter((file) => docIdSet.has(file.docId));

  const settings = {};
  if (!docIds) {
    for (const key of BACKUP_SETTINGS) {
      const value = await getSetting(key);
      if (value !== null) settings[key] = value;
    }
  }

  return {
    documents: docs,
    files,
    family: docIds ? [] : [...family.values()],
    settings,
  };
}

// Writes a backup into the store. 'replace' clears documents, files and family members first.
// 'merge' adds documents and members, overwriting any with the same id.
export async function importPayload(payload, mode = 'replace') {
  requireUnlocked();
  const docs = payload.documents.map(normalizeDocument);
  for (const doc of docs) validate(doc);

  const sealedDocs = [];
  for (const doc of docs) sealedDocs.push(await sealDocumentRecord(sessionKey, doc));
  const sealedFiles = [];
  for (const file of payload.files) sealedFiles.push(await sealFileRecord(sessionKey, file));
  const sealedMembers = [];
  for (const member of payload.family) sealedMembers.push(await sealFamilyRecord(sessionKey, member));

  await db.transaction('rw', db.documents, db.files, db.family, db.settings, async () => {
    if (mode === 'replace') {
      await db.documents.clear();
      await db.files.clear();
      await db.family.clear();
    }
    await db.documents.bulkPut(sealedDocs);
    await db.files.bulkPut(sealedFiles);
    await db.family.bulkPut(sealedMembers);
    for (const [key, value] of Object.entries(payload.settings ?? {})) {
      if (BACKUP_SETTINGS.includes(key)) await db.settings.put({ key, value });
    }
    // Restored data replaces the sample documents, so they must not come back.
    await db.settings.put({ key: SAMPLE_FLAG, value: true });
  });

  if (mode === 'replace') {
    documents.clear();
    family.clear();
  }
  for (const doc of docs) documents.set(doc.id, doc);
  for (const member of payload.family) family.set(member.id, member);
}

async function listAllFiles() {
  const rows = await db.files.toArray();
  return Promise.all(rows.map((row) => openFileRow(sessionKey, row)));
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

async function sealFamilyRecord(key, member) {
  const { iv, data } = await sealJson(key, member);
  return { id: member.id, iv, data };
}

// Seals a file. Accepts a decrypted file object or a legacy row, which both carry a blob.
async function sealFileRecord(key, file) {
  const bytes = await file.blob.arrayBuffer();
  const content = await sealBytes(key, bytes);
  const meta = await sealJson(key, {
    name: file.name,
    mimeType: file.mimeType,
    size: file.size,
    createdAt: file.createdAt,
  });
  return {
    id: file.id,
    docId: file.docId,
    metaIv: meta.iv,
    meta: meta.data,
    iv: content.iv,
    data: content.data,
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

// Fills in missing or mistyped fields from a backup, so a malformed file cannot break the views later.
function normalizeDocument(doc) {
  const category = CATEGORY_KEYS.includes(doc.category) ? doc.category : 'other';
  return {
    id: String(doc.id),
    title: typeof doc.title === 'string' ? doc.title.trim() : '',
    category,
    number: typeof doc.number === 'string' ? doc.number : '',
    issuer: typeof doc.issuer === 'string' ? doc.issuer : '',
    issueDate: doc.issueDate || null,
    expiryDate: doc.expiryDate || null,
    reminderDays: Array.isArray(doc.reminderDays) ? doc.reminderDays.filter((d) => Number.isInteger(d) && d > 0) : DEFAULT_REMINDERS[category],
    fileIds: Array.isArray(doc.fileIds) ? doc.fileIds.map(String) : [],
    notes: typeof doc.notes === 'string' ? doc.notes : '',
    createdAt: Number(doc.createdAt) || Date.now(),
    updatedAt: Number(doc.updatedAt) || Date.now(),
  };
}

function validate(doc) {
  if (!doc.title || doc.title.length > 80) {
    throw new Error(t('err.titleRequired'));
  }
  if (!CATEGORY_KEYS.includes(doc.category)) {
    throw new Error(t('err.category'));
  }
  if (doc.notes.length > 1000) {
    throw new Error(t('err.notes'));
  }
  for (const field of ['issueDate', 'expiryDate']) {
    if (doc[field] !== null && !DATE_PATTERN.test(doc[field])) {
      throw new Error(t('err.dateFormat'));
    }
  }
  if (doc.issueDate && doc.expiryDate && doc.expiryDate <= doc.issueDate) {
    throw new Error(t('err.expiryAfterIssue'));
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
