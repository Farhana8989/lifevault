// Install support: keeps the browser's install prompt and tells the UI when it is available.
// Browsers that do not offer a prompt (for example iOS Safari) get manual steps instead.

let deferred = null;
const listeners = new Set();

function notify() {
  for (const fn of listeners) fn();
}

export function initInstall() {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault(); // Keep the prompt until the user presses our button.
    deferred = event;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    notify();
  });
}

export function onInstallChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function canPromptInstall() {
  return deferred !== null;
}

export function isInstalled() {
  return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

// Shows the browser's install dialog. Returns 'accepted', 'dismissed', or 'unavailable'.
export async function promptInstall() {
  if (!deferred) return 'unavailable';
  const prompt = deferred;
  deferred = null;
  prompt.prompt();
  const choice = await prompt.userChoice;
  notify();
  return choice.outcome;
}
