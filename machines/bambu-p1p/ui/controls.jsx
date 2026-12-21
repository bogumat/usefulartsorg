import { useState } from 'react';
import { PrintFile } from './print-file.jsx';
import { clock, timeScales } from '../../../engine/processes/printing/print-profile.js';
import { AxisColumn } from '../../../website/components/axis.jsx';
import { feedStep, filamentLabel, filamentTypes, hexColour, minExtrusionTemp } from '../../../engine/processes/printing/filament.js';
import { TimeLapse } from '../../../engine/ui/time-lapse.jsx';
import { ControlSection } from '../../../engine/ui/control-section.jsx';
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
    <p>Try Z = 0.2 mm with the standard nozzle. In Nozzle or Print view, press E to feed while dragging the head. Staying still makes a blob. A steady drag lays a line and a sharp pull can peel fresh plastic off the plate. At a larger gap the strand hangs and curls.</p>
    <p>Upload a sliced .gcode, .3mf.gcode or .gcode.3mf file. Choose a plate if the file contains several. Filament changes follow the file and multi-material jobs connect the AMS. Use Vase to return to the sample. Pause to move the axes. Resume returns the nozzle to the end of the last pass. Reset parks the head and keeps the part. Clear plate removes the attached print and any loose pieces touching the sheet. Move anything you want to keep to the bench first.</p>
    <p>Pause after the first strand or wait for the print to finish. Drag the front edge of the plate upwards or choose Flex plate. Releasing a partial print ends the job and keeps everything printed so far. Use Bench to drag it out through the front. An off-centre grip turns it. Scroll while holding to change height, or click to inspect.</p>
    <p>Drag the background to orbit, right-drag to pan and scroll or pinch to zoom. Moving the camera stops automatic tracking and leaves the fixed chamber feed. Hold Alt while scrolling over the display to zoom.</p>
    <p><b>F</b> Fit · <b>C</b> Print view · <b>H</b> Highlights · <b>Space</b> Print or pause</p>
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

export function Hardware({ model, redraw, view, select, inspect }) {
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

export function Controls({ model, redraw, inspect, extrude, select }) {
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
