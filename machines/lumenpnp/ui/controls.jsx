import { ControlSection } from '../../../engine/ui/control-section.jsx';
import { RunProgress } from '../../../engine/ui/time-lapse.jsx';
import { AlignmentSetup } from './alignment.jsx';
import { Teaching, TeachingRun } from './teaching.jsx';
import { Inspection, InspectionRun } from './inspection.jsx';
import { beginInspection } from '../simulation/inspection.js';
import { ImportJob } from './import.jsx';
import { Registration } from './registration.jsx';
import { Recovery } from './feeders.jsx';
import { Job, Material } from './board.jsx';
import { nozzles, park, travelZ } from '../simulation/layout.js';

export { Hardware, ViewControls } from './vision.jsx';
export { bind } from '../simulation/bindings.js';

export function machineStatus(model) {
  const state = model.running ? 'running' : model.locked ? 'paused' : model.complete ? 'complete' : 'ready';
  const board = model.boardId === 'custom' ? 'Import' : model.board.label;
  return { state, message: board + ' · ' + model.stage };
}

function Axes({ model, redraw, AxisColumn }) {
  // The job samples a continuous XY pose. Read it directly so dragging,
  // jogging and automatic moves all use the same down-camera coordinates.
  const position = id => id === 'X' ? model.x : model.y;
  const jog = (id, distance) => id === 'X' ? model.jog(distance, 0) : model.jog(0, distance);
  const move = (id, value) => jog(id, value - position(id));
  const controls = { move, command: move, jog: (id, direction) => jog(id, direction * model.jogSize) };
  return <ControlSection title="Axes" readout={<small>Down camera · mm</small>}>
    <fieldset disabled={model.locked} title={model.locked ? 'Stop the job before jogging' : undefined}>
      <div className="axis-columns">
        {model.spec.axes.map(spec => {
          const [minTicks, maxTicks] = spec.limits, ticks = position(spec.id);
          const axis = { spec, minTicks, maxTicks, ticks, datum: 0, quantum: 1, stride: .01,
            display: () => ticks.toFixed(2) };
          return <AxisColumn key={spec.id} axis={axis} model={controls} redraw={redraw} inches={false}/>;
        })}
      </div>
      <div className="row pnp-jog">
        <span>Jog</span>
        <div className="units" role="group" aria-label="Jog increment">
          {[.1, 1, 10].map(size => <button key={size} aria-pressed={model.jogSize === size}
            onClick={() => { model.jogSize = size; redraw(); }}>{size} mm</button>)}
        </div>
        <button onClick={() => { model.jog(park.x - model.x, park.y - model.y); redraw(); }}>Park</button>
      </div>
    </fieldset>
  </ControlSection>;
}

