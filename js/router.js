// Hash router: maps #/route URLs to view modules.
// Each view exports render(container, params).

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

// views: { [routeName]: { render(container, params) } }
// onChange(route): called after each render, e.g. to highlight navigation.
export function startRouter(outlet, views, onChange = () => {}) {
  const render = () => {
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
  };

  window.addEventListener('hashchange', render);
  render();
}
