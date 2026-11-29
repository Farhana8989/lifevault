// PIN lock (PLAN.md section 8): first-time setup, the lock screen, wrong-PIN throttling, and auto-lock.

import {
  getSetting, setSetting, enableEncryption, rekeyDatabase, unlockDatabase, isUnlocked,
} from './db.js';
import { deriveKey, newSalt, sealBytes, openBytes, encodeText, decodeText } from './crypto.js';
import { el } from './ui/dom.js';

export const LOCK_EVENT = 'lifevault:lock';
export const LOCK_OPTIONS = [1, 5, 15, 30];
export const DEFAULT_LOCK_MINUTES = 5;

export const MIN_PIN_LENGTH = 8;
const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 30000;
const CHECK_TEXT = 'lifevault-pin-check';
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'touchstart'];
const IDLE_POLL_MS = 15000;

export function hasPin() {
  return getSetting('pinSalt').then((salt) => Boolean(salt));
}

// Returns a message if the PIN is not acceptable, or null if it is.
export function pinProblem(pin) {
  if (!/^\d+$/.test(pin) || pin.length < MIN_PIN_LENGTH) {
    return `Use at least ${MIN_PIN_LENGTH} digits.`;
  }
  return null;
}

async function makePinMaterial(pin) {
  const salt = newSalt();
  const key = await deriveKey(pin, salt);
  const check = await sealBytes(key, encodeText(CHECK_TEXT));
  return { key, salt, check };
}

// Derives the key, proves it with the PIN check value, and encrypts the store. Also unlocks it.
export async function createPin(pin) {
  await enableEncryption(await makePinMaterial(pin));
}

// Re-encrypts everything under a new PIN. Returns false if the current PIN is wrong.
export async function changePin(currentPin, newPin) {
  const current = await keyForPin(currentPin);
  if (!current) return false;
  await rekeyDatabase(await makePinMaterial(newPin));
  return true;
}

async function keyForPin(pin) {
  const salt = await getSetting('pinSalt');
  const check = await getSetting('pinCheck');
  if (!salt || !check) return null;

  const key = await deriveKey(pin, salt);
  try {
    const plain = decodeText(await openBytes(key, check.iv, check.data));
    return plain === CHECK_TEXT ? key : null;
  } catch {
    return null;
  }
}

// Returns { ok: true } or { ok: false, retryInMs }. After MAX_ATTEMPTS wrong PINs, each further attempt waits LOCKOUT_MS.
export async function tryUnlock(pin) {
  const lockedUntil = await getSetting('lockoutUntil', 0);
  const waitMs = lockedUntil - Date.now();
  if (waitMs > 0) return { ok: false, retryInMs: waitMs };

  const key = await keyForPin(pin);
  if (key) {
    await setSetting('failedAttempts', 0);
    await setSetting('lockoutUntil', 0);
    await unlockDatabase(key);
    return { ok: true };
  }

  const failed = (await getSetting('failedAttempts', 0)) + 1;
  await setSetting('failedAttempts', failed);
  if (failed >= MAX_ATTEMPTS) {
    await setSetting('lockoutUntil', Date.now() + LOCKOUT_MS);
    return { ok: false, retryInMs: LOCKOUT_MS };
  }
  return { ok: false, retryInMs: 0 };
}

// --- Screens ---------------------------------------------------------------

export function renderSetupScreen(outlet, onCreated) {
  const message = el('div', { class: 'form-error', role: 'alert', tabindex: -1, hidden: true });
  const pinInput = pinField('new-pin', 'PIN');
  const confirmInput = pinField('confirm-pin', 'Confirm PIN');
  const submit = el('button', { type: 'submit', class: 'btn btn-primary', text: 'Create PIN' });

  const show = (text) => {
    message.textContent = text;
    message.hidden = false;
    message.focus();
  };

  const form = el('form', {
    class: 'lock-form', novalidate: true,
    on: {
      submit: async (event) => {
        event.preventDefault();
        message.hidden = true;
        const pin = pinInput.value.trim();
        const problem = pinProblem(pin);
        if (problem) {
          show(problem);
          return;
        }
        if (pin !== confirmInput.value.trim()) {
          show('The two PINs do not match.');
          return;
        }

        submit.disabled = true;
        submit.textContent = 'Setting up encryption…';
        try {
          await createPin(pin);
          onCreated();
        } catch (error) {
          show(error.message || 'Encryption could not be set up. Try again.');
          submit.disabled = false;
          submit.textContent = 'Create PIN';
        }
      },
    },
  },
    fieldRow('new-pin', 'Choose a PIN', pinInput, `At least ${MIN_PIN_LENGTH} digits.`),
    fieldRow('confirm-pin', 'Confirm PIN', confirmInput),
    message,
    submit,
  );

  outlet.replaceChildren(
    el('section', { class: 'lock-screen' },
      el('h1', { text: 'Protect your documents' }),
      el('p', { class: 'muted', text: 'Your documents and files are encrypted with this PIN. The PIN is never stored, and a forgotten PIN cannot be recovered. Keep it somewhere safe.' }),
      form,
    ),
  );
  pinInput.focus();
}

