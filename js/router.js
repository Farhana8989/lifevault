// Hash router: maps #/route URLs to view modules.
// Each view exports render(container, params). The router can be paused while the app is locked.

export const DEFAULT_HASH = '#/dashboard';

// Returns { name, params } for a hash, or null if the route is unknown.
export function parseHash(hash) {
  const parts = (hash || '').replace(/^#/, '').split('/').filter(Boolean);
  const [first, second] = parts;

  if (parts.length === 1 && ['dashboard', 'documents', 'add', 'settings'].includes(first)) {
    return { name: first, params: {} };
  }
  if (parts.length === 2 && (first === 'edit' || first === 'doc')) {
    const id = safeDecode(second);
    if (id) return { name: first, params: { id } };
  }
  return null;
}

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

let mounted = null;   // { outlet, views, onChange }
let listening = false;
let paused = false;

// Starts routing, or re-renders the current route if already started. Also resumes a paused router.
// views: { [routeName]: { render(container, params) } }
// onChange(route): called after each render, e.g. to highlight navigation.
export function startRouter(outlet, views, onChange = () => {}) {
  mounted = { outlet, views, onChange };
  paused = false;
  if (!listening) {
    window.addEventListener('hashchange', render);
    listening = true;
  }
  render();
}

// Stops rendering routes, e.g. while the lock screen is shown. Hash changes are ignored until startRouter runs again.
export function pauseRouter() {
  paused = true;
}

function render() {
  if (paused || !mounted) return;
  const { outlet, views, onChange } = mounted;

  const route = parseHash(location.hash);
  if (!route) {
    location.hash = DEFAULT_HASH;
    return;
  }
  outlet.replaceChildren();
  views[route.name].render(outlet, route.params);
  onChange(route);
  window.scrollTo(0, 0);
  outlet.focus({ preventScroll: true });
}