function Tool({ model }) {
  return <ControlSection title="Tool" readout={<small>Dual vacuum</small>}>
    <div className="pnp-tools">
      <small>Tip</small><small>Z mm</small><small>Angle</small><small>Part</small>
      {nozzles.map(({ tip }, i) => {
        const part = model.board.placements[model.held[i]];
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

export function Controls(props) {
  if (props.model.teaching) return <Teaching {...props}/>;
  if (props.model.inspection) return <Inspection {...props}/>;
  return <>
    <Axes {...props}/>
    <Tool {...props}/>
    <Material {...props}/>
    <ControlSection title="Setup">
      <Registration key={props.model.boardId + props.model.nominal.label} {...props}/>
      {!props.model.registering && <>
        <ImportJob {...props}/>
        <Teaching {...props}/>
        <AlignmentSetup {...props}/>
      </>}
    </ControlSection>
    <Job {...props}/>
  </>;
}

export function Run({ model, redraw, select, view }) {
  if (model.teaching) return <TeachingRun {...{ model, redraw, select, view }}/>;
  if (model.inspection) return <InspectionRun {...{ model, redraw, select }}/>;
  if (model.fault?.progress === null) return <Recovery {...{ model, select, redraw }}/>;
  if (model.registering) return <div className="row">
    <button className="primary" onClick={() => select('Down camera')}>View marker</button>
    <button onClick={() => { model.cancelRegistration(); select('Work view'); redraw(); }}>Cancel setup</button>
  </div>;
  const act = command => () => { command(); redraw(); };
  const pulseReady = model.complete && model.boardId === 'pulse';
  return <>
    <RunProgress label="Job progress" fraction={model.progress} remaining={model.remaining} speed={model.timeScale}/>
    {pulseReady && <p className="pnp-test">{model.testing ? 'J1 connected · LEDs blinking at two rates' : 'The LED test connects the J1 power header.'}</p>}
    <div className="row">
      {pulseReady && <button aria-pressed={model.testing} onClick={act(() => {
        model.toggleTest();
        if (model.testing) select('PCB');
      })}>{model.testing ? 'Stop test' : 'Run LED test'}</button>}
      {model.complete && !model.testing && <button onClick={act(() => {
        beginInspection(model);
        select('Down camera');
      })}>Inspect board</button>}
      {model.complete
        ? <button className="primary" onClick={act(() => model.resetMaterial())}>New board</button>
        : <>
          <button className="primary" onClick={act(() => model.toggle())}>
            {model.running ? 'Pause' : model.locked ? 'Resume' : '▶ Start'}
          </button>
          <button disabled={model.running || !!model.fault} title={model.running ? 'Pause the job first' : 'Execute one action and pause'}
            onClick={act(() => model.step())}>Step</button>
          <button disabled={!model.locked} onClick={act(() => model.endJob())}>Stop</button>
        </>}
    </div>
  </>;
}

export function Guide() {
  return <>
    <p>Choose Practice to place 14 identical resistors from a strip, or Pulse 12 to populate a blue LED ring board from eight powered feeders. The head starts homed. Both boards stay mounted and keep their own progress. Choose Work to see the route, then Start.</p>
    <p>To build Pulse 12, select it and choose Download KiCad ZIP in Job. The project includes a schematic, PCB, parts list and placement files. After reflow, solder the power header or leads at J1. Two timers flash groups of six amber LEDs at different rates. This 5 V prototype has not been tested on hardware.</p>
    <p>After all 42 placements, choose Run LED test to connect J1 and watch the board blink at 1×. The LEDs follow the two nominal timer periods. Space pauses the preview. Stop test leaves the placements intact.</p>
    <p>Machine sound in the top bar controls travel, vacuum and feed sounds. Try Next pick at 1× to hear the sprocket clicks.</p>
    <p>Upload a top-side KiCad placement CSV in millimetres. For routed artwork, try the example ZIP or include the CSV, Edge.Cuts, front copper, mask, silkscreen and drills in a ZIP with a shared origin. Select a value to highlight its placements. Each value and footprint gets a feeder. Select any of the 50 slots to move or swap it. Load board mounts the job on the left fixture. Use Edit feeder assignments on Pulse 12 or an import before starting or after stopping a partial run.</p>
    <p>Teach feeder on an empty board lets you mount a reel, thread the tape and advance to the first pocket. Use the down camera to centre the pickup, test it and return the part before saving.</p>
    <p>Register board lets you shift or rotate an empty board. Mount it, centre the gold marker under the down camera by clicking it or nudging the axes, then record each point. F1 and F2 determine the correction. Check it at F3 before applying.</p>
    <p>In Material → Simulate a feeder fault, choose a slot, load a different reel or simulate a gap or missed pickup. The job pauses before a failed transfer. Inspect the pocket, then load the correct reel, advance the tape or retry the pick.</p>
    <p>Step runs one action and waits. The first three steps locate the board fiducials with the downward camera. The next two pick parts. Follow red N1 and blue N2 in Nozzles. Lowering one tip raises the other.</p>
    <p>Choose PiP to show both camera feeds. Drag a feed to move it or drag any corner to resize it. Double-click a corner to reset that feed.</p>
    <p>Select a feed to enlarge it, adjust its zoom, then choose Back to return to the machine. Each lens remembers its own zoom.</p>
    <p>Choose Cameras, then Down to look through the lens on the head. Next fiducial stops over each board marker during the initial scan. X and Y measure the position of the lens in mm. The tips sit about 65 mm in front of it.</p>
    <p>Up looks through the fixed lens on the left. Next alignment pauses with a part centred. Turn on Pickup variation in Setup before starting to see the original pickup in coral, the target in mint and the measured XY and angle corrections. Side shows the same operation from beside the lens.</p>
    <p>For Pulse 12 or an imported board choose Feeders, then Pick window. Next pick shows the descent, lift and tape advance at 1× and pauses. Watch the next pocket slide between the red pointers. Reels shows the same feed from the supply side. Bank shows the installed feeders. Switch between Front and Rear when both rails are in use.</p>
    <p>Choose Map in Job to see open, held and placed parts. Select the diagram to inspect the PCB. Material follows the active feeder. Choose All to compare loaded slots. Strip shows the stationary Practice tape.</p>
    <p>After assembly, Inspect board opens the down camera. Scan all checks every placement. Practice defects introduces missing, displaced, rotated or reversed parts. Choose Next issue and Rework to correct the selected part. Finish leaves the original job intact.</p>
    <p>Pause holds the job. Use Step to finish an action or Resume for continuous operation. Stop returns held parts to their pockets and keeps placements. Stop or finish the job before changing boards.</p>
    <p>When idle, drag the head, adjust the camera coordinates or jog in 0.1, 1 or 10 mm steps. X increases to the right and Y towards the rear. Park moves the head clear of the boards.</p>
    <p>New board or Reset material replaces only the selected PCB and refills its feeders. Undo reverses the last run or material reset on that board. Returning to a saved job leaves it paused.</p>
    <p className="note">Illustrative simulation. The camera renders the scene using a model lens. Automatic alignment uses known coordinates. Manual registration uses your readings. Adhesion and successful transfers are idealised. This model cannot calibrate or control physical hardware.</p>
  </>;
}
