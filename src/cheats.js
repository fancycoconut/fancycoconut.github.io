import { SEA_NAMES } from './seaState.js';
import { WEATHER_NAMES } from './weather.js';
import { LANDMARK_NAMES } from './landmarks/index.js';
import { GUEST_NAMES } from './guests/index.js';

// Owner-only test keys. Hold Shift + Alt (Option on Mac), then:
//   1-7            force sea state (glassy, calm, normal, choppy, rough, storm, shallow)
//   0              sea back to the weather's choice
//   Q W E R T Y U  force weather (clear, fair, breezy, overcast, fog, rain, storm)
//   P              weather back to automatic
//   L              lightning strike now
//   Z X C V B      bring in a landmark now (island, iceberg, garbage, cruise, tanker)
//   N O            the same for the plane and the UFO
//   M              send the current landmark away
//   G J K          bring a guest aboard now (gull, mermaid, tiger)
//   H              send the current guest away
//   8              bring a whale now
//   9              bring a pod of dolphins now (a digit: browsers claim Alt+D, and Firefox Alt+S)
//   - (minus)      shallow water with the sunken pirate ship
//   F              close-up camera on the raft (press again to go back)
// Uses event.code because Option changes event.key on Mac.
const WEATHER_KEYS = ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU'];
const LANDMARK_KEYS = ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyO'];
const GUEST_KEYS = ['KeyG', 'KeyJ', 'KeyK'];

// The number row's minus, the numpad's, or wherever else the keyboard layout puts it.
const isMinus = (e) => e.code === 'Minus' || e.code === 'NumpadSubtract' || e.key === '-' || e.key === '_';

export function installCheats({ sea, weather, lightning, landmarks, guests, director, reef, view, env }) {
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
    const lm = LANDMARK_KEYS.indexOf(e.code);
    const gu = GUEST_KEYS.indexOf(e.code);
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
    } else if (lm >= 0 && LANDMARK_NAMES[lm]) {
      landmarks.summon(LANDMARK_NAMES[lm], env());
      show(`Landmark: ${LANDMARK_NAMES[lm]}`);
    } else if (e.code === 'KeyM') {
      landmarks.clear();
      show('Landmark: cleared');
    } else if (gu >= 0) {
      guests.summon(GUEST_NAMES[gu], env());
      show(`Guest: ${GUEST_NAMES[gu]}`);
    } else if (e.code === 'Digit8') {
      director.summon('whale', env());
      show('Visitor: whale');
    } else if (e.code === 'Digit9') {
      director.summon('dolphins', env());
      show('Visitor: dolphins');
    } else if (isMinus(e)) {
      sea.force('shallow');
      reef.summonWreck();
      show('Sea: shallow, with a shipwreck');
    } else if (e.code === 'KeyF') {
      view.close = !view.close;
      show(view.close ? 'Camera: close-up' : 'Camera: normal');
    } else if (e.code === 'KeyH') {
      guests.clear();
      show('Guest: gone');
    } else if (e.code === 'KeyP') {
      weather.force(null);
      show(`Weather: automatic (${weather.name})`);
    } else {
      return;
    }
    e.preventDefault();
  });
}
