// Add and edit form view (placeholder until Phase 3).

import { renderPlaceholder } from './empty.js';

export function render(container, params = {}) {
  const title = params.id ? 'Edit document' : 'Add document';
  renderPlaceholder(container, title, 'The document form will appear here.');
}
