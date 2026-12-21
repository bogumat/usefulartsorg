import { useState } from 'react';
import { AxisColumn, NumberField } from '../components/axis.jsx';
import { Modal } from '../components/modal.jsx';
import { materials } from '../../engine/materials/materials.js';
import { runBlock } from '../../engine/ui/cutting-status.js';
import { RunProgress } from '../../engine/ui/time-lapse.jsx';
import { CncProgram, CncRun } from '../../engine/ui/cnc-program.jsx';
import { ControlSection } from '../../engine/ui/control-section.jsx';

export function Hardware({ model, redraw, view, select, children }) {
  if (view === 'Gauge') return <GaugeControls {...{ model, select, redraw }}/>;
  if (model.cnc) return <CncControls model={model} redraw={redraw}/>;
  if (view === 'Cabinet') return <Enclosure panels={Object.values(model.panels)} redraw={redraw}/>;
  return children;
}

export function CncControls({ model, redraw }) {
  const { stepsPerTurn } = model.spec.cnc;
  const idle = !model.job && !model.feeding && !model.running;
  return <div className="cnc-controls row" role="group" aria-label="CNC jog increment">
    <span>Jog</span>
    <div className="units">
      {[[1, '1 step'], [stepsPerTurn / 10, '0.1 rev'], [stepsPerTurn, '1 rev']].map(([steps, label]) =>
        <button key={steps} aria-pressed={model.jogSteps === steps}
          onClick={() => { model.jogSteps = steps; redraw(); }}>{label}</button>)}
    </div>
    <button disabled={idle} title={idle ? 'No motion to stop' : 'Stop feed and spindle'} onClick={() => { model.stop(); redraw(); }}>Stop</button>
  </div>;
}

