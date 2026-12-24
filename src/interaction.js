import * as THREE from 'three';

// Things in the scene that open a link when clicked or tapped.
export class Clickables {
  constructor(camera, canvas, tooltip, srNav) {
    this.camera = camera;
    this.canvas = canvas;
    this.tooltip = tooltip;
    this.srNav = srNav;
    this.items = new Map(); // object -> { url, label, onHover, link }
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.hovered = null;
    this.hinted = null;
    this.down = null;

    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerleave', () => this.setHover(null));
    canvas.addEventListener('pointerdown', (e) => { this.down = { x: e.clientX, y: e.clientY }; this.move(e); });
    canvas.addEventListener('pointerup', (e) => this.up(e));
  }

  add(object, { url, label, onHover }) {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = label;
    this.srNav.appendChild(link);
    this.items.set(object, { url, label, onHover, link });
  }

  remove(object) {
    const item = this.items.get(object);
    if (!item) return;
    item.link.remove();
    if (this.hovered === object) this.setHover(null);
    if (this.hinted === object) this.setHinted(null);
    this.items.delete(object);
  }

  pick(e) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects([...this.items.keys()], true);
    for (const hit of hits) {
      let o = hit.object;
      while (o && !this.items.has(o)) o = o.parent;
      if (o) return o;
    }
    return null;
  }

  move(e) {
    this.lastEvent = e;
    this.setHover(this.pick(e));
  }

  // Lights an object up as if hovered, without the pointer being on it.
  setHinted(object) {
    const previous = this.hinted;
    this.hinted = object;
    this.refreshHighlight(previous);
    this.refreshHighlight(object);
  }

  refreshHighlight(object) {
    if (!object) return;
    this.items.get(object)?.onHover?.(object === this.hovered || object === this.hinted);
  }

  setHover(object) {
    if (object === this.hovered) {
      if (object && this.lastEvent) this.placeTooltip(this.lastEvent);
      return;
    }
    const previous = this.hovered;
    this.hovered = object;
    this.refreshHighlight(previous);
    this.refreshHighlight(object);
    const item = object && this.items.get(object);
    this.canvas.style.cursor = item ? 'pointer' : '';
    if (item) {
      this.tooltip.textContent = item.label;
      this.tooltip.classList.add('show');
      if (this.lastEvent) this.placeTooltip(this.lastEvent);
    } else {
      this.tooltip.classList.remove('show');
    }
  }

  placeTooltip(e) {
    this.tooltip.style.left = `${e.clientX}px`;
    this.tooltip.style.top = `${e.clientY}px`;
  }

  up(e) {
    if (!this.down) return;
    const moved = Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y);
    this.down = null;
    if (moved > 10) return;
    const object = this.pick(e);
    const item = object && this.items.get(object);
    if (item) window.open(item.url, '_blank', 'noopener,noreferrer');
    if (e.pointerType !== 'mouse') this.setHover(null);
  }
}
