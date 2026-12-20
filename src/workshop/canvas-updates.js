import { CanvasTexture, Vector2 } from '../three.js';

// Both the LCD and the laser stock are opaque canvases. Accumulate paint
// until the surface is visible. A pending full upload always includes it.
export function canvasUpdates(map) {
  const canvas = map.image, offset = new Vector2();
  let source, uploaded = -1, left, top, right, bottom;
  map.onUpdate = () => {
    uploaded = map.version;
    left = undefined;
  };
  function full() {
    left = undefined;
    if (uploaded === map.version) map.needsUpdate = true;
  }
  function mark(x0, y0, x1, y1) {
    if (uploaded !== map.version) return;
    const x = Math.max(0, Math.floor(x0)), y = Math.max(0, Math.floor(y0));
    const u = Math.min(canvas.width, Math.ceil(x1)), v = Math.min(canvas.height, Math.ceil(y1));
    if (x >= u || y >= v) return;
    if (left === undefined) {
      left = x; top = y; right = u; bottom = v;
    } else {
      left = Math.min(left, x); top = Math.min(top, y);
      right = Math.max(right, u); bottom = Math.max(bottom, v);
    }
  }
  function flush(renderer) {
    if (left === undefined) return;
    const w = right - left, h = bottom - top;
    if (!renderer.copyTextureToTexture || w * h > canvas.width * canvas.height / 2) return full();
    // Three uploads the source canvas directly and regenerates mipmaps
    // on the destination. Avoid a synchronous getImageData readback.
    source ??= new CanvasTexture(document.createElement('canvas'));
    const patch = source.image;
    if (patch.width !== w) patch.width = w;
    if (patch.height !== h) patch.height = h;
    patch.getContext('2d').drawImage(canvas, left, top, w, h, 0, 0, w, h);
    offset.set(left, map.flipY ? canvas.height - bottom : top);
    renderer.copyTextureToTexture(source, map, null, offset);
    left = undefined;
  }
  return { mark, full, flush };
}
