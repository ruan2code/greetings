// Text, input and sound. The 3D scene lives in scene.js and is optional:
// without WebGL the greeting is shown on the CSS background.
import { createSound } from './sound.js';

const $ = (id) => document.getElementById(id);

// Sender from the link: ?von=Anna (always inserted as plain text)
const raw = new URLSearchParams(location.search).get('von') || '';
const name = Array.from(raw.replace(/\s+/g, ' ').trim()).slice(0, 40).join('');
if (name) {
  $('from').textContent = `Eine Neujahrsüberraschung für Dich von ${name}`;
  $('sender').textContent = `Alles Liebe, ${name}`;
  $('from').hidden = $('sender').hidden = false;
}

const sound = createSound();
let scene = null;
let started = false;

function celebrate(x, y) {
  if (!started) {
    started = true;
    document.body.classList.add('party');
    if (sound.start()) $('mute').hidden = false;
    scene.salvo();
  } else {
    scene.launchAt(x, y);
  }
}

$('mute').addEventListener('click', (event) => {
  event.stopPropagation();
  const muted = sound.toggleMute();
  $('mute').textContent = muted ? '🔇' : '🔊';
  $('mute').setAttribute('aria-label', muted ? 'Ton einschalten' : 'Ton ausschalten');
});

try {
  const { createScene } = await import('./scene.js');
  scene = createScene($('scene'), sound);

  // The fireworks start at the lighthouse; after that a click anywhere launches a rocket
  const onLighthouse = (e) => {
    const { left, right, top, bottom } = scene.lighthouseArea();
    const pad = 24; // makes it easy to hit with a finger
    return e.clientX > left - pad && e.clientX < right + pad && e.clientY > top - pad && e.clientY < bottom + pad;
  };
  // On the canvas itself: iPhones do not report taps on the page background to window
  $('scene').addEventListener('click', (e) => {
    if (started || onLighthouse(e)) celebrate(e.clientX, e.clientY);
  });
  window.addEventListener('pointermove', (e) => {
    document.body.style.cursor = !started && onLighthouse(e) ? 'pointer' : '';
  });
  (function moveRing() {
    if (started) return;
    const { x, lampY } = scene.lighthouseArea();
    $('ring').style.transform = `translate(${x}px, ${lampY}px)`;
    $('ring').style.visibility = 'visible';
    requestAnimationFrame(moveRing);
  })();

  window.addEventListener('keydown', (e) => {
    if (e.repeat || (e.key !== 'Enter' && e.key !== ' ') || e.target === $('mute')) return;
    e.preventDefault();
    celebrate(innerWidth * (0.2 + Math.random() * 0.6), innerHeight * (0.15 + Math.random() * 0.3));
  });
  document.addEventListener('visibilitychange', () => sound.pause(document.hidden));
} catch (error) {
  console.warn('3D-Szene nicht verfügbar:', error);
  $('scene').remove();
  document.body.classList.add('party');
}
