import { LaserControls, LaserGuide } from './laser-controls.jsx';
import { createRoot } from 'react-dom/client';
import { useEffect, useRef, useState } from 'react';
import { EvaLevelBars } from '../evangelion/level-bars';
import { observeTerrain } from '../../topography.js';
import { machines } from '../../machines/catalogue.js';
import { definitions } from './definitions.js';
import { restoreSession, saveSession } from './session.js';
import { createViewer } from './viewer.js';
import { MotorSound } from './audio.js';
import { PrintFile } from './print-file.jsx';
import { clock, timeScales } from './printer.js';
import { feedStep, filamentLabel, filamentTypes, hexColour, minExtrusionTemp } from './filament.js';
import { materials } from './processes.js';
import { CncProgram } from './cnc-program.jsx';
import { TimeLapse } from './time-lapse.jsx';
import { ControlSection } from './control-section.jsx';

const back = <a href="./#machines" className="back"><span aria-hidden="true">←</span> Machines</a>;

function Step({ axis, direction, model, redraw }) {
  const timer = useRef();
  function stop() { clearTimeout(timer.current); }
  useEffect(() => stop, []);
  function jog(repeat = false) {
    model.jog(axis.spec.id, direction, repeat);
    redraw();
  }
  function start(e) {
    if (e.button !== 0 || !e.isPrimary) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    stop();
    jog();
    function repeat() { jog(true); timer.current = setTimeout(repeat, 75); }
    timer.current = setTimeout(repeat, 360);
  }
  return <button className="jog" aria-label={axis.spec.id + (direction < 0 ? ' decrease' : ' increase')}
    onPointerDown={start} onLostPointerCapture={stop} onPointerUp={stop} onPointerCancel={stop}
    onClick={e => { if (!e.detail) jog(); }}>{direction < 0 ? '−' : '+'}</button>;
}

function NumberField({ value, label, apply, disabled = false }) {
  const [draft, setDraft] = useState(null);
  return <input className="numeric" aria-label={label} disabled={disabled} inputMode="decimal" value={draft ?? value}
    onFocus={e => { setDraft(value); e.target.select(); }}
    onChange={e => setDraft(e.target.value)}
    onBlur={() => {
      if (draft?.trim() && Number.isFinite(Number(draft))) apply(Number(draft));
      setDraft(null);
    }}
    onKeyDown={e => {
      if (e.key === 'Enter') e.currentTarget.blur();
      if (e.key === 'Escape') setDraft(null);
    }} />;
}

function AxisColumn({ axis, inches, model, redraw }) {
  const { id, name } = axis.spec;
  const unit = inches ? 25.4 : 1;
  const move = position => { model.move(id, position); redraw(); };
  const value = axis.display(inches);
  // The level tracks physical travel. Zeroing the readout only changes its datum.
  const level = { key: id, value: axis.ticks - axis.minTicks, max: axis.maxTicks - axis.minTicks };
  return <div className="axis">
    <div className="axis-label"><b>{id}</b>{name}</div>
    <div className="axis-track" style={{ '--travel': (100 * level.value / level.max) + '%' }}>
      <div aria-hidden="true"><EvaLevelBars columns={[level]} segments={14} labels={false}/></div>
      <input type="range" min={axis.minTicks} max={axis.maxTicks} step={axis.stride} value={axis.ticks}
        aria-label={id + ' travel'} aria-orientation="vertical" aria-valuetext={value + (inches ? ' in' : ' mm')}
        onChange={e => move(+e.target.value * axis.quantum)}/>
    </div>
    <NumberField label={id + ' position'} value={value} apply={n => {
      model.command(id, n * unit + axis.datum * axis.quantum); redraw();
    }}/>
    <div className="row">
      <Step {...{axis, model, redraw}} direction={-1}/><Step {...{axis, model, redraw}} direction={1}/>
    </div>
  </div>;
}

function CncControls({ model, redraw }) {
  const { stepsPerTurn } = model.spec.cnc;
  return <div className="cnc-controls row" role="group" aria-label="CNC jog increment">
    <span>Jog</span>
    <div className="units">
      {[[1, '1 step'], [stepsPerTurn / 10, '0.1 rev'], [stepsPerTurn, '1 rev']].map(([steps, label]) =>
        <button key={steps} aria-pressed={model.jogSteps === steps}
          onClick={() => { model.jogSteps = steps; redraw(); }}>{label}</button>)}
    </div>
    <button disabled={!model.job && !model.feeding && !model.running} onClick={() => { model.stop(); redraw(); }}>Stop</button>
  </div>;
}

function SlideControl({ model, slide, redraw, show }) {
  const [min, max] = model.slideLimits(slide);
  const { name, angular } = slide.spec;
  const bits = slide.spec.socket?.tools.find(tool => tool.bits)?.bits;
  const label = slide.released ? 'Tighten' : 'Unbolt';
  const move = value => { model.moveSlide(slide, value); redraw(); };
  return <>
    <div className="row setting slide-control">
      <span>{name}{angular && ' °'}</span>
      <input type="range" min={min} max={max} step="0.1" aria-label={name + (angular ? ' angle' : ' travel')} disabled={!slide.released}
        value={slide.position} aria-valuetext={slide.position.toFixed(1) + (angular ? '°' : ' mm')} onChange={e => move(+e.target.value)}/>
      <NumberField label={name + (angular ? ' angle in degrees' : ' position in mm')} value={slide.position.toFixed(1)} apply={move} disabled={!slide.released}/>
      <button aria-label={label + ' ' + name.toLowerCase()} data-released={slide.released} onClick={() => {
        model.toggleClamp(slide);
        if (slide.released && !angular) show();
        redraw();
      }}>{label}</button>
    </div>
    {slide.spec.socket && <div className="row setting attachments" role="group" aria-label="Tailstock tools">
      <span>Quill</span>
      {slide.spec.socket.tools.map(tool => <button key={tool.id} aria-pressed={slide.tool === tool}
        onClick={() => { model.toggleAttachment(slide, tool); redraw(); }}>{tool.name}</button>)}
      {bits && <select className="bit-size" aria-label="Drill bit" value={slide.bit?.id ?? ''}
        onChange={e => { model.selectBit(slide, bits.find(b => b.id === e.target.value) ?? null); redraw(); }}>
        <option value="">Bit –</option>
        {bits.map(bit => <option key={bit.id} value={bit.id}>Ø{bit.diameter}</option>)}
      </select>}
    </div>}
  </>;
}

function GaugeControls({ model, select, redraw }) {
  const { gauge, stock } = model;
  const { contact, surface, stroke, delta, diameter, limit } = gauge.measure(stock);
  const [min, max] = gauge.limits(stock);
  const move = x => { gauge.move(stock, x); redraw(); };
  const status = !stock ? 'No bar' : surface === null ? 'Off bar' : limit ? 'At limit' : contact ? 'Contact' : 'Clear';
  return <div className="gauge-controls" role="group" aria-label="Dial indicator">
    <div className="row gauge-reading" data-contact={contact}>
      <span>{status}</span>
      <span>ΔR <b>{contact ? (delta > 0 ? '+' : '') + delta.toFixed(2) : '—'}</b></span>
      <span>Ø <b>{contact ? diameter.toFixed(2) : '—'}</b></span>
      <span>Stroke <b>{stroke.toFixed(2)}</b> mm</span>
    </div>
    <div className="row gauge-traverse">
      <span>Along bar</span>
      <input type="range" aria-label="Gauge travel along bar" min={min} max={max} step=".1"
        value={gauge.station} onChange={e => move(+e.target.value)}/>
      <NumberField label="Gauge position from chuck in mm" value={gauge.station.toFixed(1)} apply={move}/>
      <button disabled={!contact} onClick={() => { gauge.zero(stock); redraw(); }}>Zero</button>
      <button disabled={surface === null} onClick={() => { gauge.toggleProbe(stock); redraw(); }}>
        {stroke > 0 ? 'Lift' : 'Touch'}</button>
      <button onClick={() => select('Park')}>Park</button>
    </div>
  </div>;
}

