import { useMemo, useState } from 'react';
import { planGcode } from '../processes/gcode.js';
import { TimeLapse } from './time-lapse.jsx';
import { ControlSection } from './control-section.jsx';

const playbackSpeeds = [1, 2, 5, 10, 20];

function duration(seconds) {
  const s = Math.ceil(seconds);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

// Top view in stock coordinates. Keep the drawn paths static while the
// live marker and the physical table move. Draw air travel beneath the cut.
function Toolpath({ plan, model, large = false }) {
  const { length, width } = model.blank;
  const { x, z } = model.setup ?? { x: 0, z: 0 };
  const paths = useMemo(() => {
    const cuts = [],
      travel = [];
    let left = x - length / 2,
      right = x + length / 2,
      bottom = -z - width / 2,
      top = -z + width / 2;
    const surface = plan.stockZero ? plan.origin.Z : model.process.datum(model.blank).Z;
    for (const { from, to, type, rpm } of plan.moves) {
      if (type !== 'feed' && type !== 'rapid') continue;
      for (const { X, Y } of [from, to]) {
        left = Math.min(left, X);
        right = Math.max(right, X);
        bottom = Math.min(bottom, Y);
        top = Math.max(top, Y);
      }
      const path = type === 'feed' && rpm && Math.min(from.Z, to.Z) < surface ? cuts : travel;
      path.push(
        'M' + from.X.toFixed(3) + ' ' + -from.Y.toFixed(3) + 'L' + to.X.toFixed(3) + ' ' + -to.Y.toFixed(3),
      );
    }
    return {
      cut: cuts.join(''),
      travel: travel.join(''),
      box: [left - 3, -top - 3, right - left + 6, top - bottom + 6].join(' '),
    };
  }, [plan, length, width, x, z]);
  return (
    <svg viewBox={paths.box} role="img" aria-label="Toolpath from above">
      <rect
        x={x - length / 2}
        y={z - width / 2}
        width={length}
        height={width}
        fill="#0e221c"
        stroke="#477766"
        strokeWidth={large ? 0.35 : 1}
      />
      {large && <path d={paths.travel} stroke="#b1845d" strokeWidth=".32" strokeDasharray="1.4 1" fill="none" />}
      <path
        d={paths.cut}
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth={large ? 0.68 : 2.9}
        fill="none"
      />
      {large && (
        <path
          d="M-1.8 0h3.6M0 -1.8v3.6"
          transform={`translate(${plan.origin.X} ${-plan.origin.Y})`}
          stroke="#ff942d"
          strokeWidth=".45"
        />
      )}
      {model.job && <circle cx={model.axes.X.position} cy={-model.axes.Y.position} r="3.5" fill="#ff942d" />}
    </svg>
  );
}

function ProgramPreview({ model, plan, error, Modal, close }) {
  const { name, source } = model.program;
  return (
    <Modal title="G-code preview" close={close}>
      <div className="program-preview">
        <div className="row">
          <b>{name}</b>
          {plan && <span>{duration(plan.seconds)} at 1×</span>}
        </div>
        {plan && (
          <>
            <Toolpath plan={plan} model={model} large />
            <div className="row path-key">
              <span>Cut</span>
              <span>Travel</span>
              <span>+ Work zero</span>
            </div>
            {plan.notes.map(note => (
              <div className="note" key={note}>
                {note}
              </div>
            ))}
          </>
        )}
        {error && <p className="program-error">{error}</p>}
        {source && (
          <pre tabIndex={0} aria-label="G-code source">
            {source
              .split(/\r\n?|\n/)
              .map((line, i) => String(i + 1).padStart(4) + '  ' + line)
              .join('\n')}
          </pre>
        )}
        <div className="note">
          Absolute moves use the axis readouts. The initial zero is at the centre of the top face. Files stay in
          this tab.
        </div>
      </div>
    </Modal>
  );
}

export function CncProgram({ model, redraw, showWork, inspect, Modal, usbInput }) {
  const [preview, setPreview] = useState(false);
  const { program, job, stock, tool, drive, playback, usb } = model;
  const { mounted, locked, reading } = usb;
  const moving = model.feeding || model.running;
  const pose =
    moving || job
      ? null
      : Object.values(model.axes)
          .map(a => a.ticks + '/' + a.datum)
          .join(',');
  const { plan, error } = useMemo(() => {
    if (!mounted || !model.secured) return {};
    if (job) return { plan: job.plan };
    if (program.error || !pose) return { error: program.error };
    try {
      return { plan: planGcode(program.source, model) };
    } catch (e) {
      return { error: e.message };
    }
  }, [mounted, program, job, stock, tool, pose, model.secured, model.setup?.revision, job ? 0 : drive.target]);
  const ready = plan && tool && stock && model.secured && !locked;
  const line = job?.current.line;
  const blocks = useMemo(() => program.source?.split(/\r\n?|\n/), [program]);
  async function upload(event) {
    const files = Array.from(event.target.files);
    event.target.value = '';
    const pending = usb.addFiles(files);
    redraw();
    await pending;
    redraw();
  }
  const run = () => {
    if (job) {
      if (job.paused) job.paused = false;
      else job.pause(model);
    } else {
      model.runProgram();
      if (model.job) showWork();
    }
    redraw();
  };
  const released = model.message === 'Part separated' && model.parts.items.at(-1);
  const complete = !!released || model.message === 'Program complete';
  const status =
    model.message ||
    (!mounted && (usb.plug.moving ? usb.plug.target ? 'Inserting USB…' : 'Ejecting USB…' : 'USB disconnected')) ||
    (reading && 'Reading USB files…') ||
    error ||
    (job
      ? job.paused
        ? 'Paused'
        : 'Line ' + line
      : moving
        ? 'Stop motion first'
        : !stock
          ? 'Load a blank'
          : !model.secured
            ? model.canPosition ? 'Drag stock or a step clamp' : 'Close step clamps'
            : !tool
              ? 'Choose a tool in Setup'
              : program.suggestedTool && tool.name !== program.suggestedTool
                ? 'Ø2 mm end mill suggested'
                : plan?.notes.join(' · ') || 'Ready');
  return (
    <>
      <ControlSection title="G-code" className="pass gcode" actions={<>
          <input
            hidden
            ref={usbInput}
            multiple
            type="file"
            aria-label="G-code file"
            accept=".nc,.ngc,.tap,.gcode,.gco,.cnc,.gc,.txt,.ncc,.ncg"
            disabled={!mounted || locked}
            onChange={upload}
          />
          <button className="usb-eject" disabled={locked} title={job ? 'Stop the program before ejecting' : undefined}
            onClick={() => { usb.toggle(); redraw(); }}>
            {usb.plug.target ? '⏏ Eject USB' : 'Insert USB'}
          </button>
          <button disabled={!mounted || locked} onClick={() => usbInput.current.click()} aria-label="Upload G-code">
            {reading ? 'Reading…' : '↑ Upload'}
          </button>
        </>}>
        <div className="row program-strip">
          {mounted ? <div className="program-file">
            <button className="program-thumb" disabled={locked} onClick={() => setPreview(true)}
              aria-label={'Preview ' + program.name} title={'Preview ' + program.name}>
              {plan && <Toolpath plan={plan} model={model} />}
              <small>Preview ↗</small>
            </button>
            <div className="usb-picker">
              <div className="row">
                <small>{job ? blocks[line - 1].trim() : 'USB · ' + usb.files.length + ' files'}</small>
                {plan && (
                  <small className="program-time" title="Time left at the current playback speed">
                    {complete ? '0:00' : duration((plan.seconds - (job?.elapsed ?? 0)) / playback)} left
                  </small>
                )}
              </div>
              <select aria-label="USB G-code file" value={usb.files.indexOf(program)}
                title={program.name} disabled={locked}
                onChange={e => { usb.select(usb.files[+e.target.value]); redraw(); }}>
                {usb.files.map((file,i) => <option key={i} value={i}>{file.name}</option>)}
              </select>
            </div>
          </div> : <div className="usb-empty">Insert the USB stick to browse G-code.</div>}
        </div>
        <TimeLapse label="Playback speed" speeds={playbackSpeeds} value={playback}
          onChange={speed => { model.playback = speed; redraw(); }}/>
        {job && <progress aria-label="Program progress" max={job.plan.seconds} value={job.elapsed} />}
        <div className="row pass-status">
          <div
            role={error ? 'alert' : 'status'}
            className="status"
            data-ready={complete || (!model.message && (!!job || !!ready))}
          >
            {status}
          </div>
          {!!model.chips?.count && (
            <button
              className="brush"
              onClick={() => {
                model.chips.clear();
                redraw();
              }}
            >
              Clear chips
            </button>
          )}
        </div>
        <div className="row">
          {released ? (
            <button className="primary" onClick={() => inspect(released)}>Inspect part</button>
          ) : (
            <button className="primary" disabled={!job && !ready} onClick={run}>
              {job ? (job.paused ? '▶ Resume' : 'Pause') : '▶ Run G-code'}
            </button>
          )}
          {job ? (
            <button
              onClick={() => {
                model.stop();
                redraw();
              }}
            >
              Stop
            </button>
          ) : (
            <button
              disabled={!stock?.history.length}
              onClick={() => {
                model.undo();
                redraw();
              }}
            >
              ↶ Undo
            </button>
          )}
        </div>
      </ControlSection>
      {preview && <ProgramPreview {...{ model, plan, error, Modal }} close={() => setPreview(false)} />}
    </>
  );
}
