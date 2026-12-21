import { FullScreenQuad, MeshBasicMaterial, ShaderMaterial, Vector2, WebGLRenderTarget } from '../rendering/three.js';
import { controlFor } from './interactions.js';
import { depthChanges } from '../rendering/depth-cache.js';

// A depth-tested mask keeps edges on the visible silhouettes, including when
// a door hides the lathe. R = small control, G = large assembly, B = hover.
// Adjacent meshes on one control share a value so their seams stay unlit.
export function createHighlights(renderer, model, targets) {
  const mask = new WebGLRenderTarget(1, 1, { samples: 4, depthBuffer: true });
  const size = new Vector2();
  const pixel = new Vector2();
  const paint = color => new MeshBasicMaterial({ color, toneMapped: false });
  const background = paint(0x000000), small = paint(0xff0000), large = paint(0x00ff00), hot = paint(0x0000ff);
  // Keep neighbouring panels distinct even with the cabinet closed. Hinged
  // leaves belonging to the same door move and highlight as one assembly.
  const panels = new Map();
  for (const { kind, component } of targets.values()) {
    if (kind === 'panel' && !panels.has(component)) {
      const material = paint(0x00ff00);
      material.color.g = (1 + panels.size % 3) / 3;
      panels.set(component, material);
    }
  }
  function colourFor(action, enabled, hover) {
    if (!action) return background;
    if (hover?.component === action.component && hover.kind === action.kind && hover.stud === action.stud) return hot;
    if (action.kind === 'block' && !action.component.canPosition) return background;
    if (!enabled || action.kind === 'controller' || action.kind === 'cncScreen' || action.kind === 'usbPort') return background;
    if (action.kind === 'workpiece' && action.laser.sheets.length > 1 && action.laser.sheet === action.component &&
        hover?.kind !== 'workpiece') return hot;
    if (action.kind === 'panel') return panels.get(action.component);
    return action.kind === 'slide' ? large : small;
  }
  const quad = new FullScreenQuad(new ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false,
    uniforms: { mask: { value: mask.texture }, pixel: { value: pixel } },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0., 1.);
      }`,
    fragmentShader: `
      uniform sampler2D mask;
      uniform vec2 pixel;
      varying vec2 vUv;
      void main() {
        vec3 fill = texture2D(mask, vUv).rgb;
        vec3 lo = fill, hi = fill;
        for (int i = 0; i < 8; i++) {
          float angle = float(i) * .78539816;
          vec3 nearMask = texture2D(mask, vUv + pixel * vec2(cos(angle), sin(angle))).rgb;
          lo = min(lo, nearMask);
          hi = max(hi, nearMask);
        }
        vec3 edge = hi - lo;
        float outline = min(.38, edge.g * 1.14);
        float idle = max(.5 * edge.r + .025 * fill.r, outline);
        float hoverAlpha = .76 * edge.b + .075 * fill.b;
        vec3 amber = vec3(1., .56, .12);
        vec3 mint = vec3(.31, 1., .68);
        gl_FragColor = vec4(mix(amber, mint, smoothstep(.0, .25, hi.b)), max(hoverAlpha, idle));
      }`,
  }));

  const saved = new Map(), sprites = [], changed = depthChanges();
  function paintMask(camera, colour) {
    const previous = renderer.getRenderTarget();
    try {
      model.traverseVisible(mesh => {
        if (mesh.isSprite) { sprites.push(mesh); mesh.visible=false; return; }
        if (!mesh.isMesh) return;
        saved.set(mesh, mesh.material);
        mesh.material = colour(mesh);
      });
      renderer.setRenderTarget(mask);
      renderer.render(model, camera);
    } finally {
      for (const [mesh, material] of saved) mesh.material = material;
      saved.clear();
      for (const sprite of sprites) sprite.visible=true;
      sprites.length=0;
      renderer.setRenderTarget(previous);
    }
  }
  function draw(camera, enabled, hover) {
    if (!enabled && !hover) return;
    renderer.getDrawingBufferSize(size);
    const colour = mesh => colourFor(controlFor(mesh, targets), enabled, hover);
    if (changed(model, camera, colour) || mask.width !== size.x || mask.height !== size.y) {
      mask.setSize(size.x, size.y);
      paintMask(camera, colour);
    }
    // Sample either side of the silhouette for a roughly 1.25 CSS px stroke.
    pixel.set(1 / size.x, 1 / size.y).multiplyScalar(renderer.getPixelRatio() * .625);
    const clear = renderer.autoClear;
    try {
      renderer.autoClear = false;
      quad.render(renderer);
    } finally {
      renderer.autoClear = clear;
    }
  }
  draw.dispose = () => {
    mask.dispose();
    for (const material of [background, small, large, hot, ...panels.values(), quad.material]) material.dispose();
    quad.dispose();
  };
  return draw;
}