function Enclosure({ panels, redraw }) {
  const open = panels.some(panel => panel.target > .5);
  return <div className="enclosure" role="group" aria-label="Enclosure">
    {panels.map(panel => {
      const percent = Math.round(panel.value * 100);
      return <div key={panel.spec.id}>
        <button aria-pressed={panel.target > .5} aria-label={panel.spec.name}
          onClick={() => { panel.set(panel.target > .5 ? 0 : 1, true); redraw(); }}>
          {panel.spec.name} <span>{percent}%</span>
        </button>
        <input aria-label={panel.spec.name + ' opening'} type="range" min="0" max="100" value={percent}
          onChange={e => { panel.set(+e.target.value / 100); redraw(); }}/>
      </div>;
    })}
    <button onClick={() => { panels.forEach(panel => panel.set(open ? 0 : 1, true)); redraw(); }}>
      {open ? 'Close all' : 'Open all'}
    </button>
  </div>;
}

function Drive({ motor, power, redraw }) {
  const { speeds, range, name, belts, positions } = motor.spec;
  function set(speed) { motor.setSpeed(speed); redraw(); }
  return <ControlSection title={name}
    readout={<output className="rpm" aria-live="off">{Math.round(motor.rpm)} <small>RPM</small></output>}
    actions={positions ? <div className="rocker" role="group" aria-label={name + ' speed switch'}>
        {positions.map(({ mode, label, mark }) => <button key={mode} data-mode={mode} aria-pressed={motor.mode === mode}
          title={mode === 'off' ? 'Stop spindle' : mark + ' · ' + motor.belt[mode] + ' RPM'}
          onClick={e => {
            if (e.detail) e.currentTarget.blur();
            power(motor, mode);
          }}>{label}</button>)}
      </div> : <button role="switch" aria-checked={motor.enabled} aria-label={name + ' power'} className="power"
        onClick={() => power(motor)}><span>⏻</span> {motor.enabled ? 'On' : 'Off'}</button>}>
    <div className="row setting">
      <label htmlFor={motor.spec.id}>{belts ? 'Belt' : 'Set RPM'}</label>
      {belts ? <select className="belt" id={motor.spec.id} value={motor.belt.name} disabled={motor.enabled || motor.rpm > 0}
        title={motor.enabled || motor.rpm > 0 ? 'Stop the spindle to change the belt' : 'Belt position · Slow / Fast RPM'}
        onChange={e => { motor.setBelt(e.target.value); redraw(); }}>
        {belts.map(b => <option key={b.name} value={b.name}>{b.name} · {b.slow} / {b.fast} RPM</option>)}
      </select> : speeds ? <select id={motor.spec.id} value={motor.target} onChange={e => set(+e.target.value)}>
        {speeds.map(n => <option key={n} value={n}>{n} RPM</option>)}
      </select> : <>
        <input type="range" id={motor.spec.id} min={range[0]} max={range[1]} value={motor.target} onChange={e => set(+e.target.value)}/>
        <NumberField label="Target RPM" value={String(motor.target)} apply={set}/>
      </>}
    </div>
  </ControlSection>;
}

function Modal({ title, children, close }) {
  const ref = useRef();
  useEffect(() => { ref.current.showModal(); }, []);
  return <dialog ref={ref} aria-label={title} onClose={close}
    onClick={e => { if (e.target === ref.current) close(); }}>
    <div className="sheet">
      <div className="row section-title"><h2>{title}</h2><button onClick={close} aria-label="Close">×</button></div>
      {children}
    </div>
  </dialog>;
}

function PartControls({ part, parts, inspect, remove, viewer }) {
  const curl = part.kind === 'purge';
  const { stock } = part, { material, length, width, height } = stock?.spec ?? {};
  const index = parts.indexOf(part);
  const [section, setSection] = useState(Math.round((stock?.nx ?? 0)/2));
  if (part.live) return <>
    <div className="row part-actions"><button onClick={()=>inspect(null)}>← Return</button>
      <span>{stock.spec.label}</span></div>
    <div className="part-readout"><div className="part-spec">{material} · {length===width?'Ø'+length:length+' × '+width} × {height} mm</div></div>
  </>;
  const turned = !!stock?.innerRadius;
  const dimensions = curl ? '' : turned ? 'Ø' + (2*Math.max(...stock.field)).toFixed(2) + ' × ' + length.toFixed(2)
    : stock.laser && stock.bands ? 'Ø'+length.toFixed(2)+' × '+height
    : [length,width,height].map(n => n.toFixed(2)).join(' × ');
  return <>
    <div className="row part-actions">
      <button onClick={() => inspect(null)} title="Return to machine (Esc)">← Return</button>
      {parts.length > 1 && <button aria-label="Previous part" onClick={() => inspect(parts[(index+parts.length-1)%parts.length])}>‹</button>}
      <span aria-live="polite">{curl ? 'Purge curl' : stock.spec.label ?? 'Part'} {String(part.id).padStart(2,'0')}</span>
      {parts.length > 1 && <button aria-label="Next part" onClick={() => inspect(parts[(index+1)%parts.length])}>›</button>}
      <button className="delete-part" onClick={() => remove(part)}>{curl ? 'Delete curl' : 'Delete part'}</button>
    </div>
    <div className="part-readout">
      <div className="part-spec">{curl ? filamentLabel(part.filament) : material+' · '+dimensions+' mm'}</div>
      {turned && <div className="part-section">
        <div className="row">
          <span>At <b>{(section*stock.dx).toFixed(2)}</b></span>
          <span>OD <b>{(2*stock.field[section]).toFixed(2)}</b></span>
          <span>ID <b>{(2*stock.innerRadius(section*stock.dx)).toFixed(2)}</b> mm</span>
        </div>
        <input type="range" min="0" max={stock.nx} value={section} aria-label="Measurement along part"
          aria-valuetext={(section*stock.dx).toFixed(2) + ' mm'} onChange={e => {
            setSection(+e.target.value);
            viewer.current.section(+e.target.value);
          }}/>
      </div>}
      <div className="footnote"><span>Drag to rotate</span><span>Scroll to zoom</span><span>Click to return</span></div>
    </div>
  </>;
}

