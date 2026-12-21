import test from 'node:test';
import assert from 'node:assert/strict';
import { OrbitControls, OrthographicCamera, Vector3 } from '../rendering/three.js';
import { workshopCamera } from '../rendering/workshop-camera.js';

const overview = new Vector3(.64, .58, .48);
const centre = new Vector3(.01, .2, -.03);
const closeUp = new Vector3(.058, .05, 0);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} ≠ ${b}`);

function setup(aspect) {
  const camera = new OrthographicCamera(-1, 1, 1, -1, .001, 12);
  camera.position.z = 2;
  const controls = new OrbitControls(camera);
  const nav = workshopCamera(camera, controls, () => {});
  function select(frame, offsetY = 0) {
    if (frame === overview) controls.target.copy(centre);
    else controls.target.set(.12, .34, 0);
    camera.position.copy(controls.target);
    camera.position.z += 2;
    camera.lookAt(controls.target);
    nav.preset(frame, frame === overview);
    nav.project(aspect, frame, offsetY);
    nav.sync();
    assert.equal(nav.following, true);
  }
  select(overview);
  const span = () => 2 * Math.min(camera.top, camera.right) / camera.zoom;
  return { camera, controls, nav, select, span };
}

test('close-ups start at the requested fit and share the overview zoom range', () => {
  for (const aspect of [1.6, .55]) {
    const { camera, nav, select, span } = setup(aspect);
    nav.zoom(.0001);
    const widest = span();
    assert.ok(widest > overview.length());
    nav.zoom(10000);
    const closest = span();
    assert.ok(closest < closeUp.y);
    for (const frame of [closeUp, new Vector3(.204, .185), new Vector3(.35, .19), new Vector3(.23, .238)]) {
      select(frame);
      near(2 * camera.top / camera.zoom, Math.max(frame.y, frame.x / aspect));
      nav.zoom(.0001);
      near(span(), widest);
      nav.zoom(10000);
      near(span(), closest);
    }
  }
});

test('a wide cursor zoom recovers the whole machine without locking pan or resetting the angle', () => {
  const { camera, controls, select, nav } = setup(1.6);
  select(closeUp);
  controls.target.set(-1, .8, .5);
  camera.position.copy(controls.target).add(new Vector3(1, 1, 1));
  camera.lookAt(controls.target);
  const angle = camera.quaternion.clone();
  camera.zoom = controls.minZoom;
  controls.update();
  near(controls.target.distanceTo(centre), 0);
  near(camera.quaternion.angleTo(angle), 0);
  assert.equal(nav.following, false);
  camera.position.x += .25;
  controls.target.x += .25;
  controls.update();
  near(controls.target.x, centre.x + .25);
});

test('vertical framing offsets respect manual input across resizes and resume on preset selection', () => {
  const { camera, controls, nav, select, span } = setup(1.5);
  const print = new Vector3(.204, .185);
  select(print, -.05);
  near(controls.target.y, .34 - .05);
  nav.project(1.5, print, -.1);
  near(controls.target.y, .34 - .1);
  nav.zoom(.8);
  const target = controls.target.clone(), distance = span();
  nav.project(.75, print, -.025);
  near(controls.target.distanceTo(target), 0);
  near(span(), distance);
  select(print, -.025);
  near(controls.target.y, .34 - .025);
  camera.position.y += .1;
  controls.target.y += .1;
  controls.update();
  assert.equal(nav.following, false);
});
