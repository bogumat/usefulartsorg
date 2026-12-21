import { useState } from 'react';
import { PrintFile } from './print-file.jsx';
import { RunProgress } from '../../../engine/ui/time-lapse.jsx';
import { AxisColumn } from '../../../website/components/axis.jsx';
import { feedStep, filamentLabel, filamentTypes, hexColour, minExtrusionTemp } from '../../../engine/processes/printing/filament.js';
import { printBlocker } from '../simulation/status.js';
import { ControlSection } from '../../../engine/ui/control-section.jsx';
export { machineStatus } from '../simulation/status.js';
export { bindPrinter as bind } from '../simulation/bindings.js';

export function Guide() {
  return <>
    <p>Drag the print head along X and Y, the rails along Y or the bed along Z. You can also type a position or choose a jog distance and press − or +. Increasing Z lowers the bed.</p>
    <p>In Rear view, click the red power switch. The screen goes dark and both heaters cool. Restore power and choose Resume to reheat and continue an interrupted print.</p>
    <p>In Toolhead view, click the magnetic cover to pull it free. The part fan stays wired. Removing the cover pauses a print. Click it again to refit, then resume. The light strip below the front beam toggles the chamber lamp. Camera shows the print from the left post every two simulated seconds.</p>
    <p>In Plate view, click the front tab to slide the sheet onto the bench. A finished print travels with it. Flex the sheet to release the print, move it aside and click the sheet to refit it. Allow 8 mm of clearance above the print before moving the sheet.</p>
    <p>AMS pauses printing and swaps the four-spool unit for the rear holder. Select a reel by number or open the lid and click it. Each reel remembers its own material and colours.</p>
    <p>Click a swatch or type a hex colour. Multi-colour silk uses four colours in one strand. Orbit the print to see how they follow the flutes. Changes only affect new plastic.</p>
    <p>Choose Nozzle for a close-up. Heat the nozzle and wait for the actual temperature to reach {minExtrusionTemp}°C. Extrude {feedStep} mm feeds the selected filament. On the display, use Controls → Feeding → Extrude or press E ▼. E ▲ retracts. Pause a running print before feeding.</p>
    <p>Try Z = 0.2 mm with the standard nozzle. In Nozzle or Work view, press E to feed while dragging the head. Staying still makes a blob. A steady drag lays a line and a sharp pull can peel fresh plastic off the plate. At a larger gap the strand hangs and curls.</p>
    <p>Upload a sliced .gcode, .3mf.gcode or .gcode.3mf file. Choose a plate if the file contains several. Filament changes follow the file and multi-material jobs connect the AMS. Use Vase to return to the sample. Choose Pause in Run to stop the print and move the axes. Space freezes the whole simulation. Resume returns the nozzle to the end of the last pass. Reset machine parks the head and keeps the part. Clear plate removes the attached print and any loose pieces touching the sheet. Move anything you want to keep to the bench first. Undo recovers one clear, flex or manual feed while the printer is idle. A recovered print stays paused until you choose Resume.</p>
    <p>Pause after the first strand or wait for the print to finish. Drag the front edge of the plate upwards or choose Flex plate. Releasing a partial print ends the job and keeps everything printed so far. Use Bench to drag it out through the front. An off-centre grip turns it. Scroll while holding to change height, or click to inspect.</p>
    <p>Drag the background to orbit, right-drag to pan and scroll or pinch to zoom. Moving the camera stops automatic tracking and leaves the fixed chamber feed. Hold Alt while scrolling over the display to zoom.</p>
    <p>Display zooms in on the P1P. Use the physical keys, the screen itself or the arrow keys, Enter and Backspace. The four tabs show the job, controls, settings and files. Back returns to the tab strip. Pause stops a running job.</p>
    <p>Rear shows the spool holder or the AMS connections. The nozzle heats, purges into the chute and wipes before printing. Choose Purges to see the pile behind the printer. Drag a curl to move it, scroll while holding to change height and release to drop it. Click to inspect or delete it. Clear waste removes both manual strands and purge curls.</p>
    <p>The spiral vase uses P1P G-code sliced in Bambu Studio. After four solid base layers the wall rises continuously by 0.2 mm per turn. The simulation clock speeds up heating, motion and gravity. The printer’s Silent, Standard, Sport and Ludicrous modes affect the print feed independently.</p>
    <p className="note">Files run locally in the simulator and clear on reload. Slicer times are estimates. Heating, purging and calibration are simulated. Unsliced 3MF projects need slicing first.</p>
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

function FilamentControls({ model, redraw }) {
  const { ams, lid, filament, reel } = model;
  const automatic = !!model.banks && model.started;
  const source = ams ? 'Slot ' + (reel + 1) : 'External spool';
  const silk = filament.material === 'silk';
  return <ControlSection className="filament" title={model.bank > 0 ? 'Material · AMS '+(model.bank+1) : 'Material'}
    actions={<select value={filament.label || filament.material} aria-label={source + ' material'}
        onChange={e => { model.setMaterial(e.target.value); redraw(); }}>
        {filament.label && <option value={filament.label}>{filament.label}</option>}
        {Object.entries(filamentTypes).map(([id, type]) => <option key={id} value={id}>{type.name}</option>)}
      </select>}>
    {ams && <div className="row spools" role="group" aria-label="AMS filament">
      {model.spec.ams.slots.map((_, i) => {
        const f = model.filaments[i], label = 'Slot ' + (i + 1) + ' · ' + filamentLabel(f);
        const background = f.material === 'silk' ? 'linear-gradient(115deg,' + f.colours.join(',') + ')' : f.colours[0];
        return <button key={i} aria-label={label} title={automatic ? 'The sliced file selects the slot during this job' : label}
          disabled={automatic} aria-pressed={reel === i} onClick={() => { model.slot = i; redraw(); }}>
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
  </ControlSection>;
}

function ToolControls({ model, redraw, extrude }) {
  const { feeding, feedError } = model;
  const source = model.ams ? 'slot ' + (model.reel + 1) : 'external spool';
  const heated = model.hotend >= minExtrusionTemp;
  const temperature = (value,target) => Math.round(value) + '/' + target + '°C';
  const locked = !model.powered ? 'Switch on at rear' : model.printing ? 'Pause the print first' :
    model.calibration ? 'Finish calibration first' : feeding ? 'Finish feeding first' : '';
  return <ControlSection title="Tool" readout={<small>{model.nozzleSize} mm nozzle</small>}>
    <div className="row temperatures">
      <span>Nozzle {temperature(model.nozzle,model.hotend)}</span><span>Bed {temperature(model.bed,model.heatbed)}</span>
    </div>
    <div className="row manual-feed">
      <button disabled={!!locked} title={locked || undefined}
        onClick={() => { model.hotend = heated ? 0 : model.profile.hotend; redraw(); }}>
        {heated ? 'Cool nozzle' : 'Heat to ' + model.profile.hotend + '°C'}
      </button>
      <button disabled={!!feedError} title={feedError || 'Feed ' + feedStep + ' mm from ' + source} onClick={extrude}>
        {feeding ? model.status + ' ' + (feedStep-feeding.remaining).toFixed(1) + ' mm' : 'Extrude ' + feedStep + ' mm'}
      </button>
    </div>
  </ControlSection>;
}

export function Hardware({ model, redraw, view, select, inspect, children }) {
  const operate = action => () => { action(); redraw(); };
  const { powered, sheetOff, coverOff } = model;
  const light = <button aria-pressed={model.lamp} disabled={!powered} title={powered ? undefined : 'Switch on at rear'}
    onClick={operate(()=>{ model.lamp = !model.lamp; })}>Light</button>;
  if (view === 'Purges') return <div className="row printer-hardware">
    <button onClick={()=>select('Rear')}>Rear view</button>
    <span>{model.waste.length} {model.waste.length === 1 ? 'curl' : 'curls'}</span>
    <button disabled={!model.waste.length} title={model.waste.length ? undefined : 'No purge curls yet'} onClick={()=>inspect(model.waste.at(-1))}>Inspect latest</button>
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
      <button disabled={!!error} title={error || undefined} onClick={operate(()=>model.toggleSheet())}>{sheetOff ? 'Refit' : 'Remove'} plate</button>
      {model.canFlex && <button disabled={model.liftingPlate} title={model.liftingPlate ? 'Flexing plate' : undefined}
        onClick={operate(()=>{ model.liftingPlate = true; })}>Flex sheet</button>}
    </div>;
  }
  if (powered && view === 'Display') {
    const keys = { Back:'↩', Left:'◀', Up:'▲', Down:'▼', Right:'▶', OK:'OK', Pause:'Ⅱ' };
    return <div className="row lcd-keys" role="group" aria-label="Display keys">
      {Object.entries(keys).map(([key,label]) =>
        <button key={key} aria-label={'Display '+key} title={key}
          onClick={operate(() => model.panel.press(key))}>{label}</button>)}
    </div>;
  }
  if (powered && !model.hardwareError) {
    if (view !== 'Nozzle') return children;
    return <div className="footnote">
      <span>Drag head in X/Y</span><span>{model.feedError || 'E · Extrude ' + feedStep + ' mm'}</span>
      <span>Z {model.axes.Z.position.toFixed(2)} mm</span>
    </div>;
  }
  const [target, label] = !powered ? ['Rear','Rear switch']
    : coverOff || model.coverMoving ? ['Toolhead','Show cover'] : ['Plate','Show plate'];
  return <div className="row printer-hardware">
    <span>{model.hardwareError}</span>
    <button onClick={()=>select(target)}>{label}</button>
  </div>;
}

export function Controls({ model, redraw, inspect, extrude, select }) {
  const { axes, plan, started, canClearPlate } = model;
  const wasteCount = model.waste.length + model.strands.length;
  const axisLock = model.printing ? 'Pause the print to jog' : model.calibration ? 'Finish calibration first' : model.hardwareError;
  const clearLock = model.printing ? 'Pause the print before clearing' : model.feeding ? 'Finish feeding first' :
    model.sheetMoving ? 'Wait for the plate to stop' : 'No material on the plate';
  return <>
    <ControlSection title="Axes" readout={<small>256 × 256 × 256 mm</small>}>
      <fieldset disabled={model.motionLocked} title={model.motionLocked ? axisLock : undefined}>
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
    <ToolControls {...{model, redraw, extrude}}/>
    <FilamentControls {...{model, redraw}}/>
    <ControlSection className="printer-job" title="Job" tooltip={plan && model.fileName}
      readout={(plan || started) && <small>{model.layer} / {model.totalLayers} layers</small>}>
      <PrintFile {...{model, redraw}}/>
    </ControlSection>
    <ControlSection title="Output">
      <div className="row waste-controls">
        <button disabled={!canClearPlate} title={canClearPlate ? 'Remove the print and loose pieces touching the plate' : clearLock}
          onClick={() => { model.clear(); redraw(); }}>Clear plate</button>
        {!!model.parts.items.length && <button className="parts-button"
          onClick={() => inspect(model.parts.items.at(-1))}>Parts · {model.parts.items.length}</button>}
      </div>
      {!!wasteCount && <div className="row waste-controls">
        {!!model.waste.length && <button onClick={()=>select('Purges')}>View purges</button>}
        <button disabled={!!model.feeding} title={model.feeding ? 'Finish feeding first' : 'Remove manual strands and purge curls'}
          onClick={()=>{model.clearWaste(); redraw();}}>Clear waste · {wasteCount}</button>
      </div>}
    </ControlSection>
  </>;
}

export function Run({ model, redraw }) {
  const { printing, started, done, canFlex, liftingPlate, calibration } = model;
  const blocked = printing ? '' : printBlocker(model);
  const flexTitle = done ? 'Release the print' : 'End this job and keep the partial print';
  return <>
    <RunProgress label="Print progress" fraction={model.progress} percent={!calibration}
      remaining={calibration || (model.plan || started ? model.remaining : undefined)} speed={model.timeScale}/>
    <div className="row">
      {!done && <button className="primary" disabled={!!blocked} title={blocked || undefined}
        onClick={() => { model.toggle(); redraw(); }}>
        {printing ? 'Pause' : started ? '▶ Resume' : '▶ Print'}
      </button>}
      {canFlex && <button className={done ? 'primary' : ''} disabled={liftingPlate}
        title={liftingPlate ? 'Flexing plate' : flexTitle}
        onClick={() => { model.liftingPlate = true; redraw(); }}>Flex plate</button>}
    </div>
  </>;
}
