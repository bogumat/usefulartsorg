import { ControlSection } from '../../../engine/ui/control-section.jsx';
import { RunProgress } from '../../../engine/ui/time-lapse.jsx';
import { NumberField } from '../../../website/components/axis.jsx';
import { board, nozzles, park, placements, travelZ } from '../simulation/layout.js';

export { bind } from '../simulation/bindings.js';

export function machineStatus(model) {
  const state = model.running ? 'running' : model.locked ? 'paused' : model.complete ? 'complete' : 'ready';
  return { state, message: model.stage };
}

function Axes({ model, redraw }) {
  const jog = (dx, dy) => { model.jog(dx, dy); redraw(); };
  return <ControlSection title="Axes" readout={<small>Top camera · mm</small>}>
    <fieldset disabled={model.locked} title={model.locked ? 'Stop the job before jogging' : undefined}>
      {model.spec.axes.map(({ id, name, limits: [min, max] }) => {
        const value = id === 'X' ? model.x : model.y;
        const move = n => id === 'X' ? jog(n - value, 0) : jog(0, n - value);
        return <div key={id} className="row setting pnp-axis">
          <b>{id}</b>
          <input type="range" aria-label={name + ' travel'} {...{ min, max, value }} step=".01"
            onChange={e => move(e.target.valueAsNumber)}/>
          <NumberField label={id + ' position'} value={value.toFixed(2)} apply={move} min={min} max={max} step={.01}/>
        </div>;
      })}
      <div className="row pnp-jog">
        {[['X−', -10, 0], ['X+', 10, 0], ['Y−', 0, -10], ['Y+', 0, 10]].map(([name, x, y]) =>
          <button key={name} title={'Jog ' + name + ' 10 mm'} onClick={() => jog(x, y)}>{name}</button>)}
        <button onClick={() => jog(park.x - model.x, park.y - model.y)}>Park</button>
      </div>
    </fieldset>
  </ControlSection>;
}

function Tool({ model }) {
  return <ControlSection title="Tool" readout={<small>Dual vacuum</small>}>
    <div className="pnp-tools">
      <small>Tip</small><small>Z mm</small><small>Angle</small><small>Part</small>
      {nozzles.map(({ tip }, i) => {
        const part = placements[model.held[i]];
        return <div key={tip} className="pnp-tip" data-active={model.active === i}>
          <span><b>N{i + 1}</b> {tip}</span>
          <span>{(i ? 2 * travelZ - model.z : model.z).toFixed(2)}</span>
          <span>{Math.round(model.angles[i])}°</span>
          <output aria-label={'N' + (i + 1) + ' part'}>{part?.ref ?? '—'}</output>
        </div>;
      })}
    </div>
  </ControlSection>;
}

// Enlarge the 0603 footprints in this overview so individual transfers
// remain legible even with the 3D camera pulled back to fit the machine.
function MapView({ model, select }) {
  return <button className="pnp-map" aria-label="Inspect practice board" onClick={() => select('PCB')}>
    <svg viewBox="-33 -15 66 30" aria-hidden="true">
      {placements.map(({ ref, x, y, angle }, i) => {
        const state = i < model.placed ? 'placed' : model.held.includes(i) ? 'held' : 'open';
        const centre = x < board.x ? -13 : 13;
        const dx = x - board.x - centre;
        return <g key={ref} transform={'translate(' + (dx + centre * 1.3) + ' ' + (board.y - y) + ')'}
          data-part={state}>
          <rect x="-3.9" y="-1" width="7.8" height="2" rx=".36" transform={'rotate(' + angle + ')'}/>
          <text x={Math.sign(dx) * 5}
            y={angle ? .85 : (y < board.y ? -2.1 : 3.8)}>{ref}</text>
        </g>;
      })}
    </svg>
  </button>;
}

export function Controls({ model, redraw, select }) {
  const left = placements.length - model.placed - model.held.filter(i => i !== null).length;
  return <>
    <Axes {...{ model, redraw }}/>
    <Tool model={model}/>
    <ControlSection title="Material" readout={<small>0603 resistors</small>}>
      <div className="row pnp-stock">
        <span>8 mm strip</span>
        <output aria-label="Parts in strip">{left} left</output>
        <button onClick={() => select('Strip')}>Inspect strip</button>
      </div>
    </ControlSection>
    <ControlSection title="Job" readout={<small>{model.placed} / {placements.length} placed</small>}>
      <div className="pnp-steps">
        {['Locate', 'Pick', 'Align', 'Place'].map(label =>
          <span key={label} data-active={model.action === label.toLowerCase()}>{label}</span>)}
      </div>
      <MapView {...{ model, select }}/>
      <div className="row pnp-key"><span>Open</span><span>Held</span><span>Placed</span></div>
    </ControlSection>
  </>;
}

export function Run({ model, redraw }) {
  const act = command => () => { command(); redraw(); };
  return <>
    <RunProgress label="Job progress" fraction={model.progress} remaining={model.remaining} speed={model.timeScale}/>
    <div className="row">
      {model.complete
        ? <button className="primary" onClick={act(() => model.resetMaterial())}>New board</button>
        : <>
          <button className="primary" onClick={act(() => model.toggle())}>
            {model.running ? 'Pause' : model.locked ? 'Resume' : '▶ Start'}
          </button>
          <button disabled={model.running} title={model.running ? 'Pause the job first' : 'Execute one action and pause'}
            onClick={act(() => model.step())}>Step</button>
          <button disabled={!model.locked} onClick={act(() => model.endJob())}>Stop</button>
        </>}
    </div>
  </>;
}

export function Guide() {
  return <>
    <p>The head starts homed. A taped practice PCB is clamped between three mounts. The strip on its right holds 14 resistors. Choose Work to see the whole route, then Start to populate the board.</p>
    <p>Step runs one action and waits. The first three steps locate the gold fiducials with the downward camera. The next two pick R1 and R2. Follow the red N1 and blue N2 in Nozzles. Lowering one tip raises the other.</p>
    <p>Vision shows the upward camera. The head brings each resistor over the lens and turns it to match its pads. In PCB, watch each tip lower, release and retract. Select the job diagram to inspect the board at any time.</p>
    <p>Pause holds the current job. Use Step to finish an action or Resume for continuous operation. Stop returns held parts to the strip and keeps the placed ones. Start scans the board again and continues with the remaining parts.</p>
    <p>When idle, drag the head, adjust the camera coordinates or jog in 10 mm steps. X increases to the right and Y towards the rear. Park moves the head clear of the board.</p>
    <p>New board or Reset material replaces the PCB and refills the strip. Undo reverses the last run or material reset after the job stops. Returning to a saved job leaves it paused.</p>
    <p className="note">Illustrative simulation. The job assumes perfect registration, vacuum and adhesion. The cameras follow a known layout. This model cannot calibrate or control physical hardware.</p>
  </>;
}
