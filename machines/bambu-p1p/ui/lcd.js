import { CanvasTexture, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from '../../../engine/rendering/three.js';
import { canvasUpdates } from '../../../engine/rendering/canvas-updates.js';
import { mesh, mount } from '../../../engine/rendering/tooling.js';

// Logical coordinates match the panel's 192 × 64 pixels. Render at 4× so
// labels stay readable in a close-up, even at an oblique camera angle.
export function bindDisplay(printer, node, control) {
  const panel = printer.panel;
  const display = node('Display');
  control(display, 'display', panel);
  for (const key of ['OK', 'Pause', 'Back', 'Pad']) {
    control(node('Key' + key), 'printerKey', { key, panel });
  }
  if (typeof document === 'undefined') return () => { node('StillLCD').visible = printer.powered; };
  node('StillLCD').visible = false;
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.scale(4, 4);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  const screen = mount(display, 'Live LCD');
  mesh(
    screen,
    new MeshBasicMaterial({ color: 0x0d1015, toneMapped: false }),
    new PlaneGeometry(79, 34),
    -24.45,
    0,
    4.11,
  );
  const glass = mesh(
    screen,
    new MeshBasicMaterial({ map, toneMapped: false }),
    new PlaneGeometry(66, 22),
    -24.45,
    0,
    4.24,
  );
  control(glass, 'lcd', panel);
  const bg = '#25386a',
    fg = '#d1faff';
  function rect(x, y, w, h, fill) {
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);
  }
  function string(s, x, y, w, color, align = 'left') {
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 10.5px Menlo, monospace';
    ctx.fillText(s, x, y + 0.4, w);
  }
  function nav() {
    for (let i = 0; i < 4; i++) {
      const y = i * 16,
        active = panel.tab === i;
      const color = active ? fg : bg;
      rect(0, y, 19, 16, active ? bg : fg);
      if (!i) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(3, y + 8);
        ctx.lineTo(9.5, y + 2);
        ctx.lineTo(16, y + 8);
        ctx.fill();
        rect(5, y + 8, 9, 5, color);
        rect(8, y + 9, 3, 4, active ? bg : fg);
      } else if (i === 1) {
        rect(5, y + 3, 9, 9, color);
        rect(8, y + 4, 3, 4, active ? bg : fg);
        rect(4, y + 13, 11, 1, color);
      } else if (i === 2) string('⚙', 9.5, y + 8, 15, color, 'center');
      else {
        rect(4, y + 6, 11, 7, color);
        rect(4, y + 4, 5, 2, color);
      }
      if (active && panel.row === -1) {
        ctx.strokeStyle = fg;
        ctx.lineWidth = 0.6;
        ctx.strokeRect(1, y + 1, 17, 14);
      }
    }
  }
  const bar = { x:24, y:54, w:121, h:4 };
  const updates = canvasUpdates(map);
  glass.material.onBeforeRender = updates.flush;
  let last, lastProgress;
  function drawProgress(progress) {
    rect(bar.x, bar.y, bar.w, bar.h, '#6788ac');
    rect(bar.x, bar.y, bar.w * progress, bar.h, fg);
    lastProgress = progress;
  }
  return () => {
    glass.visible = printer.powered;
    if (!printer.powered || (panel.asleep && last === 'sleep')) return;
    const { rows, ink, progress } = panel.content;
    const key = panel.asleep ? 'sleep' : JSON.stringify([panel.tab, panel.row, rows, ink]);
    if (key === last) {
      if (!panel.asleep && progress !== undefined && progress !== lastProgress) {
        drawProgress(progress);
        updates.mark(bar.x*4,bar.y*4,(bar.x+bar.w)*4,(bar.y+bar.h)*4);
      }
      return;
    }
    last = key;
    rect(0, 0, 192, 64, panel.asleep ? '#09111a' : bg);
    if (!panel.asleep) {
      nav();
      function draw({ s, x, y, w, h, detail, scroll, total }, active = false) {
        if (scroll !== undefined) {
          rect(189, 2, 1, 60, '#658aba');
          rect(188, 2 + (scroll * 60) / total, 3, 240 / total, fg);
          return;
        }
        if (y < 0 || y >= 64) return;
        const color = active ? bg : fg;
        if (active) rect(x, y, w, h, fg);
        const dw = detail ? Math.min(w * 0.6, detail.length * 6.4) : 0;
        if (detail) string(detail, x + w - 2, y + h / 2, dw, color, 'right');
        if (w < 40 || s === 'OK') string(s, x + w / 2, y + h / 2, w - 2, color, 'center');
        else string(s, x + 1, y + h / 2, w - dw - 3, color);
      }
      ink.forEach(t => draw(t));
      if (progress !== undefined) drawProgress(progress);
      rows.forEach((r, i) => draw(r, i === panel.row));
    }
    updates.full();
  };
}
