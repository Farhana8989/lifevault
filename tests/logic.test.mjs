// Unit tests for the pure logic: expiry rules, translations, formatting and encryption.
// Run with: node --test tests/

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { getStatus, daysUntil, countdownText, sortByExpiry, countByStatus, reminderKey, STATUS } from '../js/status.js';
import { t, tp, setLanguage } from '../js/i18n.js';
import { reminderSummary } from '../js/ui/format.js';
import { deriveKey, newSalt, sealBytes, openBytes, sealJson, openJson, encodeText, decodeText } from '../js/crypto.js';

// Local-date helper, so tests do not depend on the machine's time zone.
const day = (y, m, d) => new Date(y, m - 1, d, 12, 0, 0);
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const TODAY = day(2026, 11, 29);

// --- Expiry status (PLAN.md section 6) ---------------------------------------

test('a document that passed its expiry date is expired', () => {
  const info = getStatus({ expiryDate: iso(2026, 11, 26), reminderDays: [30] }, TODAY);
  assert.equal(info.key, STATUS.EXPIRED);
  assert.equal(info.daysLeft, -3);
});

test('expiring today counts as due, not valid', () => {
  const info = getStatus({ expiryDate: iso(2026, 11, 29), reminderDays: [1] }, TODAY);
  assert.equal(info.key, STATUS.DUE);
  assert.equal(info.daysLeft, 0);
});

test('the due window includes exactly the longest reminder offset', () => {
  const doc = { expiryDate: iso(2026, 12, 29), reminderDays: [30, 7, 1] }; // 30 days away
  assert.equal(getStatus(doc, TODAY).key, STATUS.DUE);
  const further = { expiryDate: iso(2026, 12, 30), reminderDays: [30, 7, 1] }; // 31 days away
  assert.equal(getStatus(further, TODAY).key, STATUS.VALID);
});

test('a document with no expiry date has no status countdown', () => {
  const info = getStatus({ expiryDate: null, reminderDays: [30] }, TODAY);
  assert.equal(info.key, STATUS.NONE);
  assert.equal(info.daysLeft, null);
});

test('an empty reminder list makes a document due only on the expiry day', () => {
  assert.equal(getStatus({ expiryDate: iso(2026, 12, 15), reminderDays: [] }, TODAY).key, STATUS.VALID);
  assert.equal(getStatus({ expiryDate: iso(2026, 11, 29), reminderDays: [] }, TODAY).key, STATUS.DUE);
});

test('daysUntil counts calendar days across a month and a year boundary', () => {
  assert.equal(daysUntil(iso(2027, 1, 1), TODAY), 33);
  assert.equal(daysUntil(iso(2026, 11, 28), TODAY), -1);
});

test('daysUntil is exact across the daylight-saving change', () => {
  // 2026-03-29 is a common DST switch day in Europe; a day count must still be whole.
  assert.equal(daysUntil(iso(2026, 4, 5), day(2026, 3, 25)), 11);
});

test('countdown text reads naturally at each boundary', () => {
  assert.equal(countdownText({ key: 'expired', daysLeft: -1 }), 'Expired yesterday');
  assert.equal(countdownText({ key: 'expired', daysLeft: -3 }), 'Expired 3 days ago');
  assert.equal(countdownText({ key: 'due', daysLeft: 0 }), 'Expires today');
  assert.equal(countdownText({ key: 'due', daysLeft: 1 }), 'Expires tomorrow');
  assert.equal(countdownText({ key: 'valid', daysLeft: 15 }), '15 days left');
  assert.equal(countdownText({ key: 'none', daysLeft: null }), 'Does not expire');
});

test('sorting puts expired first and documents without expiry last', () => {
  const docs = [
    { title: 'none', expiryDate: null, reminderDays: [] },
    { title: 'later', expiryDate: iso(2027, 6, 1), reminderDays: [30] },
    { title: 'expired', expiryDate: iso(2026, 11, 1), reminderDays: [30] },
    { title: 'soon', expiryDate: iso(2026, 12, 10), reminderDays: [30] },
  ];
  assert.deepEqual(sortByExpiry(docs, TODAY).map((d) => d.title), ['expired', 'soon', 'later', 'none']);
});