export async function renderLockScreen(outlet, onUnlocked) {
  const message = el('div', { class: 'form-error', role: 'alert', tabindex: -1, hidden: true });
  const pinInput = pinField('pin', 'PIN');
  const submit = el('button', { type: 'submit', class: 'btn btn-primary', text: 'Unlock' });
  let timer = null;

  const show = (text) => {
    message.textContent = text;
    message.hidden = false;
  };

  const lockout = (ms) => {
    clearInterval(timer);
    const until = Date.now() + ms;
    pinInput.disabled = true;
    submit.disabled = true;
    const tick = () => {
      const seconds = Math.ceil((until - Date.now()) / 1000);
      if (seconds <= 0) {
        clearInterval(timer);
        pinInput.disabled = false;
        submit.disabled = false;
        message.hidden = true;
        pinInput.focus();
        return;
      }
      show(`Too many wrong attempts. Try again in ${seconds} second${seconds === 1 ? '' : 's'}.`);
    };
    tick();
    timer = setInterval(tick, 1000);
  };

  const form = el('form', {
    class: 'lock-form', novalidate: true,
    on: {
      submit: async (event) => {
        event.preventDefault();
        message.hidden = true;
        const pin = pinInput.value.trim();
        if (!/^\d+$/.test(pin)) {
          show('Enter your PIN using digits only.');
          return;
        }

        submit.disabled = true;
        const result = await tryUnlock(pin);
        pinInput.value = '';
        if (result.ok) {
          clearInterval(timer);
          onUnlocked();
          return;
        }
        if (result.retryInMs > 0) {
          lockout(result.retryInMs);
        } else {
          show('That PIN is not correct.');
          submit.disabled = false;
        }
        pinInput.focus();
      },
    },
  },
    fieldRow('pin', 'PIN', pinInput),
    message,
    submit,
  );

  outlet.replaceChildren(
    el('section', { class: 'lock-screen' },
      el('h1', { text: 'LifeVault is locked' }),
      el('p', { class: 'muted', text: 'Enter your PIN to see your documents.' }),
      form,
    ),
  );

  const remaining = (await getSetting('lockoutUntil', 0)) - Date.now();
  if (remaining > 0) lockout(remaining);
  else pinInput.focus();
}

function pinField(id, label) {
  return el('input', {
    id,
    type: 'password',
    inputmode: 'numeric',
    pattern: '[0-9]*',
    autocomplete: id === 'pin' ? 'current-password' : 'new-password',
    class: 'pin-input',
    'aria-label': label,
  });
}

function fieldRow(id, label, control, hint) {
  return el('div', { class: 'field' },
    el('label', { for: id, text: label }),
    control,
    hint ? el('p', { class: 'field-hint', text: hint }) : null,
  );
}

// --- Auto-lock -------------------------------------------------------------

let lastActivity = Date.now();

export function markActivity() {
  lastActivity = Date.now();
}

// Fires LOCK_EVENT once the user has been idle for the configured number of minutes.
export function startAutoLock() {
  for (const type of ACTIVITY_EVENTS) {
    window.addEventListener(type, markActivity, { passive: true });
  }
  setInterval(async () => {
    if (!isUnlocked()) return;
    const minutes = await getSetting('lockMinutes', DEFAULT_LOCK_MINUTES);
    if (Date.now() - lastActivity >= minutes * 60000) {
      window.dispatchEvent(new Event(LOCK_EVENT));
    }
  }, IDLE_POLL_MS);
}
