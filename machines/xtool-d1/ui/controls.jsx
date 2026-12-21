import { useMemo, useRef, useState } from 'react';
import { media, heatLoad, recipe, machineStatus } from '../simulation/mechanics.js';
import { artwork, layout, svgPaths, anchorPoint } from '../../../engine/processes/laser/laser-paths.js';
import { ControlSection } from '../../../engine/ui/control-section.jsx';
import { RunProgress } from '../../../engine/ui/time-lapse.jsx';
import { NumberField } from '../../../website/components/axis.jsx';

export { machineStatus };

const origins=['Top left','Top centre','Top right','Middle left','Centre','Middle right','Bottom left','Bottom centre','Bottom right'];

function Preview({settings:s,anchor}) {
  const [x,y]=useMemo(()=>anchorPoint(s,anchor),[s.mode,s.size,s.design,s.custom,anchor]);
  const lines=useMemo(()=>{
    const {marks,outline}=layout(s);
    const trace=paths=>paths.map(path=>'M'+path.map(([x,y])=>x.toFixed(2)+' '+y.toFixed(2)).join('L')).join('');
    return [trace(marks),outline?trace([outline]):''];
  },[s.mode,s.size,s.design,s.custom]);
  const r=s.size*.55;
  return <svg className="laser-preview" viewBox={[-r,-r,2*r,2*r].join(' ')} fill="none" strokeWidth={s.size*.007} aria-label="Toolpath preview">
    <path d={lines[0]} stroke="var(--eu-mint)"/><path d={lines[1]} stroke="var(--eu-accent)"/>
    <circle cx={x} cy={y} r={s.size*.033} fill="#ff4231" stroke="white"/>
  </svg>;
}

function Parameter({name, min, max, value, change, step = 1}) {
  return <NumberField label={name} apply={change} {...{min, max, value, step}}/>;
}