function BlankForm({ model, finish }) {
  const [specimen, set] = useState(model.blank);
  const [material, setMaterial] = useState(specimen.material);
  return <form onSubmit={event => {
    event.preventDefault();
    const next = { material };
    for (const key in model.process.dimensions) next[key] = +specimen[key];
    finish(next);
  }}>
    <label className="row">Material<select value={material} onChange={e => setMaterial(e.target.value)}>
      {Object.keys(materials).map(name => <option key={name}>{name}</option>)}
    </select></label>
    {Object.entries(model.process.dimensions).map(([key, [lo, hi]]) =>
      <label key={key} className="row dim">{key[0].toUpperCase() + key.slice(1)} (mm)<small>{lo}–{hi}</small>
        <input type="number" min={lo} max={hi} step=".1" required value={specimen[key]}
          onChange={e => set({ ...specimen, [key]: e.target.value })}/>
      </label>)}
    <p>Loading a blank replaces the current workpiece and its cuts.</p>
    <div className="row">
      <button type="button" disabled={!model.stock} onClick={() => finish(null)}>Unload</button>
      <button type="button" onClick={() => finish(model.blank)}>Restore</button>
      <button className="primary">Load blank</button>
    </div>
  </form>;
}

function Guide({ model }) {
  if (model.spec.laser) return <LaserGuide/>;
  if (model.spec.ams) return <>
    <p>Drag the print head along X and Y, the rails along Y or the bed along Z. You can also type a position or choose a jog distance and press − or +. Increasing Z lowers the bed.</p>
    <p>In Rear view, click the red power switch. The screen goes dark and both heaters cool. Restore power and choose Resume to reheat and continue an interrupted print.</p>
    <p>In Toolhead view, click the magnetic cover to pull it free. The part fan stays wired. Removing the cover pauses a print. Click it again to refit, then resume. The light strip below the front beam toggles the chamber lamp. Camera shows the print from the left post every two simulated seconds.</p>
    <p>In Plate view, click the front tab to slide the sheet onto the bench. A finished print travels with it. Flex the sheet to release the print, move it aside and click the sheet to refit it. Allow 8 mm of clearance above the print before moving the sheet.</p>
    <p>AMS pauses printing and swaps the four-spool unit for the rear holder. Select a reel by number or open the lid and click it. Each reel remembers its own material and colours.</p>
    <p>Click a swatch or type a hex colour. Multi-colour silk uses four colours in one strand. Orbit the print to see how they follow the flutes. Changes only affect new plastic.</p>
    <p>Choose Nozzle for a close-up. Heat the nozzle and wait for the actual temperature to reach {minExtrusionTemp}°C. Extrude {feedStep} mm feeds the selected filament. On the display, use Controls → Feeding → Extrude or press E ▼. E ▲ retracts. Pause a running print before feeding.</p>
    <p>Try Z = 0.2 mm with the standard nozzle. In Nozzle or Print view, press E to feed while dragging the head. Staying still makes a blob. A steady drag lays a line and a sharp pull can peel fresh plastic off the plate. At a larger gap the strand hangs and curls.</p>
    <p>Upload a sliced .gcode, .3mf.gcode or .gcode.3mf file. Choose a plate if the file contains several. Filament changes follow the file and multi-material jobs connect the AMS. Use Vase to return to the sample. Pause to move the axes. Resume returns the nozzle to the end of the last pass. Reset parks the head and keeps the part. Clear plate removes the attached print and any loose pieces touching the sheet. Move anything you want to keep to the bench first.</p>
    <p>Pause after the first strand or wait for the print to finish. Drag the front edge of the plate upwards or choose Flex plate. Releasing a partial print ends the job and keeps everything printed so far. Use Bench to drag it out through the front. An off-centre grip turns it. Scroll while holding to change height, or click to inspect.</p>
    <p>Drag the background to orbit, right-drag to pan and scroll or pinch to zoom.</p>
    <p><b>F</b> Fit · <b>C</b> Print view · <b>H</b> Highlights · <b>Space</b> Print or pause</p>
    <p>Display zooms in on the P1P. Use the physical keys, the screen itself or the arrow keys, Enter and Backspace. The four tabs show the job, controls, settings and files. Back returns to the tab strip. Pause stops a running job.</p>
    <p>Rear shows the spool holder or the AMS connections. The nozzle heats, purges into the chute and wipes before printing. Choose Purges to see the pile behind the printer. Drag a curl to move it, scroll while holding to change height and release to drop it. Click to inspect or delete it. Clear waste removes both manual strands and purge curls.</p>
    <p>The spiral vase uses P1P G-code sliced in Bambu Studio. After four solid base layers the wall rises continuously by 0.2 mm per turn. The simulation clock speeds up heating, motion and gravity. The printer’s Silent, Standard, Sport and Ludicrous modes affect the print feed independently.</p>
    <p className="note">Files run locally in the simulator and clear on reload. Slicer times are estimates. Heating, purging and calibration are simulated. Unsliced 3MF projects need slicing first.</p>
  </>;
  return <>
    <p>{model.process.guide}</p>
    {model.spec.cnc && <p>Click a step clamp or loosen the slider. Drag the blank in either direction across the table, or slide each clamp along its T-slot. Click a clamp to tighten all four. Any toe out of reach slides back over the work. Moving the blank leaves the axis zeroes in place.</p>}
    {model.spec.toolRack?.type === 'mill' && <p>Click the wooden block or Tools to inspect the six end mills. Select a cutter to stop the spindle, retract and swap tools. Click the fitted cutter or its empty socket to return it. The collet starts empty.</p>}
    {model.slides.post && <p>Unbolt the tool post using its top screw. Drag the holder or enter an angle from −30° to 30°, then tighten. Swivelling withdraws X for clearance. The cutting edge moves with the post, so check your datum before feeding.</p>}
    {model.spec.cnc && <p>CNC fits a dual-shaft stepper to each leadscrew. Select a jog increment below the model, then press − or + on an axis. Type a position for a motorised move. Stop halts the feed and spindle. The level bars and rear handwheels still allow direct positioning. Switching variants stops motion and keeps the workpiece.</p>}
    {model.spec.cnc && <p>In CNC mode, choose a cutter in Setup or from the rack. G-code always uses the fitted tool. Smiley.nc makes a 44 mm medallion with the 2 mm end mill. Use Preview for a top view and the source. Run uses the current work zero, initially the centre of the top face. When the piece separates, choose Inspect part. Undo restores the preceding cut.</p>}
    {model.spec.cnc && <p>Files run locally. The simulator supports G0–G3 in XY with Z travel, G4 P in seconds, G20/21, G90/91, F, S and M3/M5. A file without spindle commands uses the selected RPM. Unsupported commands and travel limits report the source line.</p>}
    {model.spec.cnc?.controller && <p>Click Controller, then tap the screen to browse USB files. Select a row to load it or + Add to import files. Click the stick to eject it or plug it back in. Files stay in this tab until reload. Drag a dial clockwise to increase that axis, or scroll over it to jog by the selected increment. The screen follows the panel units and zeroes. Click the case again to see the mill.</p>}
    {model.slides.tailstock && <p>Click Unbolt or the socket screw at the base of the tailstock. Drag the body along the bed, use the slider or type its position in mm. The reading is the distance from the chuck to the retracted quill. Tighten the bolt before starting the spindle. Q moves the quill independently.</p>}
    {model.slides.tailstock && <p>Click either tool on the left of the cabinet to fit it. Click the fitted tool or its empty peg to put it back. The Quill buttons do the same. Fitting stops the spindle and slides the base back if needed for clearance. The live centre turns on contact.</p>}
    {model.slides.tailstock && <p>Tools gives a close-up of both racks. Click a drill to fit it in the tailstock chuck. Click the fitted drill to return it. Choose a cutter from the upper rack to fit it on the cross slide. Click it again on the slide to restore the standard turning tool.</p>}
    {model.slides.tailstock && <p>For drilling, bring the tip up to the bar, tighten the tailstock, start the spindle and feed Q. Move the carriage left for more clearance. A wider bit can open out a pilot hole. To cut a profile, feed X at a fixed Z.</p>}
    {model.gauge && <p>Click the stand indicator or Gauge to touch the bar. Drag the dial sideways to scan from the chuck, or vertically to adjust preload. Drag the upper arm to move both ways. The lower joint slides on the post. Lift clears the work, Touch reseats the tip and Park puts the stand away.</p>}
    {model.gauge && <p>Click the dial or Zero at a reference surface. ΔR is the change in plunger travel. Keep the height fixed to compare radii. One division is 0.01 mm. The small hand shows travel over 10 mm. Ø estimates diameter from the tip height. The rounded tip may bridge a narrow groove. The model assumes concentric stock.</p>}
    <p>Drag the background to orbit. Right-drag to pan. Scroll or pinch to zoom. Amber outlines mark controls. Hover to see the action or press and hold on a touchscreen. Click a wheel to inspect it.</p>
    <p>Trace a circle on the handwheel rim, or drag its hub right or up to turn clockwise. Shift gives 10× travel. Scroll on a wheel for one {model.cnc ? 'motor step' : 'graduation'}. The − and + buttons jog {model.cnc ? 'by the selected increment' : 'one turn'}. Edit the numbers for precise positions.</p>
    <p>With the spindle off, the tool stops at the first solid surface. You can retract or move through a cleared cut. To cut deeper, start the spindle and feed again.</p>
    {model.drive.spec.belts
      ? <p>Press I for Slow, 0 for Off or II for Fast on the rocker. You can also use the spindle controls in the sidebar. Space stops the spindle or resumes the last speed. At rest, choose a belt position. The two RPM values are Slow and Fast.</p>
      : <p>Click the switch on the machine or press Space for power.</p>}
    <p>{model.process.orientation.guide}</p>
    <p>Drag a loose piece to pick it up. Grab near the centre to carry it level or near the edge to turn it. Scroll while holding to raise or lower it. Release to let it fall. Bench gives you room to set pieces down.</p>
    <p>Click a loose piece or choose Parts to inspect it. Drag to rotate and scroll to zoom. Click again or press Esc to return. {model.slides.tailstock && 'Slide the green ring to read the outside and inside diameters along the part.'} Delete part removes only the selected piece. Undoing the cut returns its material to the blank.</p>
    <p>Reset stock restores the original blank. Undo (⌘/Ctrl Z) reverses a pass, a flip or a stock reset. The top Reset button keeps your cuts.</p>
    {model.chips && <p>Chips appear as the cutter removes fresh material. Clear chips brushes away the swarf and leaves the cut intact. Reset and loading a new blank also clear the chips.</p>}
    {model.spec.enclosure && <p>Cabinet keeps the lathe controls active. Click or drag the doors and lid, or use the sliders below the model. Press F to return from a close-up.</p>}
    <p><b>F</b> Fit · <b>C</b> Cut view · <b>H</b> Highlights · <b>Space</b> Power</p>
    <p className="note">Illustrative simulation. Rotation is slowed visually. Stock removal is sampled, with limited collision checks and no backlash.</p>
  </>;
}

