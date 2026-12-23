import { SEA_NAMES } from './seaState.js';

// Owner-only test keys. Hold Shift + Alt (Option on Mac), then:
//   1-7  force sea state (glassy, calm, normal, choppy, rough, storm, shallow)
//   0    sea back to automatic
// Uses event.code because Option changes event.key on Mac.
export function installCheats({ sea }) {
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
    if (digit === undefined) return;
    e.preventDefault();
    if (digit === '0') {
      sea.force(null);
      show('Sea: automatic');
    } else if (SEA_NAMES[digit - 1]) {
      sea.force(SEA_NAMES[digit - 1]);
      show(`Sea: ${SEA_NAMES[digit - 1]}`);
    }
  });
}
