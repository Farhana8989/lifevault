// Encryption primitives: PBKDF2-SHA-256 turns the PIN into an AES-GCM 256 key, and AES-GCM seals data.
// Keys are created non-extractable, so page code cannot read the raw key bytes.

const PBKDF2_ITERATIONS = 310000;
const SALT_BYTES = 16;
const IV_BYTES = 12;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function randomBytes(length) {
  return crypto.getRandomValues(new Uint8Array(length));
}

export function newSalt() {
  return randomBytes(SALT_BYTES);
}

export async function deriveKey(pin, salt) {
  const material = await crypto.subtle.importKey(
    'raw',
    encoder.encode(pin),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

// Seals raw bytes. Every call uses a fresh random IV.
export async function sealBytes(key, bytes) {
  const iv = randomBytes(IV_BYTES);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);
  return { iv, data };
}

export async function openBytes(key, iv, data) {
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
}

export function sealJson(key, value) {
  return sealBytes(key, encoder.encode(JSON.stringify(value)));
}

export async function openJson(key, iv, data) {
  return JSON.parse(decoder.decode(await openBytes(key, iv, data)));
}

export function encodeText(text) {
  return encoder.encode(text);
}

export function decodeText(bytes) {
  return decoder.decode(bytes);
}
