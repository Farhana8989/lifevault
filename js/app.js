// Entry point: opens the database, starts the theme and the PIN lock, and routes once unlocked.

import { openDatabase, getSetting, setSetting, seedSamplesIfNeeded, lockDatabase, isUnlocked } from './db.js';
import { startRouter, pauseRouter } from './router.js';
import { checkReminders, CHECK_INTERVAL_MS } from './reminders.js';
import {
  hasPin, renderSetupScreen, renderLockScreen, startAutoLock, markActivity, LOCK_EVENT,
} from './lock.js';
import * as dashboard from './ui/dashboard.js';
import * as documents from './ui/documents.js';
import * as form from './ui/form.js';
import * as detail from './ui/detail.js';
import * as settings from './ui/settings.js';

const THEME_KEY = 'lifevault.theme';

// Which bottom-nav item is highlighted for each route.
const NAV_FOR_ROUTE = {
  dashboard: 'dashboard',
  documents: 'documents',
  doc: 'documents',
  add: 'add',
  edit: 'add',
  settings: 'settings',
};

const views = {
  dashboard,
  documents,
  add: form,
  edit: form,
  doc: detail,
  settings,
};

const outlet = () => document.getElementById('app');

// The theme is stored in the settings table. localStorage mirrors it so the inline script in
// index.html can set the colours before first paint.
function readCachedTheme() {
  try {
    const value = localStorage.getItem(THEME_KEY);
    return value === 'dark' || value === 'light' ? value : null;
  } catch {
    return null;
  }
}

function writeCachedTheme(theme) {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Storage is blocked (private window, site data cleared). The theme still applies for this visit.
  }
}

function systemTheme() {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const button = document.getElementById('theme-toggle');
  const label = `Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`;
  button.setAttribute('aria-label', label);
  button.title = label;
  window.dispatchEvent(new Event('themechange'));
}

async function initTheme() {
  const saved = await getSetting('theme', null).catch(() => null);
  applyTheme(saved || readCachedTheme() || systemTheme());

  document.getElementById('theme-toggle').addEventListener('click', async () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    writeCachedTheme(next);
    await setSetting('theme', next).catch(() => {});
  });
}

function highlightNav(routeName) {
  const active = NAV_FOR_ROUTE[routeName];
  for (const link of document.querySelectorAll('.site-nav a[data-nav]')) {
    if (link.dataset.nav === active) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  }
}

// The service worker caches the app so it opens with no network. Failure is harmless: the app still works online.
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js').catch((error) => {
    console.warn('Offline support could not be enabled.', error);
  });
}

// --- Lock and unlock -------------------------------------------------------

function showLock() {
  lockDatabase();
  document.body.classList.add('is-locked');
  pauseRouter();
  renderLockScreen(outlet(), enterApp);
}

async function enterApp() {
  markActivity();
  await seedSamplesIfNeeded();
  document.body.classList.remove('is-locked');
  startRouter(outlet(), views, (route) => highlightNav(route.name));
  runReminderCheck();
}

function runReminderCheck() {
  checkReminders().catch((error) => console.error('Reminder check failed.', error));
}

// --- Boot ------------------------------------------------------------------

async function boot() {
  registerServiceWorker();

  try {
    await openDatabase();
  } catch (error) {
    console.error('LifeVault could not open its database.', error);
    outlet().textContent = 'LifeVault could not open its local storage. Check that your browser allows site data, then reload.';
    return;
  }

  await initTheme();

  window.addEventListener(LOCK_EVENT, () => {
    if (isUnlocked()) showLock();
  });
  startAutoLock();
  setInterval(runReminderCheck, CHECK_INTERVAL_MS);

  document.body.classList.add('is-locked');
  pauseRouter();
  if (await hasPin()) {
    showLock();
  } else {
    renderSetupScreen(outlet(), enterApp);
  }
}

boot();