export function Controls({model,redraw,inspect,select,view,AxisColumn}) {
  const {sheet,sheets,settings:s,blank,locked,parts}=model;
  const lockReason=locked?'Stop the job before adjusting this setting':undefined;
  const axisReason=lockReason || (!model.adjustable ? machineStatus(model).message : undefined);
  const space=model.newPosition;
  const file=useRef();
  const [error,setError]=useState('');
  const change=(obj,key)=>value=>{obj[key]=value;redraw();};
  const act=fn=>()=>{fn();redraw();};
  const arrange=fn=>act(()=>{fn();if(view==='Work view') select(view);});
  const ops=s.mode==='Both'?['mark','cut']:[s.mode==='Cut'?'cut':'mark'];
  const heat=Math.max(...ops.map(op=>heatLoad(sheet.material,model.settingsFor(sheet),op)));
  async function open(input) {
    const svg=input.files[0];
    if(!svg) return;
    input.value='';
    try {
      if(svg.size>256000) throw Error('Choose an SVG under 250 KB.');
      const paths=svgPaths(await svg.text());
      if(model.locked) return;
      s.custom=paths;
      s.file=svg.name;
      setError('');
      redraw();
    } catch(e) {setError(e.message);}
  }
  return <>
    <ControlSection className="laser-axes" title="Axes" readout={<small>430 × 348 mm</small>}>
      <fieldset disabled={!!axisReason} title={axisReason}>
        <div className="axis-columns">
          {Object.values(model.axes).map(axis=><AxisColumn key={axis.spec.id} {...{axis,model,redraw}} inches={false}/>)}
        </div>
        <div className="row laser-feed">
          <span>Jog</span>
          <Parameter name="Jog distance" min={1} max={300} value={model.jogSize} change={change(model,'jogSize')}/> mm
          <Parameter name="Jog speed" min={1} max={150} value={model.jogSpeed} change={change(model,'jogSpeed')}/> mm/s
        </div>
      </fieldset>
    </ControlSection>
    <ControlSection title="Tool" className="laser-tool" readout={<small>{model.spec.laser.watts} W diode</small>}>
      <fieldset disabled={locked} title={lockReason}>
        <div className="row laser-toggles">
          <button aria-pressed={s.air} onClick={act(()=>s.air=!s.air)}>Air {s.air?'on':'off'}</button>
          <button aria-pressed={model.focus} onClick={act(()=>model.toggleFocus())}>{model.focus?'Fold arm':'Focus arm'}</button>
          <button aria-pressed={model.focusLoose} onClick={act(()=>model.toggleClamp())}>{model.focusLoose?'Tighten':'Loosen'}</button>
        </div>
        {(model.focusLoose || s.plate>0 || s.cutPlane>0 && s.mode!=='Engrave') && <div className="row laser-heat">
          <label htmlFor="rear-plate">Rear plate</label>
          <input id="rear-plate" type="range" disabled={!model.focusLoose} title={model.focusLoose?undefined:'Loosen the head clamp to adjust'} min="0" max="4" value={s.plate}
            onChange={e=>{model.setPlate(+e.target.value);redraw();}}/>
          <output>{s.plate} mm</output>
        </div>}
        {(model.focusLoose || s.lift>0 || model.focus) && <div className="row laser-heat">
          <label htmlFor="stand-off">Gauge gap</label>
          <input type="range" id="stand-off" disabled={!model.focusLoose} title={model.focusLoose?undefined:'Loosen the head clamp to adjust'} min="0" max="12" step=".1"
            value={s.lift} onChange={e=>{model.setLift(+e.target.value);redraw();}}/>
          <output>+{s.lift.toFixed(1)} mm</output>
        </div>}
      </fieldset>
    </ControlSection>
    <ControlSection title="Material" className="laser-setup">
      <div className="row laser-stock">
        <select aria-label="Stock" value={sheet.material} disabled={locked} title={lockReason} onChange={e=>{model.load(e.target.value);redraw();}}>
          {Object.entries(media).map(([key,m])=>{
            const fits=!!model.replacement(key);
            return <option key={key} value={key} disabled={!fits} title={fits?undefined:'No space for this size'}>{m.name}</option>;
          })}
        </select>
        <select aria-label="Thickness" value={sheet.height} disabled={locked||blank.round}
          title={lockReason || (blank.round?'Cork mats have a fixed thickness':undefined)}
          onChange={e=>{model.load(sheet.material,+e.target.value);redraw();}}>
          {blank.heights.map(h=><option key={h} value={h}>{h} mm</option>)}
        </select>
      </div>
      <div className="row laser-measure">
        <small>{blank.round?'Ø190':blank.length+' × '+blank.width} mm</small>
        {sheets.length>1 && <button disabled={locked} title={lockReason} onClick={arrange(()=>model.removeSheet())}>Remove</button>}
        <button disabled={locked} title={lockReason} onClick={arrange(()=>model.resetMaterial())}>Reset stock</button>
      </div>
      {!model.taken && <div className="row stock-position">
        {sheets.length>1 ? <div className="rocker" role="group" aria-label="Selected workpiece">
          {sheets.map((part,i)=><button key={i} aria-label={'Workpiece '+(i+1)} aria-pressed={part===sheet}
            onClick={act(()=>model.sheet=part)}>{i+1}</button>)}
        </div> : <span>{space?'Centre clear':blank.round?'Drag stock clear of centre':'Drag board forwards or back'}</span>}
        <button disabled={!space} title={space?'Add another blank of the same size':'Move the stock away from the centre to make room'}
          onClick={arrange(()=>model.addSheet())}>+ Add blank</button>
      </div>}
    </ControlSection>
    <ControlSection title="Setup" className="laser-position">
      <fieldset disabled={locked} title={lockReason}>
        <div className="row laser-origin">
          <select aria-label="Positioning" value={model.alignment?'cross':'spot'} onChange={e=>{
            model.alignment=e.target.value==='cross';model.spot=false;redraw();
          }}>
            <option value="cross">Red cross</option><option value="spot">Laser spot</option>
          </select>
          <select aria-label="Job origin" title="Place this point of the design at the current pointer" value={model.anchor}
            onChange={e=>change(model,'anchor')(e.target.value)}>
            {origins.map(a=><option key={a}>{a}</option>)}
          </select>
          <button disabled={!model.adjustable} title={!model.adjustable?machineStatus(model).message:"Move the head to centre the design on this blank"}
            onClick={act(()=>model.centreDesign())}>Re-centre</button>
        </div>
        {!model.alignment && <div className="row laser-heat">
          <button disabled={!model.powered} title={model.powered?undefined:'Switch on the laser first'} aria-pressed={model.spot} onClick={act(()=>model.spot=!model.spot)}>Spot {model.spot?'on':'off'}</button>
          <input aria-label="Positioning power" type="range" min="1" max="10" value={model.spotPower}
            onChange={e=>change(model,'spotPower')(+e.target.value)}/>
          <output>{model.spotPower}%</output>
        </div>}
        <div className="row laser-heat">
          <label htmlFor="frame-speed">Frame</label>
          <input id="frame-speed" type="range" min="1" max="150" value={s.frameSpeed} onChange={e=>change(s,'frameSpeed')(+e.target.value)}/>
          <output>{s.frameSpeed} mm/s</output>
        </div>
      </fieldset>
    </ControlSection>
    <ControlSection className="laser-path" title="Job" actions={
        <div className="rocker" role="group" aria-label="Operation">
          {['Engrave','Cut','Both'].map(mode=><button key={mode} disabled={locked} title={lockReason} aria-pressed={s.mode===mode}
            onClick={act(()=>s.mode=mode)}>{mode}</button>)}
        </div>}>
      <fieldset disabled={locked} title={lockReason}>
        <div className="row laser-art">
          <Preview settings={s} anchor={model.anchor}/>
          <div>
            {s.mode!=='Cut'?<div className="row">
              <select aria-label="Design" value={s.custom?'custom':s.design} onChange={e=>{
                s.design=e.target.value;s.custom=null;setError('');redraw();
              }}>
                {Object.keys(artwork).map(a=><option key={a}>{a}</option>)}
                {s.custom&&<option value="custom">{s.file}</option>}
              </select>
              <input hidden type="file" accept=".svg" ref={file} onChange={e=>open(e.target)}/>
              <button onClick={()=>file.current.click()} title="Import SVG outlines">+ SVG</button>
            </div>:<small>Circular cut-out</small>}
            <div className="row setting laser-size"><span>Ø</span>
              <input type="range" aria-label="Design diameter" min="5" max="430"
                value={s.size} onChange={e=>change(s,'size')(+e.target.value)}/><output>{s.size} mm</output>
            </div>
          </div>
        </div>
        {error&&<p className="laser-error" role="alert">{error}</p>}
        <div className="laser-params">
          <small>Layer</small><small>Power %</small><small>mm/s</small><small>Passes</small>
          {ops.map(op=><div key={op}>
            <span>{op==='mark'?'Mark':'Cut'}</span>
            <Parameter name={op+' power'} value={s[op].power} min={1} max={100} change={change(s[op],'power')}/>
            <Parameter name={op+' feed'} value={+(s[op].speed/60).toFixed(2)} min={1} max={400} step={.01} change={v=>change(s[op],'speed')(Math.round(v*60))}/>
            <Parameter name={op+' passes'} value={s[op].passes} min={1} max={20} change={change(s[op],'passes')}/>
          </div>)}
        </div>
        {s.mode!=='Cut' && <div className="row laser-heat">
          <label htmlFor="mark-power">Power</label>
          <input id="mark-power" aria-label="Engraving power" type="range" min="1" max="100" value={s.mark.power}
            onChange={e=>change(s.mark,'power')(+e.target.value)}/>
          <button title="Restore preset engraving power, speed and pass count"
            onClick={act(()=>s.mark=recipe(sheet.material).mark)}>Ref {blank.mark[0]}%</button>
        </div>}
        {heat>1.01 && <div className="laser-warning" data-burn={heat>1.65}>
          <span>{heat>1.65?'Burning':heat>1.25?'Charring':'Scorching'}</span>
          <span>{heat.toFixed(1)}× heat load</span>
        </div>}
        <div className="row laser-depth" title="Simulated depth, capped at the stock thickness">
          <small>{blank.round?'Cork estimate':'Est. depth'}</small>
          <span>{ops.map(op=>model.estimate(op)<.005?'<0.01':model.estimate(op).toFixed(op==='cut'?1:2)).join(' / ')} mm</span>
        </div>
      </fieldset>
    </ControlSection>
    <ControlSection title="Output" className="laser-output">
      <div className="row laser-toggles">
        <button disabled={model.taken} title={model.taken?'Load a new blank to inspect it':'Inspect the selected workpiece'}
          onClick={()=>inspect(model.onBed)}>Inspect</button>
        {model.canTake && <button onClick={act(()=>{model.take();select('Bench');})}>Take {model.through?'disc':'piece'}</button>}
        {!!parts.items.length && <button onClick={()=>inspect(parts.items.at(-1))}>Parts · {parts.items.length}</button>}
      </div>
    </ControlSection>
  </>;
}

