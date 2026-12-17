const $ = selector => document.querySelector(selector);

function bindArchiveToggle() {
  const button = $('#toggle-library');
  const library = $('#puzzle-library');
  if (!button || !library) return;
  button.addEventListener('click', () => {
    const opening = library.hidden;
    library.hidden = !opening;
    button.setAttribute('aria-expanded', String(opening));
    button.textContent = opening ? 'סגירת הארכיון' : 'פתיחת הארכיון';
  });
}

bindArchiveToggle();
