// Entry point: boot the theme toggle and the router.

import { startRouter } from './router.js';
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

// Theme is a per-device preference for now. Phase 2 moves it into the settings store.
function readStoredTheme() {
  try {
    const value = localStorage.getItem(THEME_KEY);
    return value === 'dark' || value === 'light' ? value : null;
  } catch {
    return null;
  }
}

function writeStoredTheme(theme) {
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
}

function initTheme() {
  applyTheme(readStoredTheme() || systemTheme());

  document.getElementById('theme-toggle').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    writeStoredTheme(next);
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

function boot() {
  initTheme();
  startRouter(document.getElementById('app'), views, (route) => highlightNav(route.name));
}

boot();
