import * as THREE from 'three';

const rand = ([a, b]) => a + Math.random() * (b - a);

// Now and then, lights up one clickable thing and shows its name for a moment, so people
// (on phones above all, where nothing can be hovered) learn what can be opened.
export class Hints {
  constructor(clickables, camera, canvas, config) {
    this.clickables = clickables;
    this.camera = camera;
    this.canvas = canvas;
    this.config = config;
    this.wait = config.firstDelay;
    this.shown = 0;
    this.current = null;
    this.position = new THREE.Vector3();
    this.bounds = new THREE.Box3();
    this.label = document.createElement('div');
    this.label.className = 'scene-label';
    this.label.setAttribute('aria-hidden', 'true'); // screen readers have the real links
    document.body.append(this.label);
  }

  update(dt) {
    this.wait -= dt;
    if (this.current) {
      const done = this.wait <= 0 || this.clickables.hovered || !this.clickables.items.has(this.current);
      if (done) this.end();
      else this.placeLabel();
      return;
    }
    if (this.wait <= 0 && !this.clickables.hovered) this.begin();
  }

  begin() {
    const visible = [...this.clickables.items.keys()].filter((object) => this.isOnScreen(object));
    if (!visible.length) return;
    this.current = visible[this.shown % visible.length];
    this.shown += 1;
    this.wait = this.config.showSeconds;
    this.clickables.setHinted(this.current);
    this.label.textContent = this.clickables.items.get(this.current).label;
    this.placeLabel();
    this.label.classList.add('show');
  }

  end() {
    this.current = null;
    this.clickables.setHinted(null);
    this.label.classList.remove('show');
    // The first round introduces everything on the raft; after that they are only reminders.
    this.wait = this.shown < this.config.firstRound ? this.config.firstRoundGap : rand(this.config.gap);
  }

  // Where the middle of the object's top edge is on screen, so the label sits above it.
  project(object) {
    this.bounds.setFromObject(object).getCenter(this.position);
    this.position.y = this.bounds.max.y;
    return this.position.project(this.camera);
  }

  isOnScreen(object) {
    const { x, y, z } = this.project(object);
    return Math.abs(x) < 0.95 && Math.abs(y) < 0.95 && z < 1;
  }

  placeLabel() {
    const { x, y } = this.project(this.current);
    this.label.style.left = `${((x + 1) / 2) * this.canvas.clientWidth}px`;
    this.label.style.top = `${((1 - y) / 2) * this.canvas.clientHeight}px`;
  }
}