function Terrain({ id }) {
  const canvas = useRef();
  useEffect(() => observeTerrain(canvas.current, id), [id]);
  return <canvas className="terrain" ref={canvas} aria-hidden="true"/>;
}

function Camera({ spec, view, select, highlights, toggleHighlights, zoom, cnc, toggleCnc, ams, toggleAms, hasParts }) {
  return <div className="viewbar">
    {spec?.laser && ['Work view','Head','Top'].map(name=><button key={name} aria-pressed={view===name}
      onClick={()=>select(view===name?'Fit':name)}>{name}</button>)}
    {spec?.ams && <>
      <button aria-pressed={view === 'Print view'} onClick={() => select(view === 'Print view' ? 'Fit' : 'Print view')}>Print view</button>
      {['Toolhead','Nozzle','Plate','Camera','Display','Rear'].map(name=><button key={name} aria-pressed={view===name} onClick={()=>select(view===name?'Fit':name)}>{name}</button>)}
      <button aria-pressed={ams} title="Fit or remove the original four-spool AMS" onClick={toggleAms}>AMS</button>
    </>}
    {spec?.process && <button onClick={() => select(view === 'Cut view' ? 'Fit' : 'Cut view')} aria-pressed={view === 'Cut view'}>Cut view</button>}
    {(hasParts || view === 'Bench') && <button aria-pressed={view === 'Bench'} title="Move loose parts on the bench"
      onClick={() => select(view === 'Bench' ? 'Fit' : 'Bench')}>Bench</button>}
    {spec?.enclosure && <button aria-pressed={view === 'Cabinet'} onClick={() => select(view === 'Cabinet' ? 'Machine' : 'Cabinet')}>Cabinet</button>}
    {spec?.toolRack && <button aria-pressed={view === 'Tools'} title={spec.enclosure ? 'Inspect the cabinet tools' : 'Inspect the end mills'}
      onClick={() => select(view === 'Tools' ? 'Fit' : 'Tools')}>Tools</button>}
    {spec?.gauge && <button aria-pressed={view === 'Gauge'} title="Inspect the dial indicator"
      onClick={() => select(view === 'Gauge' ? 'Park' : 'Gauge')}>Gauge</button>}
    {spec?.cnc && <button aria-pressed={cnc} title="Fit or remove X, Y and Z stepper motors" onClick={toggleCnc}>CNC</button>}
    {cnc && spec.cnc.controller && <button aria-pressed={view === 'Controller'}
      onClick={() => select(view === 'Controller' ? 'Fit' : 'Controller')}>Controller</button>}
    {spec && view !== 'Camera' && <button onClick={toggleHighlights}
      aria-pressed={highlights}>Highlights</button>}
    <div className="zoom">
      <button disabled={view === 'Camera'} aria-label="Zoom out" onClick={() => zoom(.8)}>−</button>
      <button aria-label="Fit machine" title="Fit machine (F)" onClick={() => select('Fit')}>
        <svg width="17" height="17" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="2" fill="none"><path d="M7 2H2v5M13 2h5v5M18 13v5h-5M7 18H2v-5"/></svg>
      </button>
      <button disabled={view === 'Camera'} aria-label="Zoom in" onClick={() => zoom(1.25)}>+</button>
    </div>
  </div>;
}