export function Run({model,redraw}) {
  const {running,program,locked}=model;
  const act=fn=>()=>{fn();redraw();};
  const blocked=model.ready?undefined:machineStatus(model).message;
  return <>
    {program && <RunProgress label="Job progress" fraction={model.progress}
      remaining={program.duration - model.elapsed} speed={model.timeScale}/>}
    <div className="row laser-run">
      {model.taken?<button className="primary" onClick={act(()=>model.resetMaterial())}>New blank</button>
        :program?.frame?<button className="primary" onClick={act(()=>model.endJob())}>Stop frame</button>
        :<>
          <button className="primary" disabled={!model.ready} title={blocked} onClick={act(()=>model.toggle())}>
            {running?'Pause':locked?'Resume':'▶ Start'}</button>
          {locked?<button onClick={act(()=>model.endJob())}>Stop</button>
            :<button disabled={!model.ready} title={blocked || 'Trace the bounds at the current origin'} onClick={act(()=>model.toggle(true))}>Frame</button>}
        </>}
      <button className="power" role="switch" aria-label="Machine power" aria-checked={model.powered}
        title={locked?'Switch off and end the job':'Machine power'}
        onClick={act(()=>model.switchPower())}>{model.powered?'On':'Off'}</button>
    </div>
  </>;
}