function SlideControl({ model, slide, redraw, show }) {
  const [min, max] = model.slideLimits(slide);
  const { name, angular } = slide.spec;
  const bits = slide.spec.socket?.tools.find(tool => tool.bits)?.bits;
  const label = slide.released ? 'Tighten' : 'Unbolt';
  const reason = slide.released ? undefined : 'Unbolt the ' + name.toLowerCase() + ' first';
  const move = value => { model.moveSlide(slide, value); redraw(); };
  return <>
    <div className="row setting slide-control">
      <span>{name}{angular && ' °'}</span>
      <input type="range" min={min} max={max} step="0.1" aria-label={name + (angular ? ' angle' : ' travel')} disabled={!slide.released} title={reason}
        value={slide.position} aria-valuetext={slide.position.toFixed(1) + (angular ? '°' : ' mm')} onChange={e => move(+e.target.value)}/>
      <NumberField label={name + (angular ? ' angle in degrees' : ' position in mm')} value={slide.position.toFixed(1)} apply={move} disabled={!slide.released} title={reason}/>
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

export function GaugeControls({ model, select, redraw }) {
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
      <button disabled={!contact} title={!contact ? 'Touch the bar to set zero' : undefined} onClick={() => { gauge.zero(stock); redraw(); }}>Zero</button>
      <button disabled={surface === null} title={surface === null ? 'Position the probe over the bar' : undefined} onClick={() => { gauge.toggleProbe(stock); redraw(); }}>
        {stroke > 0 ? 'Lift' : 'Touch'}</button>
      <button onClick={() => select('Park')}>Park</button>
    </div>
  </div>;
}

export function Enclosure({ panels, redraw }) {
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

function Drive({ motor, power, redraw, children }) {
  const { speeds, range, name, belts, positions } = motor.spec;
  function set(speed) { motor.setSpeed(speed); redraw(); }
  return <ControlSection title={children ? 'Tool' : name} tooltip={name}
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
    {children}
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

export function BlankForm({ model, finish }) {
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
      <button type="button" disabled={!model.stock} title={!model.stock ? 'No blank loaded' : undefined} onClick={() => finish(null)}>Unload</button>
      <button type="button" onClick={() => finish(model.blank)}>Restore</button>
      <button className="primary">Load blank</button>
    </div>
  </form>;
}

export function Guide({ model }) {
  return <>
    <p>{model.process.guide}</p>
    {model.spec.cnc && <p>Click a step clamp or loosen the slider. Drag the blank in either direction across the table, or slide each clamp along its T-slot. Click a clamp to tighten all four. Any toe out of reach slides back over the work. Moving the blank leaves the axis zeroes in place.</p>}
    {model.spec.toolRack?.type === 'mill' && <p>Click the wooden block or Tools to inspect the six end mills. Select a cutter to stop the spindle, retract and swap tools. Click the fitted cutter or its empty socket to return it. The collet starts empty.</p>}
    {model.slides.post && <p>Unbolt the tool post using its top screw. Drag the holder or enter an angle from −30° to 30°, then tighten. Swivelling withdraws X for clearance. The cutting edge moves with the post, so check your datum before feeding.</p>}
    {model.spec.cnc && <p>CNC fits a dual-shaft stepper to each leadscrew. Select a jog increment below the model, then press − or + on an axis. Type a position for a motorised move. Stop halts the feed and spindle. The level bars and rear handwheels still allow direct positioning. Switching variants stops motion and keeps the workpiece.</p>}
    {model.spec.cnc && <p>In CNC mode, choose a cutter in Tool or from the rack. G-code always uses the fitted tool. Smiley.nc makes a 44 mm medallion with the 2 mm end mill. Under Job, use Preview for a top view and the source. Run uses the current work zero, initially the centre of the top face. Pause in Run stops the spindle and holds the program until you choose Resume. When the piece separates, choose Inspect part. Undo restores the preceding cut.</p>}
    {model.spec.cnc && <p>Files run locally. The simulator supports G0–G3 in XY with Z travel, G4 P in seconds, G20/21, G90/91, F, S and M3/M5. A file without spindle commands uses the selected RPM. Unsupported commands and travel limits report the source line.</p>}
    {model.spec.cnc?.controller && <p>Click Controller, then tap the screen to browse USB files. Select a row to load it or + Add to import files. Click the stick to eject it or plug it back in. Files stay in this tab until reload. Drag a dial clockwise to increase that axis, or scroll over it to jog by the selected increment. The screen follows the panel units and zeroes. Click the case again to see the mill.</p>}
    {model.slides.tailstock && <p>Click Unbolt or the socket screw at the base of the tailstock. Drag the body along the bed, use the slider or type its position in mm. The reading is the distance from the chuck to the retracted quill. Tighten the bolt before starting the spindle. Q moves the quill independently.</p>}
    {model.slides.tailstock && <p>Click either tool on the left of the cabinet to fit it. Click the fitted tool or its empty peg to put it back. The Quill buttons do the same. Fitting stops the spindle and slides the base back if needed for clearance. The live centre turns on contact.</p>}
    {model.slides.tailstock && <p>Tools gives a close-up of both racks. Click a drill to fit it in the tailstock chuck. Click the fitted drill to return it. Choose a cutter from the upper rack to fit it on the cross slide. Click it again on the slide to restore the standard turning tool.</p>}
    {model.slides.tailstock && <p>For drilling, bring the tip up to the bar, tighten the tailstock, start the spindle and feed Q. Move the carriage left for more clearance. A wider bit can open out a pilot hole. To cut a profile, feed X at a fixed Z.</p>}
    {model.gauge && <p>Click the stand indicator or Gauge to touch the bar. Drag the dial sideways to scan from the chuck, or vertically to adjust preload. Drag the upper arm to move both ways. The lower joint slides on the post. Lift clears the work, Touch reseats the tip and Park puts the stand away.</p>}
    {model.gauge && <p>Click the dial or Zero at a reference surface. ΔR is the change in plunger travel. Keep the height fixed to compare radii. One division is 0.01 mm. The small hand shows travel over 10 mm. Ø estimates diameter from the tip height. The rounded tip may bridge a narrow groove. The model assumes concentric stock.</p>}
    <p>Drag the background to orbit. Right-drag to pan. Scroll or pinch to zoom in any view. Hold Alt while scrolling over a dial or screen to zoom instead of operating it. Amber outlines mark controls. Hover to see the action or press and hold on a touchscreen. Click a wheel to inspect it.</p>
    <p>Trace a circle on the handwheel rim, or drag its hub right or up to turn clockwise. Shift gives 10× travel. Scroll on a wheel for one {model.cnc ? 'motor step' : 'graduation'}. The − and + buttons jog {model.cnc ? 'by the selected increment' : 'one turn'}. Edit the numbers for precise positions.</p>
    <p>With the spindle off, the tool stops at the first solid surface. You can retract or move through a cleared cut. To cut deeper, start the spindle and feed again.</p>
    {model.drive.spec.belts
      ? <p>Press I for Slow, 0 for Off or II for Fast on the rocker. You can also use the spindle controls in the sidebar. At rest, choose a belt position. The two RPM values are Slow and Fast.</p>
      : <p>Use the switch on the machine or the power button in Tool to start and stop the spindle.</p>}
    <p>{model.process.orientation.guide}</p>
    <p>Drag a loose piece to pick it up. Grab near the centre to carry it level or near the edge to turn it. Scroll while holding to raise or lower it. Release to let it fall. Bench gives you room to set pieces down.</p>
    <p>Click a loose piece or choose Parts to inspect it. Drag to rotate and scroll to zoom. Click again or press Esc to return. {model.slides.tailstock && 'Slide the green ring to read the outside and inside diameters along the part.'} Delete part removes only the selected piece. Undoing the cut returns its material to the blank.</p>
    <p>Reset machine keeps your cuts. Reset material and Reset stock restore the original blank. Undo (⌘/Ctrl Z) reverses a pass, a flip or a stock reset. Reset everything discards your work and clears undo history.</p>
    {model.chips && <p>Chips appear as the cutter removes fresh material. Clear chips brushes away the swarf and leaves the cut intact. Reset and loading a new blank also clear the chips.</p>}
    {model.spec.enclosure && <p>The lathe starts in its cabinet. Use Cabinet to hide or show it. This tab remembers your choice across views and reloads. Click or drag the doors and lid, or use the sliders below the model. Press F to return from a close-up.</p>}
    <p className="note">Illustrative simulation. Rotation is slowed visually. Stock removal is sampled, with limited collision checks and no backlash.</p>
  </>;
}

export function CuttingControls({ model, redraw, inspect, power, showWork, openDialog, view, select, usbInput }) {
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
  const fixtureReason = model.fixturePresent ? undefined : 'Load a blank to fit the clamps';
  const resetReason = spec.capabilities.material.reason(model);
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
    {Object.values(model.motors).map(motor => <Drive key={motor.spec.id} {...{ motor, power, redraw }}>
      {motor === model.drive && <div className="row setting">
        <label htmlFor="tool">Tool</label>
        <select id="tool" value={model.tool?.name ?? ''} onChange={e => {
          model.changeTool(process.tools.find(tool => tool.name === e.target.value) ?? null); showWork(); redraw();
        }}>
          {model.initialTool === null && <option value="">Empty collet</option>}
          {process.tools.map(tool => <option key={tool.name}>{tool.name}</option>)}
        </select>
      </div>}
    </Drive>)}
    <ControlSection title="Material" readout={<small>{stock ? stock.spec.material + ' · mm' : 'Empty'}</small>}>
      <div className="row setting"><span>Blank</span><button className="blank" onClick={() => openDialog('Blank')}>{summary} <span>↗</span></button></div>
      <div className="row setting stock-actions">
        <span>{orientation.label} <b>{stock ? stock.flipped ? 'B' : 'A' : '—'}</b></span>
        <div className="row">
          <button disabled={!stock} title={stock ? orientation.title : 'Load a blank first'}
            onClick={() => { model.flipStock(); redraw(); }}>{orientation.action}</button>
          <button disabled={!!resetReason} title={resetReason || 'Restore the uncut blank · Undo to recover your work'}
            onClick={() => { spec.capabilities.material.reset(model); redraw(); }}>Reset stock</button>
        </div>
      </div>
    </ControlSection>
    <ControlSection title="Setup" className="setup" readout={contact && <small>{contact}</small>}>
      <div className="row setting"><span>{fixture.spec.name}</span>
        <input type="range" min="0" max="100" aria-label={fixture.spec.name + ' opening'} value={Math.round(fixture.value*100)}
          disabled={!model.fixturePresent} title={fixtureReason} onChange={e => { model.setFixture(+e.target.value/100); redraw(); }}/>
        <button disabled={!model.fixturePresent} title={fixtureReason} aria-label="Toggle workholding"
          onClick={() => { model.setFixture(fixture.target > 0 ? 0 : 1, true); showWork(); redraw(); }}>
          {model.secured ? 'Clamped' : fixture.moving ? 'Moving' : model.setup && fixture.value<1 ? 'Loose' : 'Open'}</button>
      </div>
      {model.setup && (model.canPosition || model.setup.x!==0 || model.setup.z!==0) &&
        <div className="row stock-position"><span>Blank centre</span>
          <output>X {model.setup.x.toFixed(1)} · Y {(-model.setup.z).toFixed(1)} mm</output></div>}
      {model.canPosition && <div className="pitch">Drag stock or a step clamp</div>}
      {Object.values(model.slides).map(slide => <SlideControl key={slide.spec.id} {...{ model, slide, redraw }}
        show={() => { if (view === 'Cut view' || view === 'Detail') select('Fit'); }}/>)}
      {loose?.released && <div className="pitch">{loose.spec.angular ? 'Drag to swivel the tool post'
        : 'Drag ' + loose.spec.name.toLowerCase() + ' along bed'}</div>}
    </ControlSection>
    {model.cnc && <CncProgram {...{ model, redraw, Modal, usbInput }}/>}
    <ControlSection title="Output"
      readout={stock?.volume > 0 && <small><output aria-live="off">{stock.volume.toFixed(1)} mm³ removed</output></small>}>
      <div className="row">
        {model.chips && <button className="brush" disabled={!model.chips.count}
          title={model.chips.count ? 'Remove chips and keep your cuts' : 'No chips to clear'}
          onClick={() => { model.chips.clear(); redraw(); }}>Clear chips</button>}
        {!!model.parts.items.length && <button className="parts-button"
          onClick={() => inspect(model.parts.items.at(-1))}>Parts · {model.parts.items.length}</button>}
      </div>
    </ControlSection>
  </>;
}

export function Run({ model, redraw, showWork, inspect }) {
  if (model.cnc) return <CncRun {...{ model, redraw, showWork, inspect }}/>;
  const { sample } = model;
  const total = sample?.path.at(-1)[0];
  const reason = sample ? undefined : runBlock(model);
  return <>
    {sample && <RunProgress label="Sample progress" fraction={sample.elapsed / total}
      remaining={total - sample.elapsed} speed={model.playback}/>}
    <div className="row">
      <button className="primary" disabled={!!reason} title={reason}
        onClick={() => { model.sampleCut(); if (model.sample) showWork(); redraw(); }}>
        {sample ? 'Stop pass' : '▶ Sample cut'}</button>
    </div>
  </>;
}
