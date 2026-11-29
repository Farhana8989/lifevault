// Encrypted backups (PLAN.md section 9) and emergency packs for family members.
//
// A backup is a .lvault file: a JSON envelope { app, version, createdAt, kind, salt, iv, data }.
// `data` is AES-GCM ciphertext of the full contents, sealed with a key derived from a backup password.
// The backup password is separate from the PIN, so a backup can restore data onto a device with a new PIN.

import { deriveKey, newSalt, sealBytes, openBytes, encodeText, decodeText } from './crypto.js';
import { buildPayload, importPayload } from './db.js';
import { t } from './i18n.js';

// Raised from 8 in Phase 9. A backup file can be copied and attacked offline, so it needs a longer password than the PIN.
export const MIN_BACKUP_PASSWORD = 12;

const APP = 'lifevault';
const VERSION = 1;
const SAFE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

function safeMimeType(type) {
  return SAFE_MIME_TYPES.has(type) ? type : 'application/octet-stream';
}

// Returns a message if the password is not acceptable, or null if it is.
export function backupPasswordProblem(password, confirm) {
  if (password.length < MIN_BACKUP_PASSWORD) {
    return t('backup.pwShort', { min: MIN_BACKUP_PASSWORD });
  }
  if (password !== confirm) return t('backup.pwMismatch');
  return null;
}

// Builds an encrypted backup. With docIds it builds an emergency pack for just those documents.
export async function createBackup(password, { docIds = null } = {}) {
  const payload = await buildPayload({ docIds });

  const plain = {
    documents: payload.documents,
    family: payload.family,
    settings: payload.settings,
    files: await Promise.all(payload.files.map(async (file) => ({
      id: file.id,
      docId: file.docId,
      name: file.name,
      mimeType: file.mimeType,
      size: file.size,
      createdAt: file.createdAt,
      data: toBase64(new Uint8Array(await file.blob.arrayBuffer())),
    }))),
  };

  const salt = newSalt();
  const key = await deriveKey(password, salt);
  const sealed = await sealBytes(key, encodeText(JSON.stringify(plain)));

  const envelope = {
    app: APP,
    version: VERSION,
    createdAt: new Date().toISOString(),
    kind: docIds ? 'emergency' : 'full',
    salt: toBase64(salt),
    iv: toBase64(sealed.iv),
    data: toBase64(new Uint8Array(sealed.data)),
  };
  return new Blob([JSON.stringify(envelope)], { type: 'application/json' });
}

// Reads and decrypts a backup without writing anything. Throws a readable error for a wrong password or a damaged file.
export async function readBackup(file, password) {
  let envelope;
  try {
    envelope = JSON.parse(await file.text());
  } catch {
    throw new Error(t('backup.notBackup'));
  }
  if (envelope.app !== APP || envelope.version !== VERSION) {
    throw new Error(t('backup.notBackup'));
  }

  const key = await deriveKey(password, fromBase64(envelope.salt));
  let plain;
  try {
    plain = JSON.parse(decodeText(await openBytes(key, fromBase64(envelope.iv), fromBase64(envelope.data))));
  } catch {
    throw new Error(t('backup.wrongPw'));
  }

  return {
    kind: envelope.kind,
    payload: {
      documents: plain.documents,
      family: plain.family,
      settings: plain.settings,
      files: plain.files.map((entry) => ({
        id: entry.id,
        docId: entry.docId,
        name: entry.name,
        size: entry.size,
        createdAt: entry.createdAt,
        // Only photo and PDF types may render in the app's origin. Anything else is stored as an opaque download.
        mimeType: safeMimeType(entry.mimeType),
        blob: new Blob([fromBase64(entry.data)], { type: safeMimeType(entry.mimeType) }),
      })),
    },
  };
}

// Restores a backup. A full backup replaces everything on this device, so it needs allowReplace.
// An emergency pack only adds or updates its documents.
export async function restoreBackup(file, password, { allowReplace = false } = {}) {
  const { kind, payload } = await readBackup(file, password);
  if (kind !== 'emergency' && !allowReplace) {
    throw new Error(t('backup.confirmReplace'));
  }
  await importPayload(payload, kind === 'emergency' ? 'merge' : 'replace');
  return { kind, documents: payload.documents.length, files: payload.files.length };
}

export function backupFileName(kind, date = new Date()) {
  const day = date.toISOString().slice(0, 10);
  return kind === 'emergency' ? `lifevault-emergency-${day}.lvault` : `lifevault-backup-${day}.lvault`;
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Converts in chunks so large files do not overflow the call stack.
function toBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function fromBase64(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
