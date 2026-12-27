import { useState } from 'react';
import { NumberField } from '../../../website/components/axis.jsx';
import { boardZ, height } from '../simulation/layout.js';
import { defaultRegistration, distance, measureRegistration, transform, validRegistration } from '../simulation/registration.js';
import { downHeight, fieldAt } from '../simulation/vision.js';

// The lens is normal to the PCB. Convert a tap into a jog in the board
// plane, without snapping to a nearby marker or looking up its location.
export function RegistrationTarget({ model, redraw }) {
  function aim(event) {
    if (!event.detail || !model.registering) return;
    const box = event.currentTarget.getBoundingClientRect();
    const scale = fieldAt(downHeight - height(boardZ), model.downZoom) / Math.min(box.width, box.height);
    model.jog((event.clientX - box.left - box.width / 2) * scale,
      (box.top + box.height / 2 - event.clientY) * scale);
    redraw();
  }
  // Keyboard users have the same motion through the four nudge controls.
  return <button className="pnp-aim" tabIndex={-1} aria-hidden="true" onClick={aim}/>;
}

const trial = { x: 1.2, y: -.8, angle: 1 };
const describe = ({ x, y, angle }) => 'X ' + x.toFixed(2) + ' · Y ' + y.toFixed(2) + ' · ' + angle.toFixed(2) + '°';

export function Registration({ model, select, redraw, view }) {
  const [draft, setDraft] = useState(null);
  const [points, setPoints] = useState([]);
  const { mount, correction } = model.registration;
  const manual = !!(mount.x || mount.y || mount.angle || correction.x || correction.y || correction.angle);
  const fixture = model.nominal;

  function visit(index) {
    const mark = fixture.fiducials[index];
    model.jog(mark.x - model.x, mark.y - model.y);
    redraw();
  }
  function start() {
    if (!model.beginRegistration(draft)) return;
    setDraft(null);
    setPoints([]);
    visit(0);
    select('Down camera');
  }
  function finish(result) {
    if (result) {
      if (!model.setRegistration({ mount, correction: result.correction })) return;
    } else model.cancelRegistration();
    select(result ? 'PCB' : 'Work view');
    redraw();
  }

  if (!model.registering) {
    const disabled = model.locked || !!model.placed;
    if (!draft || disabled) return <div className="row pnp-registration">
      <button disabled={disabled} title={disabled ? 'Use an empty board with the job stopped' : undefined}
        onClick={() => setDraft(manual ? mount : trial)}>Register board</button>
      <small>{manual ? describe(correction) : 'Automatic'}</small>
    </div>;
    return <div className="pnp-registration">
      <p>Shift and rotate the empty board. Locate three marks with the down camera.</p>
      <div className="pnp-offsets">
        {['x', 'y', 'angle'].map(key => {
          const label = key === 'angle' ? 'Angle °' : key.toUpperCase() + ' mm';
          return <label key={key}>{label}
            <NumberField label={'Mount ' + label} min={-2} max={2} step={.1} value={draft[key].toFixed(1)}
              apply={n => setDraft(d => ({ ...d, [key]: n }))}/>
          </label>;
        })}
      </div>
      <div className="row">
        <button className="primary" onClick={start}>Mount board</button>
        <button onClick={() => { model.setRegistration(defaultRegistration()); setDraft(null); redraw(); }}>Automatic</button>
        <button onClick={() => setDraft(null)}>Cancel</button>
      </div>
    </div>;
  }

  if (points.length === 3) {
    const result = measureRegistration(fixture, points);
    const ok = result.residual <= .2 && validRegistration({ mount, correction: result.correction });
    const first = fixture.placements[0];
    const pad = transform(first, fixture.board, mount);
    const corrected = transform(first, fixture.board, result.correction);
    return <div className="pnp-registration">
      <div aria-live="polite">
        <p>Measured · {describe(result.correction)}</p>
        <output data-pass={ok}>F3 error {result.residual.toFixed(3)} mm · {ok ? 'Pass' : 'Retry'} (≤ 0.20)</output>
        <p>{first.ref} error {distance(first, pad).toFixed(2)} → {distance(corrected, pad).toFixed(2)} mm</p>
      </div>
      <div className="row">
        <button className="primary" disabled={!ok} onClick={() => finish(result)}>Apply registration</button>
        <button onClick={() => { setPoints([]); visit(0); select('Down camera'); }}>Retry</button>
        <button onClick={() => finish(null)}>Cancel</button>
      </div>
    </div>;
  }

  const index = points.length;
  const mark = transform(fixture.fiducials[index], fixture.board, mount);
  const centred = distance(model, mark) <= .15;
  function record() {
    setPoints([...points, { x: model.x, y: model.y }]);
    if (index < 2) visit(index + 1);
  }
  return <div className="pnp-registration">
    <p aria-live="polite">F{index + 1} of 3 · {centred ? 'Centred within 0.15 mm' : 'Tap the gold centre or nudge the camera.'}</p>
    <div className="row pnp-nudge">
      <small>0.05 mm</small>
      {[[-1, 0, 'X−'], [1, 0, 'X+'], [0, -1, 'Y−'], [0, 1, 'Y+']].map(([dx, dy, label]) =>
        <button key={label} aria-label={'Nudge ' + label}
          onClick={() => { model.jog(.05 * dx, .05 * dy); redraw(); }}>{label}</button>)}
    </div>
    <div className="row">
      {view === 'Down camera'
        ? <button className="primary" disabled={!centred} onClick={record}>{['Record F1', 'Record F2', 'Check F3'][index]}</button>
        : <button className="primary" onClick={() => select('Down camera')}>Show lens</button>}
      <button onClick={() => visit(index)}>Revisit F{index + 1}</button>
      <button onClick={() => finish(null)}>Cancel</button>
    </div>
  </div>;
}