// A new catalogue entry can be inspected before it has a working rig.
function Inspection({ entry }) {
  const stage = useRef(), viewer = useRef();
  const [view, setView] = useState('Machine');
  const [status, setStatus] = useState('Loading model…');
  useEffect(() => {
    document.title = entry.model + ' · Useful Arts';
    const preview = { asset: entry.id, camera: [entry.azimuth ?? 30, entry.elevation ?? 18] };
    const redraw = () => viewer.current?.render();
    createViewer(stage.current, { spec: preview }, { redraw, view: setView }).then(api => {
      if (!api) return;
      viewer.current = api;
      setStatus('');
      redraw();
    }).catch(() => setStatus('3D view unavailable. Check WebGL and reload.'));
    return () => viewer.current?.dispose();
  }, []);
  return <>
    <header className="topbar">{back}<div className="identity"><h1>{entry.model}</h1><span>{entry.kind}</span></div></header>
    <div className="scene inspection">
      <Terrain id={entry.id}/>
      <Camera view={view} select={name => viewer.current?.view(name)} zoom={by => viewer.current?.zoom(by)}/>
      <div ref={stage} className="world"><canvas aria-label={entry.model}/></div>
      {status && <div className="loading">{status}</div>}
    </div>
  </>;
}

function CuttingControls({ model, redraw, inspect, power, showWork, openDialog, view, select, usbInput }) {
  const { fixture, process, stock, inches, spec } = model;
  const axes = Object.values(model.axes);
  const lead = axis => inches ? (axis.spec.pitch/25.4).toFixed(4) : axis.spec.pitch;
  const pitch = axes.every(axis => lead(axis) === lead(axes[0])) ? lead(axes[0])
    : axes.map(axis => axis.spec.id + ' ' + lead(axis)).join(' · ');
  const work = model.workpiece;
  const { orientation } = process;
  const summary = work ? ('diameter' in work ? 'Ø' : '') +
    Object.keys(process.dimensions).map(k => +work[k].toFixed(1)).join(' × ') : 'Load blank';
  const loose = model.looseSlide;
  const tail = model.slides.tailstock;
  const gap = tail && model.toolGap(tail);
  const contact = Number.isFinite(gap) && (gap >= model.axes.Q.quantum
    ? 'Tip gap · ' + gap.toFixed(2) + ' mm'
    : tail.bit ? 'Drill depth · ' + Math.max(0, -gap).toFixed(2) + ' mm' : tail.tool.name + ' seated');
  const status = model.message || (model.feeding ? 'CNC feed · ' + (model.drive.enabled ? spec.cnc.feedRate : spec.cnc.jogRate) + ' mm/min'
    : loose ? (loose.released ? loose.spec.angular ? 'Drag to swivel the tool post' : contact || 'Drag ' + loose.spec.name.toLowerCase() + ' along bed' : 'Tightening clamp')
    : !stock ? 'No blank loaded' : model.canPosition ? 'Drag stock or a step clamp' : !model.secured ? 'Work released'
    : !model.tool ? 'Fit a cutter from Tools'
    : model.sample ? 'Sample pass'
    : contact ? contact
    : stock.volume > 0 ? stock.volume.toFixed(1) + ' mm³ removed'
    : model.drive.enabled ? 'Feed ' + process.depth + ' − to cut' : 'Ready');
  return <>
    <ControlSection title="Axes" actions={<>
        <div className="units">{['mm','in'].map((unit, i) => <button key={unit} aria-pressed={inches === !!i}
          onClick={() => { model.inches = !!i; redraw(); }}>{unit}</button>)}</div>
        <button onClick={() => { model.zero(); redraw(); }}>Zero all</button>
      </>}>
      <div className="axis-columns">
        {axes.map(axis => <AxisColumn key={axis.spec.id} {...{ axis, inches, model, redraw }}/>)}
      </div>
      <div className="pitch">{pitch} {inches ? 'in' : 'mm'} / turn · {model.cnc ? spec.cnc.stepsPerTurn + ' steps' : 'Shift ×10'}</div>
    </ControlSection>
    {Object.values(model.motors).map(motor => <Drive key={motor.spec.id} {...{ motor, power, redraw }}/>)}
    <ControlSection title="Setup" className="setup"
      readout={<small>{stock ? stock.spec.material + ' · mm' : 'Empty'}</small>}
      actions={!!model.parts.items.length && <button className="parts-button"
        onClick={() => inspect(model.parts.items.at(-1))}>Parts · {model.parts.items.length}</button>}>
      <div className="row setting"><label htmlFor="tool">Tool</label><select id="tool" value={model.tool?.name ?? ''} onChange={e => {
        model.changeTool(process.tools.find(tool => tool.name === e.target.value) ?? null); showWork(); redraw();
      }}>{model.initialTool === null && <option value="">Empty collet</option>}{process.tools.map(tool => <option key={tool.name}>{tool.name}</option>)}</select></div>
      <div className="row setting"><span>Blank</span><button className="blank" onClick={() => openDialog('Blank')}>{summary} <span>↗</span></button></div>
      <div className="row setting stock-actions">
        <span>{orientation.label} <b>{stock ? stock.flipped ? 'B' : 'A' : '—'}</b></span>
        <div className="row">
          <button disabled={!stock} title={orientation.title}
            onClick={() => { model.flipStock(); redraw(); }}>{orientation.action}</button>
          <button disabled={!stock} title="Restore the uncut blank · Undo to recover your work"
            onClick={() => { model.resetStock(); redraw(); }}>Reset stock</button>
        </div>
      </div>
      <div className="row setting"><span>{fixture.spec.name}</span>
        <input type="range" min="0" max="100" aria-label={fixture.spec.name + ' opening'} value={Math.round(fixture.value*100)}
          disabled={!model.fixturePresent} onChange={e => { model.setFixture(+e.target.value/100); redraw(); }}/>
        <button disabled={!model.fixturePresent} aria-label="Toggle workholding"
          onClick={() => { model.setFixture(fixture.target > 0 ? 0 : 1, true); showWork(); redraw(); }}>
          {model.secured ? 'Clamped' : fixture.moving ? 'Moving' : model.setup && fixture.value<1 ? 'Loose' : 'Open'}</button>
      </div>
      {model.setup && (model.canPosition || model.setup.x!==0 || model.setup.z!==0) &&
        <div className="row stock-position"><span>Blank centre</span>
          <output>X {model.setup.x.toFixed(1)} · Y {(-model.setup.z).toFixed(1)} mm</output></div>}
      {Object.values(model.slides).map(slide => <SlideControl key={slide.spec.id} {...{ model, slide, redraw }}
        show={() => { if (view === 'Cut view' || view === 'Detail') select('Fit'); }}/>)}
    </ControlSection>
    {model.cnc ? <CncProgram {...{ model, redraw, showWork, inspect, Modal, usbInput }}/> : <ControlSection title="Run" className="pass"
      readout={<span className="status" data-ready={!loose && !model.message && model.secured && !!stock}>{status}</span>}
      actions={!!model.chips?.count && <button className="brush" onClick={() => { model.chips.clear(); redraw(); }}>Clear chips</button>}>
      <div className="row">
        <button className="primary" disabled={!model.tool || !stock || !model.secured || !!loose || (model.running && !model.sample)}
          onClick={() => { model.sampleCut(); if (model.sample) showWork(); redraw(); }}>
          {model.sample ? 'Stop pass' : '▶ Sample cut'}</button>
        <button disabled={!stock?.history.length} onClick={() => { model.undo(); redraw(); }}>↶ Undo</button>
      </div>
    </ControlSection>}
  </>;
}

