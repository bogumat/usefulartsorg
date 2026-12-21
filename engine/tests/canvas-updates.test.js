import assert from 'node:assert/strict';
import test from 'node:test';
import { CanvasTexture } from '../rendering/three.js';
import { canvasUpdates } from '../rendering/canvas-updates.js';

test('texture patches combine offscreen strokes, clip to the sheet and flip Y once', t => {
  const draws = [], copies = [];
  const previous = globalThis.document;
  globalThis.document = { createElement: () => ({
    getContext: () => ({ drawImage: (...args) => draws.push(args) }),
  }) };
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
  const map = new CanvasTexture({ width: 1600, height: 1075 });
  const updates = canvasUpdates(map);
  const renderer = {
    copyTextureToTexture(source, target, region, offset) {
      assert.equal(target, map);
      copies.push([offset.x, offset.y, source.image.width, source.image.height]);
    },
  };
  updates.mark(1, 2, 3, 4);
  updates.flush(renderer);
  assert.equal(copies.length, 0); // First upload already contains the paint.
  map.onUpdate();
  updates.mark(-1.5, 102.2, 16, 115.1);
  updates.mark(21.5, 98.9, 32.2, 104);
  updates.mark(1640, 2, 1650, 10);
  updates.flush(renderer);
  updates.flush(renderer);
  assert.deepEqual(draws, [[map.image, 0, 98, 33, 18, 0, 0, 33, 18]]);
  assert.deepEqual(copies, [[0, 959, 33, 18]]);
});

test('large patches and renderers without texture copying fall back to a single full upload', () => {
  const map = new CanvasTexture({ width: 768, height: 256 });
  const updates = canvasUpdates(map);
  map.onUpdate();
  const version = map.version;
  updates.mark(0, 0, 700, 230);
  updates.flush({ copyTextureToTexture: assert.fail });
  updates.mark(5, 5, 15, 15);
  updates.full();
  assert.equal(map.version, version + 1);
  map.onUpdate();
  updates.mark(5, 5, 15, 15);
  updates.flush({});
  assert.equal(map.version, version + 2);
});