test('a renewed document gets fresh reminder keys, so its reminders fire again', () => {
  const before = { id: 'abc', expiryDate: iso(2026, 12, 14) };
  const after = { id: 'abc', expiryDate: iso(2027, 12, 14) };
  // Reminders already sent for the old expiry must not block the new one.
  const log = { [reminderKey(before, 30)]: 1 };
  assert.equal(log[reminderKey(after, 30)], undefined);
  assert.notEqual(reminderKey(before, 30), reminderKey(after, 30));
});

test('counts add up to the number of documents', () => {
  const docs = [
    { expiryDate: iso(2026, 11, 1), reminderDays: [30] },
    { expiryDate: iso(2026, 12, 10), reminderDays: [30] },
    { expiryDate: iso(2028, 1, 1), reminderDays: [30] },
    { expiryDate: null, reminderDays: [] },
  ];
  const counts = countByStatus(docs, TODAY);
  assert.deepEqual(counts, { expired: 1, due: 1, valid: 1, none: 1 });
});

// --- Translations (PLAN.md section 10, Phase 10) ----------------------------

// Parse the dictionary out of the module source, so the test sees every key in both languages.
import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('../js/i18n.js', import.meta.url), 'utf8');
const enKeys = [...source.matchAll(/'([\w.]+)':/g)].map((m) => m[1]);

test('every English string has a Bangla translation', () => {
  const bnBlock = source.slice(source.indexOf('bn: {'));
  const bnKeys = new Set([...bnBlock.matchAll(/'([\w.]+)':/g)].map((m) => m[1]));
  const enBlock = source.slice(source.indexOf('en: {'), source.indexOf('bn: {'));
  const enOnly = [...enBlock.matchAll(/'([\w.]+)':/g)].map((m) => m[1]).filter((k) => !bnKeys.has(k));
  assert.deepEqual(enOnly, [], `missing Bangla keys: ${enOnly.join(', ')}`);
});

test('no key is defined twice in English', () => {
  const enBlock = source.slice(source.indexOf('en: {'), source.indexOf('bn: {'));
  const keys = [...enBlock.matchAll(/'([\w.]+)':/g)].map((m) => m[1]);
  const dupes = keys.filter((k, i) => keys.indexOf(k) !== i);
  assert.deepEqual(dupes, [], `duplicate keys: ${dupes.join(', ')}`);
});

test('placeholders are filled and missing keys show the key itself', () => {
  setLanguage('en');
  assert.equal(t('countdown.daysLeft', { n: 5 }), '5 days left');
  assert.equal(t('no.such.key'), 'no.such.key');
});

test('plural forms pick the right string', () => {
  setLanguage('en');
  assert.equal(tp('day', 1), '1 day');
  assert.equal(tp('day', 4), '4 days');
  assert.equal(tp('doc', 0), '0 documents');
});

test('reminder summaries list the longest offset first', () => {
  setLanguage('en');
  assert.equal(reminderSummary([7, 30, 1]), '30 days, 7 days, 1 day');
});

// --- Encryption (PLAN.md section 8) -----------------------------------------

test('PBKDF2 gives the same key for the same PIN and salt', async () => {
  const salt = newSalt();
  const a = await deriveKey('482915', salt);
  const b = await deriveKey('482915', salt);
  const sealed = await sealBytes(a, encodeText('hello'));
  const opened = decodeText(await openBytes(b, sealed.iv, sealed.data));
  assert.equal(opened, 'hello');
});

test('a wrong PIN cannot open sealed data', async () => {
  const salt = newSalt();
  const right = await deriveKey('482915', salt);
  const wrong = await deriveKey('482916', salt);
  const sealed = await sealJson(right, { title: 'Passport' });
  await assert.rejects(() => openJson(wrong, sealed.iv, sealed.data));
});

test('each seal uses a fresh IV, so equal plaintext gives different ciphertext', async () => {
  const key = await deriveKey('482915', newSalt());
  const one = await sealBytes(key, encodeText('same'));
  const two = await sealBytes(key, encodeText('same'));
  assert.notDeepEqual(new Uint8Array(one.iv), new Uint8Array(two.iv));
  assert.notDeepEqual(new Uint8Array(one.data), new Uint8Array(two.data));
});

test('tampered ciphertext is rejected rather than read', async () => {
  const key = await deriveKey('482915', newSalt());
  const sealed = await sealBytes(key, encodeText('secret'));
  const tampered = new Uint8Array(sealed.data);
  tampered[0] ^= 0xff;
  await assert.rejects(() => openBytes(key, sealed.iv, tampered));
});