function FilamentColour({ label, colour, change }) {
  const [draft, setDraft] = useState(null);
  const invalid = draft !== null && !hexColour(draft);
  return <div className="filament-colour">
    <input type="color" value={colour} aria-label={label + ' colour picker'} title="Choose colour"
      onChange={e => change(e.target.value)}/>
    <input type="text" spellCheck={false} autoComplete="off" aria-label={label + ' hex colour'}
      aria-invalid={invalid} title="Enter a hex colour, e.g. #FF6600"
      value={draft ?? colour.toUpperCase()} onFocus={e => e.target.select()}
      onChange={e => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null && !invalid) change(draft);
        setDraft(null);
      }}
      onKeyDown={e => {
        if (e.key === 'Enter' && !invalid) e.currentTarget.blur();
        if (e.key === 'Escape') { setDraft(null); e.currentTarget.select(); }
      }}/>
  </div>;
}

function FilamentControls({ model, redraw, extrude }) {
  const { ams, lid, filament, reel, feeding, feedError } = model;
  const source = ams ? 'Slot ' + (reel + 1) : 'External spool';
  const silk = filament.material === 'silk';
  const heated = model.hotend >= minExtrusionTemp;
  const temperature = (value,target) => Math.round(value) + '/' + target + '°C';
  return <ControlSection className="filament" title={model.bank > 0 ? 'Filament · AMS '+(model.bank+1) : 'Filament'}
    actions={<select value={filament.label || filament.material} aria-label={source + ' material'}
        onChange={e => { model.setMaterial(e.target.value); redraw(); }}>
        {filament.label && <option value={filament.label}>{filament.label}</option>}
        {Object.entries(filamentTypes).map(([id, type]) => <option key={id} value={id}>{type.name}</option>)}
      </select>}>
    {ams && <div className="row spools" role="group" aria-label="AMS filament">
      {model.spec.ams.slots.map((_, i) => {
        const f = model.filaments[i], label = 'Slot ' + (i + 1) + ' · ' + filamentLabel(f);
        const background = f.material === 'silk' ? 'linear-gradient(115deg,' + f.colours.join(',') + ')' : f.colours[0];
        return <button key={i} aria-label={label} title={label}
          disabled={!!model.banks && model.started} aria-pressed={reel === i} onClick={() => { model.slot = i; redraw(); }}>
          <span style={{ background }}/>{i+1}
        </button>;
      })}
    </div>}
    <div className="filament-palette" key={reel} role="group" aria-label={source + ' colours'}>
      {!silk && <span>{ams ? source + ' colour' : 'Rear spool'}</span>}
      {filament.colours.slice(0, silk ? 4 : 1).map((colour, i) =>
        <FilamentColour key={i} label={silk ? source + ' strand ' + (i+1) : source}
          colour={colour} change={value => { model.setColour(i, value); redraw(); }}/>)}
    </div>
    {ams && <div className="row setting lid">
      <span>AMS lid</span>
      <input type="range" min="0" max="100" aria-label="AMS lid opening" value={Math.round(lid.value * 100)}
        onChange={e => { lid.set(+e.target.value / 100); redraw(); }}/>
      <button onClick={() => { lid.set(lid.target > .5 ? 0 : 1, true); redraw(); }}>
        {lid.target > .5 ? 'Close' : 'Open'}
      </button>
    </div>}
    <div className="row temperatures">
      <span>Nozzle {temperature(model.nozzle,model.hotend)}</span><span>Bed {temperature(model.bed,model.heatbed)}</span>
    </div>
    <div className="row manual-feed">
      <button disabled={!model.powered || model.printing || !!model.calibration || !!feeding}
        onClick={() => { model.hotend = heated ? 0 : model.profile.hotend; redraw(); }}>
        {heated ? 'Cool nozzle' : 'Heat to ' + model.profile.hotend + '°C'}
      </button>
      <button disabled={!!feedError} title={feedError || 'Feed ' + feedStep + ' mm from ' + source} onClick={extrude}>
        {feeding ? model.status + ' ' + (feedStep-feeding.remaining).toFixed(1) + ' mm' : 'Extrude ' + feedStep + ' mm'}
      </button>
    </div>
  </ControlSection>;
}

function PrinterHardware({ model, redraw, view, select, inspect }) {
  const operate = action => () => { action(); redraw(); };
  const { powered, sheetOff, coverOff } = model;
  const light = <button aria-pressed={model.lamp} disabled={!powered}
    onClick={operate(()=>{ model.lamp = !model.lamp; })}>Light</button>;
  if (view === 'Purges') return <div className="row printer-hardware">
    <button onClick={()=>select('Rear')}>Rear view</button>
    <span>{model.waste.length} {model.waste.length === 1 ? 'curl' : 'curls'}</span>
    <button disabled={!model.waste.length} onClick={()=>inspect(model.waste.at(-1))}>Inspect latest</button>
  </div>;
  if (view === 'Rear') return <div className="row printer-hardware">
    <span data-live={powered}>{powered ? 'Power on' : 'Power off'}</span>
    <button onClick={operate(()=>model.switchPower())}>Switch {powered ? 'off' : 'on'}</button>
    <button onClick={()=>select('Purges')}>Purges</button>
  </div>;
  if (view === 'Camera') return <div className="row printer-hardware">
    <span data-live={powered}>{powered ? 'Chamber · 0.5 fps' : 'Camera offline'}</span>
    {powered ? light : <button onClick={()=>select('Rear')}>Rear switch</button>}
  </div>;
  if (view === 'Toolhead') return <div className="row printer-hardware">
    <span>{coverOff ? 'Fan connected' : 'Magnetic cover'}</span>
    <button onClick={operate(()=>model.toggleCover())}>{coverOff ? 'Refit' : 'Remove'} cover</button>
    {light}
  </div>;
  if (view === 'Plate') {
    const error = model.sheetError;
    return <div className="row printer-hardware">
      <span>{error || (sheetOff ? 'On bench' : 'Textured PEI')}</span>
      <button disabled={!!error} onClick={operate(()=>model.toggleSheet())}>{sheetOff ? 'Refit' : 'Remove'} plate</button>
      {model.canFlex && <button disabled={model.liftingPlate}
        onClick={operate(()=>{ model.liftingPlate = true; })}>Flex sheet</button>}
    </div>;
  }
  const [target, label] = !powered ? ['Rear','Rear switch']
    : coverOff || model.coverMoving ? ['Toolhead','Show cover'] : ['Plate','Show plate'];
  return <div className="row printer-hardware">
    <span>{model.hardwareError}</span>
    <button onClick={()=>select(target)}>{label}</button>
  </div>;
}

