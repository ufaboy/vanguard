import { attachSettingsModal } from '../app/shell.js';

const root = document.getElementById('root');
if (root) attachSettingsModal(root);

const timeline = document.querySelector('[data-cl-timeline]');
if (timeline) {
  timeline.addEventListener('click', (event) => {
    const anchor = event.target.closest('[data-cl-copy]');
    if (!anchor) return;
    event.preventDefault();
    const id = anchor.getAttribute('data-cl-copy');
    if (!id) return;
    const url = `${location.origin}${location.pathname}#${id}`;
    history.replaceState(null, '', `#${id}`);
    navigator.clipboard?.writeText(url).catch(() => {});
    anchor.classList.add('is-copied');
    clearTimeout(anchor._copyTimer);
    anchor._copyTimer = setTimeout(() => {
      anchor.classList.remove('is-copied');
    }, 1500);
  });
}
