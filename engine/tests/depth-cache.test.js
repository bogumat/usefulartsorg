import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial,
  OrthographicCamera, Scene, SpotLight, Vector2 } from '../rendering/three.js';
import { cacheShadows } from '../rendering/depth-cache.js';
import { createHighlights } from '../interactions/highlights.js';

test('shadow maps follow the lamp, moving assemblies and printed beads independently of camera motion', () => {
  const scene = new Scene(), eye = new OrthographicCamera();
  const parent = new Group(), part = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 2);
  const light = new SpotLight();
  part.castShadow = light.castShadow = true;
  scene.add(parent.add(part), light, light.target);
  const renderer = { shadowMap: { autoUpdate: true } };
  cacheShadows(renderer, scene);
  function dirty() {
    eye.updateMatrixWorld();
    scene.updateMatrixWorld();
    scene.onBeforeRender(renderer, scene, eye);
    return renderer.shadowMap.needsUpdate;
  }
  assert.equal(renderer.shadowMap.autoUpdate, false);
  assert.ok(dirty());
  eye.position.x++;
  eye.zoom *= 2;
  eye.updateProjectionMatrix();
  assert.ok(!dirty());
  for (const change of [
    () => parent.position.z++,
    () => part.geometry.attributes.position.needsUpdate = true,
    () => part.geometry.index.needsUpdate = true,
    () => part.geometry.setDrawRange(0, 3),
    () => part.instanceMatrix.needsUpdate = true,
    () => part.count--,
    () => parent.visible = false,
    () => parent.visible = true,
    () => light.target.position.x++,
    () => light.shadow.autoUpdate = false,
    () => light.shadow.autoUpdate = true,
    () => light.position.y++,
    () => parent.remove(part),
  ]) {
    change();
    assert.ok(dirty());
    assert.ok(!dirty());
  }
});

test('outlines reuse the depth mask across LCD changes and refresh on pose, occlusion, size and hover changes', () => {
  const model = new Group(), eye = new OrthographicCamera(), size = new Vector2(960, 720);
  const screen = new Mesh(new BoxGeometry()), door = new Mesh(new BoxGeometry());
  const material = screen.material;
  model.add(screen, door);
  const control = { kind: 'lcd', component: {}, object: screen };
  let masks = 0, overlays = 0, target = null;
  const renderer = {
    getDrawingBufferSize: out => out.copy(size), getPixelRatio: () => 1,
    getRenderTarget: () => target, setRenderTarget: value => { target = value; },
    render: root => { if (root === model) masks++; else overlays++; },
  };
  const draw = createHighlights(renderer, model, new Map([[screen, control]]));
  const frame = hover => {
    eye.updateMatrixWorld();
    model.updateMatrixWorld();
    draw(eye, true, hover);
    assert.equal(screen.material, material);
    assert.equal(target, null);
  };
  frame();
  material.color.setHex(0xff00ff);
  frame();
  frame(control);
  frame({ ...control, x: 7 });
  assert.deepEqual([masks, overlays], [2, 4]);
  door.visible = false;
  frame(control);
  eye.position.x = 1;
  frame(control);
  size.x = 1024;
  frame(control);
  eye.zoom *= 2;
  eye.updateProjectionMatrix();
  frame(control);
  frame();
  assert.deepEqual([masks, overlays], [7, 9]);
  draw.dispose();
});