function PrinterControls({ model, redraw, inspect, extrude, select }) {
  const { axes, printing, done, plan, canFlex } = model;
  const percent = Math.floor(model.progress * 100);
  const { status, timeScale, started, calibration, occupied, canClearPlate } = model;
  const awaitingFile = !plan && !started;
  const blocked = !!model.hardwareError || awaitingFile || !!calibration || !!model.feeding || !model.loaded || occupied || model.reading ||
    model.needsAms || model.liftingPlate || !!model.plateLift;
  const wasteCount = model.waste.length + model.strands.length;
  let message = status;
  if (!model.hardwareError) {
    if (awaitingFile) message = model.reading ? 'Loading vase' : 'Choose a file';
    else if (occupied && !printing) message = canClearPlate ? 'Move or clear parts' : 'Move print off plate';
    else if (model.needsAms) message = 'Connect AMS';
    else if (!model.loaded) message = 'Load filament';
  }
  if (done && canFlex) message = 'Drag front edge up';
  return <>
    <ControlSection title="Axes" readout={<small>256 × 256 × 256 mm</small>}>
      <fieldset disabled={model.motionLocked}>
        <div className="axis-columns">
          {Object.values(axes).map(axis => <AxisColumn key={axis.spec.id} {...{ axis, model, redraw }} inches={false}/>)}
        </div>
        <div className="row printer-jog">
          <span>Jog</span>
          <div className="units" role="group" aria-label="Jog increment">
            {[.1, 1, 10].map(size => <button key={size} aria-pressed={model.jogSize === size}
              onClick={() => { model.jogSize = size; redraw(); }}>{size} mm</button>)}
          </div>
        </div>
      </fieldset>
    </ControlSection>
    <FilamentControls {...{model, redraw, extrude}}/>
    <ControlSection className="pass printer-job" title="G-code" tooltip={plan && model.fileName}
      readout={!awaitingFile && <small>{model.layer} / {model.totalLayers} layers</small>}
      actions={!!model.parts.items.length && <button className="parts-button"
        onClick={() => inspect(model.parts.items.at(-1))}>Parts · {model.parts.items.length}</button>}>
      <PrintFile {...{model, redraw}}/>
      <TimeLapse label="Simulation speed" speeds={timeScales} value={timeScale}
        onChange={speed => { model.timeScale = speed; redraw(); }}/>
      <progress aria-label="Print progress" value={model.progress} max={1}/>
      <div className="row pass-status">
        <div className="status" data-ready={model.powered && (!started || done)}>{message}</div>
        {!awaitingFile && <small title="Time left at the current simulation speed">{percent}% · {clock((calibration || model.remaining) / timeScale)} left</small>}
      </div>
      <div className="row">
        {!done && <button className="primary" disabled={!printing && blocked} onClick={() => { model.toggle(); redraw(); }}>
          {printing ? 'Pause' : started ? '▶ Resume' : '▶ Print'}
        </button>}
        {canFlex && <button className={done ? 'primary' : ''} disabled={model.liftingPlate}
          title={done ? 'Release the print' : 'End this job and keep the partial print'}
          onClick={() => { model.liftingPlate = true; redraw(); }}>Flex plate</button>}
        <button disabled={!canClearPlate} title="Remove the print and any loose pieces touching the plate"
          onClick={() => { model.clear(); redraw(); }}>Clear plate</button>
      </div>
      {!!wasteCount && <div className="row waste-controls">
        {!!model.waste.length && <button onClick={()=>select('Purges')}>View purges</button>}
        <button disabled={!!model.feeding} onClick={()=>{model.clearWaste(); redraw();}}>Clear waste · {wasteCount}</button>
      </div>}
    </ControlSection>
  </>;
}

function ControlsTab({ open, onClick }) {
  const label = open ? 'Hide controls' : 'Show controls';
  return <button className="controls-tab" aria-label={label} title={label}
    aria-expanded={open} aria-controls="machine-controls" onClick={onClick}>
    <svg aria-hidden="true" viewBox="0 0 34 106" fill="none" stroke="currentColor">
      <path className="tab-edge" d="M34 1H13L1 13v80l12 12h21"/>
      <path className="tab-grip" d="M12 25l12-8m-12 14 12-8m-12 14 12-8M12 77l12-8m-12 14 12-8m-12 14 12-8"/>
      <path className="tab-arrow" d="M14 45l8 8-8 8" strokeWidth="2.5"/>
    </svg>
  </button>;
}

