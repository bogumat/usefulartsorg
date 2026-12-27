import { ControlSection } from '../../../engine/ui/control-section.jsx';
import { slotName, slotNumbers } from '../simulation/slots.js';
import { railView } from '../simulation/feeder-views.js';
import { height, nozzles, stripZ } from '../simulation/layout.js';
import { downHeight, fieldAt } from '../simulation/vision.js';
import {
  aimPickup, beginTeaching, cancelTeaching, nudgePickup, startTeachingMove, teachingSlots, validPickup,
} from '../simulation/teaching.js';

export function TeachingTarget({ model, redraw }) {
  function aim(event) {
    if (!event.detail || !model.teaching) return;
    const box = event.currentTarget.getBoundingClientRect();
    const surface = height(stripZ + model.teaching.lane.height);
    const scale = fieldAt(downHeight - surface, model.downZoom) / Math.min(box.width, box.height);
    nudgePickup(model, (event.clientX - box.left - box.width / 2) * scale,
      (box.top + box.height / 2 - event.clientY) * scale);
    redraw();
  }
  return <button className="pnp-aim pnp-teach-target" tabIndex={-1} aria-hidden="true" onClick={aim}/>;
}

const steps = {
  mount: [0, 'Mount reel', 'Reels'],
  thread: [1, 'Thread tape', 'Reels'],
  advance: [2, 'Advance to pocket', 'Pick window'],
  locate: [3, 'Teach pickup', 'Down camera'],
  teach: [3, 'Test pick', 'Pick window'],
  held: [4, 'Return part', 'Pick window'],
  save: [4, 'Save pickup', 'Feeders'],
};

function instructions({ stage, lane, ref, tip, moving }) {
  switch (stage) {
    case 'mount': return 'Choose a reel. Its matching slot is empty for this exercise.';
    case 'thread': return 'Guide the leader into the feeder and route the cover film back through the peel gears.';
    case 'advance': return 'Advance one ' + lane.pitch + ' mm pocket to bring ' + ref + ' between the red pointers.';
    case 'locate': return 'The pocket is ready. Open the down camera to set the pickup point.';
    case 'teach': return moving ? 'Testing the pickup at the measured point.' : 'Tap the centre of ' + ref + ' or use the jog buttons.';
    case 'held': return moving ? 'Lowering the part back into its pocket.' :
      'N' + (tip + 1) + ' holds ' + ref + '. Return it to the same pocket to keep the full reel.';
    case 'save': return 'Part returned. Save this pickup point for all parts from ' + slotName(lane).toLowerCase() + '.';
  }
}

function TeachAim({ model, redraw, select, view }) {
  const { offset } = model.teaching;
  const error = Math.hypot(offset.x, offset.y);
  return <>
    <output data-pass={validPickup(offset)} aria-live="polite">
      {validPickup(offset) ? 'Centred' : 'Off centre'} · {error.toFixed(3)} mm / 0.15 mm
    </output>
    <div className="row pnp-nudge">
      <small>0.05 mm</small>
      {[[-1, 0, 'X−'], [1, 0, 'X+'], [0, -1, 'Y−'], [0, 1, 'Y+']].map(([dx, dy, label]) =>
        <button key={label} aria-label={'Nudge ' + label}
          onClick={() => { nudgePickup(model, .05 * dx, .05 * dy); redraw(); }}>{label}</button>)}
    </div>
    {view === 'Down camera'
      ? <button onClick={() => { aimPickup(model); redraw(); }}>Reset aim</button>
      : <button onClick={() => select('Down camera')}>Show lens</button>}
  </>;
}

export function Teaching({ model, select, redraw, view }) {
  if (model.boardId === 'practice' || model.registering) return null;
  const slots = teachingSlots(model);
  const saved = model.setups[model.boardId].pickups;
  function begin(type) {
    if (!beginTeaching(model, type)) return;
    select(railView('Reels', model.teaching.lane.rear));
    redraw();
  }
  const t = model.teaching;
  if (!t) {
    const next = model.bank.placements.find(p => !saved[p.type] && slots.some(l => l.type === p.type)) ?? slots[0];
    const count = Object.keys(saved).length;
    return <div className="row pnp-teach-button">
      <button disabled={model.locked || !!model.placed || !next} onClick={() => begin(next.type)}
        title="Practise loading and calibrating a reel before assembly">Teach feeder</button>
      <small>{count ? count + ' taught' : next ? 'Preset pickups' : 'Restore a slot first'}</small>
    </div>;
  }

  const { lane, type, tip, ref, stage, moving, pocket, offset } = t;
  const [step] = steps[stage];
  return <ControlSection title="Teach feeder" readout={<small>{lane.rear ? 'Rear' : 'Front'} · {slotName(lane)}</small>}>
    <div className="pnp-teach">
      <div className="pnp-steps">
        {['Mount', 'Thread', 'Index', 'Teach', 'Test'].map((label, i) =>
          <span key={label} data-active={i === step} data-done={i < step}>{label}</span>)}
      </div>
      <label>Reel
        <select aria-label="Reel to mount" value={type} disabled={moving || stage !== 'mount'}
          onChange={e => begin(e.target.value)}>
          {slots.map(l => <option key={l.type} value={l.type}>
            {slotNumbers(l)} · {l.rear ? 'Rear' : 'Front'} · {l.label}{saved[l.type] && ' · Taught'}
          </option>)}
        </select>
      </label>
      <p aria-live="polite">{instructions(t)}</p>
      {stage === 'teach' && !moving && <TeachAim {...{ model, redraw, select, view }}/>}
      <dl>
        <div><dt>Tape / pitch</dt><dd>{lane.width} mm / {lane.pitch} mm</dd></div>
        <div><dt>First part</dt><dd>{ref}</dd></div>
        <div><dt>Nozzle</dt><dd>N{tip + 1} · {nozzles[tip].tip}</dd></div>
        {step >= 3 && stage !== 'locate' && <div><dt>Pickup XY</dt>
          <dd>{(pocket.x + offset.x).toFixed(2)} · {(pocket.y + offset.y).toFixed(2)} mm</dd>
        </div>}
      </dl>
      {stage === 'save' && <button onClick={() => { aimPickup(model); select('Down camera'); redraw(); }}>Aim again</button>}
    </div>
  </ControlSection>;
}

export function TeachingRun({ model, select, redraw }) {
  const { stage, type, offset, moving } = model.teaching;
  const [, label, camera] = steps[stage];
  function next() {
    if (stage === 'locate') aimPickup(model);
    else if (stage === 'save') model.finishTeaching(type, offset);
    else if (!startTeachingMove(model)) return;
    select(camera);
    redraw();
  }
  return <div className="row">
    <button className="primary" disabled={moving || stage === 'teach' && !validPickup(offset)} onClick={next}>{label}</button>
    <button onClick={() => { cancelTeaching(model); select('Feeders'); redraw(); }}>Cancel</button>
  </div>;
}
