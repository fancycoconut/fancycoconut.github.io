import * as THREE from 'three';

// Procedural canvas textures, so the site needs no image assets.
function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function finish(c, repeat = false) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const rand = (a, b) => a + Math.random() * (b - a);

export function barkTexture(base = '#6a4527') {
  const [c, g] = canvas(512, 128);
  g.fillStyle = base;
  g.fillRect(0, 0, 512, 128);
  for (let i = 0; i < 900; i++) {
    const dark = Math.random() < 0.6;
    g.strokeStyle = dark ? `rgba(30,16,6,${rand(0.15, 0.5)})` : `rgba(190,150,100,${rand(0.08, 0.25)})`;
    g.lineWidth = rand(0.6, 2.4);
    const y = rand(0, 128);
    const x = rand(-40, 512);
    g.beginPath();
    g.moveTo(x, y);
    g.bezierCurveTo(x + 30, y + rand(-3, 3), x + 60, y + rand(-3, 3), x + rand(60, 160), y + rand(-4, 4));
    g.stroke();
  }
  for (let i = 0; i < 6; i++) {
    const x = rand(20, 490);
    const y = rand(10, 118);
    g.fillStyle = 'rgba(35,20,8,0.7)';
    g.beginPath();
    g.ellipse(x, y, rand(5, 10), rand(3, 6), 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(120,85,50,0.6)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.ellipse(x, y, rand(10, 15), rand(6, 9), 0, 0, Math.PI * 2);
    g.stroke();
  }
  return finish(c, true);
}

export function endGrainTexture() {
  const [c, g] = canvas(128, 128);
  g.fillStyle = '#b08455';
  g.fillRect(0, 0, 128, 128);
  for (let r = 4; r < 64; r += rand(3, 6)) {
    g.strokeStyle = `rgba(90,55,25,${rand(0.3, 0.6)})`;
    g.lineWidth = rand(1, 2);
    g.beginPath();
    g.arc(64 + rand(-2, 2), 64 + rand(-2, 2), r, 0, Math.PI * 2);
    g.stroke();
  }
  g.strokeStyle = '#4a2c12';
  g.lineWidth = 8;
  g.beginPath();
  g.arc(64, 64, 60, 0, Math.PI * 2);
  g.stroke();
  return finish(c);
}

export function sailTexture() {
  const [c, g] = canvas(512, 512);
  g.fillStyle = '#d8c8a2';
  g.fillRect(0, 0, 512, 512);
  // Weave noise
  const img = g.getImageData(0, 0, 512, 512);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 22;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  // Patches with stitching
  const patches = [[70, 300, 120, 100, '#c2a979'], [300, 120, 110, 90, '#e4d8b8'], [250, 380, 90, 70, '#b89c6c']];
  for (const [x, y, w, h, col] of patches) {
    g.fillStyle = col;
    g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgba(70,50,30,0.8)';
    g.setLineDash([6, 5]);
    g.lineWidth = 2;
    g.strokeRect(x + 4, y + 4, w - 8, h - 8);
  }
  g.setLineDash([]);
  // Seams
  g.strokeStyle = 'rgba(110,90,60,0.5)';
  g.lineWidth = 2;
  for (let x = 128; x < 512; x += 128) {
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 6, 512); g.stroke();
  }
  // A folded hem all round, stitched down
  g.strokeStyle = 'rgba(120,95,60,0.45)';
  g.lineWidth = 22;
  g.strokeRect(0, 0, 512, 512);
  g.strokeStyle = 'rgba(70,50,30,0.7)';
  g.setLineDash([6, 5]);
  g.lineWidth = 1.5;
  g.strokeRect(14, 14, 484, 484);
  g.setLineDash([]);
  // Weather stains
  for (let i = 0; i < 14; i++) {
    const x = rand(0, 512);
    const y = rand(200, 512);
    const grd = g.createRadialGradient(x, y, 0, x, y, rand(40, 140));
    grd.addColorStop(0, 'rgba(90,70,40,0.18)');
    grd.addColorStop(1, 'rgba(90,70,40,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 512, 512);
  }
  return finish(c);
}

// A small notice pinned to the sail.
export function posterTexture() {
  const [c, g] = canvas(384, 500);
  g.fillStyle = '#dfd1ae'; // barely lighter than the sail
  g.fillRect(0, 0, 384, 500);
  g.strokeStyle = '#a8946c';
  g.lineWidth = 6;
  g.strokeRect(24, 24, 336, 452);
  g.fillStyle = '#7d6547';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'bold 200px Georgia, "Times New Roman", serif';
  g.fillText('CV', 192, 190);
  g.fillStyle = '#a08a64';
  for (const [y, w] of [[320, 240], [356, 200], [392, 240], [428, 130]]) g.fillRect(192 - w / 2, y, w, 9);
  // Sun-bleached specks and a pin in each corner
  for (let i = 0; i < 260; i++) {
    g.fillStyle = `rgba(120,90,50,${rand(0.05, 0.22)})`;
    g.fillRect(rand(0, 384), rand(0, 500), rand(1, 4), rand(1, 4));
  }
  g.fillStyle = '#3a2a1c';
  for (const x of [13, 371]) for (const y of [13, 487]) { g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.fill(); }
  return finish(c);
}

export function crateTexture(withLogo) {
  const [c, g] = canvas(256, 256);
  const planks = ['#8a6034', '#7d552d', '#93683b'];
  for (let i = 0; i < 4; i++) {
    g.fillStyle = planks[i % 3];
    g.fillRect(0, i * 64, 256, 64);
    g.fillStyle = 'rgba(40,22,8,0.8)';
    g.fillRect(0, i * 64, 256, 3);
    for (let k = 0; k < 40; k++) {
      g.strokeStyle = `rgba(40,22,8,${rand(0.1, 0.3)})`;
      g.lineWidth = 1;
      const y = i * 64 + rand(4, 62);
      g.beginPath(); g.moveTo(0, y); g.lineTo(256, y + rand(-2, 2)); g.stroke();
    }
  }
  g.strokeStyle = '#4a2e14';
  g.lineWidth = 14;
  g.strokeRect(7, 7, 242, 242);
  if (withLogo) {
    const s = 150;
    const x = 128 - s / 2;
    const y = 128 - s / 2;
    g.fillStyle = '#0a66c2';
    g.beginPath();
    g.roundRect(x, y, s, s, 22);
    g.fill();
    g.fillStyle = '#ffffff';
    g.font = 'bold 112px Helvetica, Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('in', 128, 136);
    // Slightly worn paint
    for (let i = 0; i < 120; i++) {
      g.fillStyle = `rgba(140,100,60,${rand(0.1, 0.35)})`;
      g.fillRect(rand(x, x + s), rand(y, y + s), rand(1, 4), rand(1, 3));
    }
  }
  return finish(c);
}