function Workshop({ entry, spec }) {
  const selected = entry.id;
  const [model] = useState(() => restoreSession(selected, spec));
  const [audio] = useState(() => spec.process ? new MotorSound() : null);
  const usbInput = useRef();
  const stage = useRef(), viewer = useRef(), schedule = useRef(() => {});
  const [view, setView] = useState('Machine');
  const [highlights, setHighlights] = useState(!spec.ams);
  const [controlsOpen, setControlsOpen] = useState(true);
  const [dialog, setDialog] = useState(null);
  const [part, setPart] = useState(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [, render] = useState(0);
  const redraw = () => schedule.current();
  function power(motor, mode) {
    audio?.context?.resume();
    if (mode === undefined) model.toggle(motor);
    else model.setPower(motor, mode);
    redraw();
  }
  function select(name) { viewer.current?.view(name); }
  function extrude() {
    model.jogExtruder();
    if (model.feeding && (view === 'Machine' || view === 'Display')) select('Nozzle');
    redraw();
  }
  function showWork() {
    if (view === 'Cabinet' || (view === 'Gauge' && model.gauge.active)) return;
    select('Cut view');
  }
  function toggleHighlights() {
    setHighlights(prev => !prev);
    viewer.current?.setHighlights(!highlights);
  }
  useEffect(() => {
    document.title = entry.model + ' · Useful Arts';
    let last, frame, uiTime = 0, dirty = true, paint = true;
    function tick(now) {
      frame = null;
      const input = dirty, simulate = input || last !== undefined || model.busy;
      const hoverOnly = !simulate && !paint;
      dirty = paint = false;
      if (simulate) {
        const delta = last === undefined ? 0 : (now - last) / 1000;
        const dt = spec.ams || spec.laser ? delta : Math.min(.08, delta || 1/60);
        model.advance(dt);
        audio?.update(model.drive.rpm);
      }
      viewer.current?.render(hoverOnly);
      const busy = model.busy;
      if (simulate && (input || now - uiTime > 55 || !busy)) {
        render(n => n+1);
        uiTime = now;
      }
      last = busy ? now : undefined;
      if (busy) frame ??= requestAnimationFrame(tick);
    }
    // Orbit and tooltip changes share the frame clock without invalidating
    // the controls or advancing a stationary simulation. Input wins ties.
    schedule.current = (reason = 'model') => {
      dirty ||= reason === 'model';
      paint ||= reason !== 'hover';
      frame ??= requestAnimationFrame(tick);
    };
    const repaint = () => schedule.current('camera');
    const requestHover = () => schedule.current('hover');
    createViewer(stage.current, model, { redraw, repaint, requestHover, power, view: setView, inspect, upload: () => usbInput.current?.click() }).then(api => {
      if (!api) return;
      viewer.current = api;
      setReady(true);
      redraw();
    }).catch(reason => {
      console.error(reason);
      setError('3D view unavailable. Check WebGL and reload.');
    });
    function pause() {
      if (document.hidden) {
        if (model.job) model.job.pause(model);
        else model.stop();
        audio?.update(0);
      }
      redraw();
    }
    function leave() {
      model.stop();
      audio?.update(0);
      saveSession(selected, model);
    }
    const sleepTimer = model.panel && setInterval(()=>{
      const panel = model.panel;
      if (!panel.asleep && panel.sleep && Date.now()-panel.lastKey>=panel.sleep*60000) {
        panel.asleep=true;
        redraw();
      }
    },1000);
    document.addEventListener('visibilitychange', pause);
    window.addEventListener('pagehide', leave);
    return () => {
      schedule.current = () => {};
      leave();
      viewer.current?.dispose();
      model.parts?.world?.free();
      audio?.context?.close();
      clearInterval(sleepTimer);
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', pause);
      window.removeEventListener('pagehide', leave);
    };
  }, []);
  useEffect(() => {
    function shortcut(e) {
      if (dialog || e.target.closest('dialog, .music') || !ready || e.altKey || (e.repeat && !(view==='Display' && e.code.startsWith('Arrow')))) return;
      if (part) {
        if (e.code === 'Escape') inspect(null);
        return;
      }
      if (e.target.matches('input, select, textarea')) return;
      if (e.code === 'Enter' && e.target.matches('.section-toggle')) return;
      if (e.metaKey || e.ctrlKey) {
        if (e.code === 'KeyZ' && !e.shiftKey && model.stock?.history.length) {
          e.preventDefault(); model.undo(); redraw();
        }
        return;
      }
      if (view==='Display') {
        const key={ArrowUp:'Up',ArrowLeft:'Left',ArrowRight:'Right',ArrowDown:'Down',Enter:'OK',Backspace:'Back',KeyP:'Pause'}[e.code];
        if(key) {e.preventDefault();model.panel.press(key);redraw();return;}
      }
      if (e.code === 'KeyE' && (view === 'Nozzle' || view === 'Print view')) {
        e.preventDefault();
        if (!model.feedError) extrude();
        return;
      }
      if (e.code === 'Space' && !e.target.matches('button')) { e.preventDefault(); power(model.drive); }
      if (e.code === 'KeyF' || e.code === 'Escape') select('Fit');
      const detail = spec.laser ? 'Work view' : spec.ams ? 'Print view' : 'Cut view';
      if (e.code === 'KeyC') select(view === detail ? 'Fit' : detail);
      if (e.code === 'KeyH' || e.code === 'KeyL') toggleHighlights();
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [dialog, part, ready, highlights, view]);

  const openDialog = name => { model.stop(); redraw(); setDialog(name); };
  function inspect(piece) {
    if (piece && piece.kind !== 'purge') model.stop();
    viewer.current.inspect(piece);
    setPart(piece);
  }
  function deletePart(piece) {
    if (piece.kind === 'purge') model.removeCurl(piece);
    else model.parts.remove(piece);
    model.message = '';
    inspect(null);
  }

  return <>
    <header className="topbar">
      {back}
      <div className="identity"><h1>{entry.model}</h1><span>{entry.kind}</span></div>
      <div className="utilities">
        {audio && <button onClick={() => { audio.toggle(); redraw(); }} aria-label="Motor sound" aria-pressed={!!audio.enabled} title="Motor sound">
          <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2">
            <path d="M3 9v6h4l5 4V5L7 9Z"/><path d={audio.enabled ? 'M16 8q4 4 0 8M19 5q7 7 0 14' : 'M16 9l6 6m0-6-6 6'}/>
          </svg>
        </button>}
        <button disabled={!!part || !!(spec.ams && (!model.powered || model.coverOff || model.sheetMoving))} title={spec.ams ? 'Reset axes and keep the print' : 'Reset controls and keep cuts'} onClick={() => { model.reset(); select('Fit'); redraw(); }}>Reset</button>
        <button aria-label="Help" onClick={() => openDialog('Help')}>?</button>
      </div>
    </header>
    <div className="workspace" data-controls-open={controlsOpen}>
      <div className="scene">
        <Terrain id={selected}/>
        <Camera spec={spec} view={view} select={select} highlights={highlights} toggleHighlights={toggleHighlights} zoom={by => viewer.current?.zoom(by)}
          hasParts={!!model.parts?.items.length || model.canFlex || model.sheetOff}
          ams={model.ams} toggleAms={() => { model.setAms(!model.ams); select(view === 'Rear' || view === 'Display' ? view : 'Machine'); redraw(); }}
          cnc={model.cnc} toggleCnc={() => { model.setCnc(!model.cnc); select('Machine'); redraw(); }}/>
        <div ref={stage} className="world" data-monitor={view === 'Camera' || undefined}>
          <canvas aria-label={view === 'Camera' ? 'Chamber camera' : part ? (part.live ? part.stock.spec.label : (part.kind === 'purge' ? 'Purge curl ' : 'Part ') + part.id) + ' · Drag to rotate, scroll to zoom, click to return' : 'Interactive ' + entry.model} tabIndex={0}/>
          <div role="tooltip" className="part-tip" hidden><strong/><span/></div>
        </div>
        {part && <PartControls key={part.id} {...{ part, inspect, viewer }} parts={part.kind === 'purge' ? model.waste : model.parts.items} remove={deletePart}/>}
        {!ready && <div className="loading">{error || 'Loading model…'}</div>}
        {spec.ams && (['Rear','Toolhead','Plate','Camera','Purges'].includes(view) || (!model.powered || (model.hardwareError && view!=='Display'))) ?
          <PrinterHardware {...{ model, redraw, view, select, inspect }}/> :
        view === 'Display' ? <div className="row lcd-keys" role="group" aria-label="Display keys">
          {Object.entries({Back:'↩',Left:'◀',Up:'▲',Down:'▼',Right:'▶',OK:'OK',Pause:'Ⅱ'}).map(([key,label])=>
            <button key={key} aria-label={'Display '+key} title={key} onClick={()=>{model.panel.press(key);redraw();}}>{label}</button>)}
        </div> : view === 'Nozzle' ? <div className="footnote">
          <span>Drag head in X/Y</span><span>{model.feedError || 'E · Extrude ' + feedStep + ' mm'}</span>
          <span>Z {model.axes.Z.position.toFixed(2)} mm</span>
        </div> : view === 'Gauge' ? <GaugeControls {...{ model, select, redraw }}/> :
          model.cnc ? <CncControls model={model} redraw={redraw}/> : view === 'Cabinet' ? <Enclosure panels={Object.values(model.panels)} redraw={redraw}/> :
          <div className="footnote"><span>Drag to orbit</span><span>Scroll to zoom</span><span>Hover for actions</span></div>}
        <ControlsTab open={controlsOpen} onClick={() => setControlsOpen(open => !open)}/>
      </div>
      <aside id="machine-controls" aria-label="Machine controls" inert={!controlsOpen}>
        <fieldset disabled={!ready || !!part}>
          {spec.laser ? <LaserControls {...{ model, redraw, inspect, select, view, AxisColumn }}/> : spec.ams ? <PrinterControls {...{ model, redraw, inspect, extrude, select }}/> :
            <CuttingControls {...{ model, redraw, inspect, power, showWork, openDialog, view, select, usbInput }}/>}
        </fieldset>
      </aside>
    </div>
    {dialog && <Modal title={dialog === 'Blank' ? 'Load blank' : entry.model} close={() => setDialog(null)}>
      {dialog === 'Blank' ? <BlankForm model={model} finish={blank => { model.load(blank); setDialog(null); showWork(); redraw(); }}/>
        : <Guide model={model}/>}
    </Modal>}
  </>;
}
export function mountWorkshop(id) {
  const entry = machines.find(machine => machine.id === id);
  const spec = Object.hasOwn(definitions, id) ? definitions[id] : null;
  const root = createRoot(document.getElementById('workshop'));
  root.render(entry ? (spec ? <Workshop entry={entry} spec={spec}/> : <Inspection entry={entry}/>)
    : <div className="topbar">{back}Machine unavailable</div>);
  return () => root.unmount();
}
