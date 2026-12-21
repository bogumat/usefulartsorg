import { ControlSection } from '../../../engine/ui/control-section.jsx';
import { BoxGeometry, Mesh, MeshStandardMaterial } from '../../../engine/rendering/three.js';
import { simulated } from '../simulation/definition.js';

export function Controls({ model, redraw }) {
  return <>
    <ControlSection title="Axes" readout={model.gap.toFixed(1) + ' mm'}>
      <label className="row">Jaw gap
        <input type="range" min={model.minimum} max="40" step="0.1" value={model.gap}
          onChange={e => { model.move(e.target.valueAsNumber); redraw(); }}/>
      </label>
    </ControlSection>
    {simulated && <ControlSection title="Material" readout={model.loaded ? '24 mm' : 'Empty'}>
      <button disabled={model.busy || model.gap <= 24} onClick={() => { model.swapBlank(); redraw(); }}>
        {model.loaded ? 'Remove blank' : 'Load blank'}
      </button>
    </ControlSection>}
  </>;
}

export function machineStatus(model) {
  if (model.busy) return { state: 'running', message: 'Moving jaw' };
  if (model.clamped) return { state: 'complete', message: 'Blank clamped' };
  return { state: 'ready', message: model.gap ? 'Jaw stationary' : 'Jaws closed' };
}

export function Run({ model, redraw }) {
  return <div className="row">
    <button className="primary" onClick={() => { model.toggle(); redraw(); }}>{model.command}</button>
  </div>;
}

export function Guide() {
  return <p>Set the gap with the slider or click the moving jaw to close, stop or open it.
    {simulated && ' The blank stops the jaw at 24 mm. Open the jaws before removing the blank.'}</p>;
}

export function bind(scene, model) {
  const base = scene.getObjectByName('Vice');
  const jaw = base.getObjectByName('SlidingJaw');
  const handle = jaw.getObjectByName('Handle');
  const initial = handle.rotation.z;
  const targets = new Map([[jaw, {
    kind: 'button', object: jaw, component: model,
    hint: () => ['Sliding jaw', model.command], activate: () => model.toggle(),
  }]]);
  let blank;
  if (simulated) {
    // Mesh coordinates are metres. The stock sits on the slide at Y=54 mm.
    blank = new Mesh(new BoxGeometry(.052, .042, .024), new MeshStandardMaterial({ color: 0xe5ad6f }));
    blank.position.set(0, .075, .0065);
    base.add(blank);
  }
  return { base, targets, update() {
    jaw.position.z = (16 + model.gap) / 1000;
    handle.rotation.z = initial + (model.gap - 40) * 2 * Math.PI / 4;
    if (blank) blank.visible = model.loaded;
    scene.updateMatrixWorld(true);
  } };
}
