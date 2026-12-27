import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Group, Mesh, OrbitControls, OrthographicCamera, Vector3 } from '../engine/rendering/three.js';
import { cameraPresets } from '../engine/rendering/camera-presets.js';
import { workshopCamera } from '../engine/rendering/workshop-camera.js';
import { Machine } from '../engine/mechanics/machine.js';
import mill from '../machines/sherline-5400/simulation/definition.js';
import lathe from '../machines/unimat-3/simulation/definition.js';
import laser from '../machines/xtool-d1/simulation/definition.js';
import printer from '../machines/bambu-p1p/simulation/definition.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' vs ' + b);

function stage(machine) {
  const scene = new Group();
  scene.add(new Mesh(new BoxGeometry(.6, .5, .4)));
  const rig = {
    base: scene, targets: new Map(), update() { scene.updateMatrixWorld(true); },
    node(name) { return scene.getObjectByName(name); },
  };
  function add(name) {
    const node = new Group();
    node.name = name;
    scene.add(node);
    return node;
  }
  const camera = new OrthographicCamera(-1, 1, 1, -1, .001, 12);
  const controls = new OrbitControls(camera);
  const navigation = workshopCamera(camera, controls, () => {});
  const presets = cameraPresets({ machine, rig, scene, camera, controls, navigation });
  function select(name, paused = false) {
    const result = presets.select(name, undefined, paused);
    if (!result.monitor) {
      presets.resize(1);
      navigation.sync();
    }
    return result;
  }
  const span = () => (camera.top - camera.bottom) / camera.zoom;
  return { add, rig, select, span, camera, target: controls.target, presets, navigation };
}

test('inspection and custom rigs can reuse view names without implementing machine-specific hardware', () => {
  const { select, target, span } = stage({ spec: { camera: [18, 9] } });
  select('Fit');
  const initial = span();
  assert.ok(initial > .6);
  for (const name of ['Work view', 'Print view', 'Cut view', 'Gauge', 'Camera', 'Tools', 'Bench']) {
    assert.equal(select(name).name, name);
    near(target.length(), 0);
    near(span(), initial);
  }
});

test('Fit measures a translated and scaled assembly in the camera orientation', () => {
  const { rig, select, target, span } = stage({ spec: { camera: [30, 0] } });
  rig.base.position.set(.7, .1, -.3);
  rig.base.rotation.y = Math.PI / 6;
  rig.base.scale.set(.5, 1, 2);
  select('Fit');
  near(target.distanceTo(rig.base.position), 0);
  // The 0.8 m depth points along the camera axis. Only the 0.5 m height sets the fit.
  near(span(), .5 * 1.27);
});

test('D1 frames one blank or the whole bed and stops following the moving head after manual zoom', () => {
  const m = new laser.Model(laser);
  const { add, select, span, target, presets, navigation } = stage(m);
  const head = add('Diode40W');
  select('Fit');
  select('Work view');
  near(span(), Math.max(m.blank.length + 40, m.blank.width + 50) / 1000);
  assert.ok(presets.keepManual);
  m.sheets.push(m.sheet);
  presets.update();
  near(span(), .55);
  select('Head');
  near(target.y, .06);
  head.position.x = .1;
  presets.update();
  near(target.x, .1);
  navigation.zoom(1.2);
  head.position.x = .25;
  presets.update();
  near(target.x, .1);
});

test('P1P bed travel changes the frame and a direct head drag keeps the camera stationary', () => {
  const machine = { spec: printer, axes: { Z: { position: 100 }, X: {} } };
  const { rig, add, target, select, presets, span } = stage(machine);
  const head = add('Toolhead');
  rig.monitor = () => {};
  select('Fit');
  select('Print view');
  near(span(), .245);
  machine.axes.Z.position = 200;
  presets.update();
  near(span(), .345);
  select('Nozzle');
  head.position.x = .16;
  presets.update({ component: machine.axes.X });
  near(target.x, 0);
  head.position.x += .01;
  presets.update();
  near(target.x, .01);
  const previous = target.clone();
  assert.equal(select('Camera').monitor, true);
  near(target.distanceTo(previous), 0);
});

test('Sherline uses physical millimetres for the scaled controller and follows the CNC table', () => {
  const m = new Machine(mill);
  m.setCnc(true);
  const { add, target, select, presets } = stage(m);
  const face = add('Controller face'), table = add('Table');
  face.rotation.y = Math.PI / 3;
  face.scale.setScalar(.001);
  select('Fit');
  select('Controller');
  near(target.distanceTo(face.localToWorld(new Vector3(19, 1, 0))), 0);
  select('Cut view');
  const x = target.x;
  table.position.x += .012;
  presets.update();
  near(target.x, x + .012);
});

test('Unimat preserves cabinet selection, blocks probe motion during pause and restores Fit after Park', () => {
  const m = new Machine(lathe);
  const { add, rig, select } = stage(m);
  rig.showCabinet = () => {};
  for (const panel of lathe.enclosure.panels) add(panel.links[0].node);
  add(lathe.base);
  add(lathe.toolRack.node);
  assert.equal(select('Fit').name, 'Cabinet');
  select('Gauge', true);
  assert.ok(!m.gauge.active);
  select('Gauge');
  assert.ok(m.gauge.active);
  assert.equal(select('Park').name, 'Cabinet');
  assert.ok(!m.gauge.active);
  m.cabinet = false;
  assert.equal(select('Tools').enclosed, true);
  assert.equal(select('Fit').enclosed, false);
});
