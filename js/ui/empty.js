// Shared placeholder for views that are built in later phases.

export function renderPlaceholder(container, title, note) {
  const section = document.createElement('section');
  section.className = 'card placeholder';

  const heading = document.createElement('h1');
  heading.textContent = title;

  const text = document.createElement('p');
  text.className = 'muted';
  text.textContent = note;

  section.append(heading, text);
  container.append(section);
}
