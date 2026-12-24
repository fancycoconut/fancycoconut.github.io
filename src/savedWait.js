// Remembers how long is left until something rare turns up, so the countdown carries on
// over several visits. Stored in scene days, so changing the day length keeps it meaningful.
const PREFIX = 'raft.wait.';
const SAVE_EVERY = 5; // seconds

export class SavedWait {
  constructor(name, dayLength) {
    this.key = PREFIX + name;
    this.dayLength = dayLength;
    this.sinceSave = 0;
  }

  // Seconds left from the last visit, or null when there is nothing usable.
  load() {
    try {
      const days = Number.parseFloat(localStorage.getItem(this.key));
      return Number.isFinite(days) && days >= 0 ? days * this.dayLength : null;
    } catch {
      return null; // storage is blocked: every visit starts afresh
    }
  }

  // Call every frame with the seconds left; writes only now and then.
  track(dt, seconds) {
    this.sinceSave += dt;
    if (this.sinceSave < SAVE_EVERY) return;
    this.sinceSave = 0;
    this.write(() => localStorage.setItem(this.key, Math.max(seconds, 0) / this.dayLength));
  }

  // It has turned up: the next visit starts a new wait.
  clear() {
    this.sinceSave = 0;
    this.write(() => localStorage.removeItem(this.key));
  }

  write(action) {
    if (this.blocked) return;
    try {
      action();
    } catch {
      this.blocked = true; // storage is blocked or full: stop trying
    }
  }
}
