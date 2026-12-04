// Entry point of zoo.html: the Robot Zoo, with every robot from the menu.
import { availableRobotCards } from '../robots/python.js';
import { createZoo } from './zoo.js';
import { createMusic } from './music.js';

const app = document.getElementById('app');

// The controls panel: open or folded as last left, else open except on
// small screens.
const PANEL_KEY = 'zoo-controls-open';
const panel = app.querySelector('.zoo-controls');
const stored = (() => { try { return localStorage.getItem(PANEL_KEY); } catch { return null; } })();
panel.open = stored ? stored === 'true' : !matchMedia('(max-width: 600px)').matches;
panel.addEventListener('toggle', () => {
  try { localStorage.setItem(PANEL_KEY, String(panel.open)); } catch { /* not remembered */ }
});
// The hint: shown for a few seconds once the robots are in (the status line
// goes away), unless the stage has been touched by then.
const hint = app.querySelector('.zoo-hint');
if (matchMedia('(pointer: fine)').matches) hint.textContent = 'Drag to look around · click the ground to feed';
const status = app.querySelector('.zoo-status');
let touched = false;
app.querySelector('.zoo-stage').addEventListener('pointerdown', () => {
  touched = true;
  hint.classList.remove('show');
}, { capture: true });
new MutationObserver((_, observer) => {
  if (!status.hidden) return;
  observer.disconnect();
  if (touched) return;
  hint.classList.add('show');
  setTimeout(() => hint.classList.remove('show'), 6000);
}).observe(status, { attributes: true, attributeFilter: ['hidden'] });

// Phones held upright: suggest turning sideways (CSS hides it in
// landscape), for 12 s or until dismissed (not again this visit).
const ROTATE_KEY = 'zoo-rotate-dismissed';
const rotate = app.querySelector('.zoo-rotate');
const dismissed = (() => { try { return sessionStorage.getItem(ROTATE_KEY); } catch { return null; } })();
const upright = matchMedia('(orientation: portrait)');
if (matchMedia('(pointer: coarse)').matches && !dismissed) {
  const hide = () => {
    rotate.classList.remove('show');
    try { sessionStorage.setItem(ROTATE_KEY, '1'); } catch { /* not remembered */ }
  };
  rotate.querySelector('button').addEventListener('click', hide);
  if (upright.matches) {
    setTimeout(() => rotate.classList.add('show'), 600);
    setTimeout(hide, 12600);
  }
  upright.addEventListener('change', () => { if (!upright.matches) hide(); }, { once: true });
}

createMusic(app.querySelector('.zoo-music'));
availableRobotCards().then((cards) => {
  if (cards.length) createZoo(app, cards);
  else app.querySelector('.zoo-status').textContent = 'No robots are available yet.';
});