export function Guide() {
  return <>
    <p>Drag stock across the honeycomb at any time in the simulator. A running job keeps its path as the stock moves. Clear the centre and choose Add blank to place another piece in the nearest free space. Drag a piece or choose its number to select it. Re-centre aims at the selected piece.</p>
    <p>Choose a mat or board. Engrave follows the selected lines. Cut makes a circular disc. Both engraves the design first, then cuts around it. You can import simple SVG outlines. Convert text to paths and separate compound paths first.</p>
    <p>Drag the red head in X and Y, or slide the gold rail along Y. Coordinates measure the beam from the rear left. The red cross sits 21 mm in front of it. Choose which point on the design sits at the cross. Frame traces the bounds. Start compensates for the offset.</p>
    <p>Laser spot mode uses the beam position directly. Switch the spot on to aim. It switches off when processing starts. The simulated alignment lights leave no marks.</p>
    <p>Stock starts in focus. To adjust, loosen the side screw, lower the focus arm and drag the module vertically until the arm touches the stock. Tighten the screw and fold the arm away. Raising the head widens the mark and reduces penetration. Air assist clears the plume and improves the cut.</p>
    <p>For a deeper focal point, loosen the screw and move the rear plate before setting the gauge. Use zero for surface marks. xTool illustrates 3 mm for 15 mm stock. Other thick-board settings are estimates.</p>
    <p>Ref restores the reference engraving preset. Power above the reference darkens the edges at the same speed. Slow passes and repeated marks build up heat. Heavy burns leave permanent blackening and a brief ember trail.</p>
    <p>Press the front button to start, pause or resume the job. Space pauses or resumes the entire simulation. Hold the button or choose Stop to end a job where it is. Move the head and change designs to add another engraving. Earlier marks stay on the same piece. Inspect pauses a running job. Drag to rotate, scroll to zoom and press Esc to return. Returning continues from the same point unless already paused.</p>
    <p>In Output, Take piece moves a finished engraving to the bench. A full perimeter cut releases a disc. Reset stock replaces the selected workpiece and keeps the parts on the bench. Once the job ends, Undo can reverse a pass across all affected sheets, a stock replacement or a transfer to the bench.</p>
    <p className="note">Simulation only. The depth display estimates each layer from xTool wood trials and a thin cork sample. The 10 mm HEAT mat is an extrapolation. Material density, glue and charring vary. These values are unsuitable as machine settings.</p>
  </>;
}

export { bindLaser as bind } from '../simulation/bindings.js';
