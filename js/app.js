// Entry point: opens the database, sets the language, starts the theme and the PIN lock, and routes once unlocked.

import { openDatabase, getSetting, setSetting, seedSamplesIfNeeded, lockDatabase, isUnlocked } from './db.js';
import { startRouter, pauseRouter } from './router.js';
import { checkReminders, CHECK_INTERVAL_MS } from './reminders.js';
import {
  hasPin, renderSetupScreen, renderLockScreen, startAutoLock, markActivity, LOCK_EVENT,
} from './lock.js';
import { t, setLanguage, detectLanguage, applyStaticStrings } from './i18n.js';
import { initInstall } from './install.js';
import * as dashboard from './ui/dashboard.js';
import * as documents from './ui/documents.js';
import * as form from './ui/form.js';
import * as detail from './ui/detail.js';
import * as settings from './ui/settings.js';

const THEME_KEY = 'lifevault.theme';
const LANGUAGE_EVENT = settings.LANGUAGE_EVENT;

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
  const label = theme === 'dark' ? t('theme.toLight') : t('theme.toDark');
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

// --- Language --------------------------------------------------------------

// Re-renders static labels and, when unlocked, the current page, so a language change shows at once.
function onLanguageChange() {
  applyStaticStrings();
  applyTheme(document.documentElement.dataset.theme);
  if (isUnlocked()) startRouter(outlet(), views, (route) => highlightNav(route.name));
}

// --- Boot ------------------------------------------------------------------

async function boot() {
  registerServiceWorker();

  try {
    await openDatabase();
  } catch (error) {
    console.error('LifeVault could not open its database.', error);
    setLanguage(detectLanguage());
    applyStaticStrings();
    outlet().textContent = t('common.appError');
    return;
  }

  // The stored language applies to every screen, including the lock screen, so set it before anything renders.
  setLanguage(await getSetting('language', detectLanguage()));
  applyStaticStrings();

  await initTheme();

  window.addEventListener(LOCK_EVENT, () => {
    if (isUnlocked()) showLock();
  });
  window.addEventListener(LANGUAGE_EVENT, onLanguageChange);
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

initInstall(); // Listen for the install prompt before the page finishes loading.
boot();
