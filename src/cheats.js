import { SEA_NAMES } from './seaState.js';
import { WEATHER_NAMES } from './weather.js';

// Owner-only test keys. Hold Shift + Alt (Option on Mac), then:
//   1-7            force sea state (glassy, calm, normal, choppy, rough, storm, shallow)
//   0              sea back to the weather's choice
//   Q W E R T Y U  force weather (clear, fair, breezy, overcast, fog, rain, storm)
//   P              weather back to automatic
//   L              lightning strike now
// Uses event.code because Option changes event.key on Mac.
const WEATHER_KEYS = ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU'];

export function installCheats({ sea, weather, lightning }) {
  const toast = document.createElement('div');
  toast.id = 'cheat-toast';
  toast.setAttribute('aria-hidden', 'true');
  document.body.append(toast);
  let hideTimer;
  const show = (text) => {
    toast.textContent = text;
    toast.classList.add('show');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => toast.classList.remove('show'), 1800);
  };

  addEventListener('keydown', (e) => {
    if (!e.shiftKey || !e.altKey || e.ctrlKey || e.metaKey) return;
    const digit = /^Digit(\d)$/.exec(e.code)?.[1];
    const w = WEATHER_KEYS.indexOf(e.code);
    if (digit === '0') {
      sea.force(null);
      show(`Sea: automatic (${sea.target})`);
    } else if (digit && SEA_NAMES[digit - 1]) {
      sea.force(SEA_NAMES[digit - 1]);
      show(`Sea: ${SEA_NAMES[digit - 1]}`);
    } else if (w >= 0) {
      weather.force(WEATHER_NAMES[w]);
      show(`Weather: ${WEATHER_NAMES[w]}`);
    } else if (e.code === 'KeyL') {
      lightning.strike();
      show('Lightning');
    } else if (e.code === 'KeyP') {
      weather.force(null);
      show(`Weather: automatic (${weather.name})`);
    } else {
      return;
    }
    e.preventDefault();
  });
}
