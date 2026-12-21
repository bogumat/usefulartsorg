import { createRoot } from 'react-dom/client';
import { useEffect, useRef, useState } from 'react';
import { observeTerrain } from '../topography.js';
import { machines } from 'machine-catalogue';
import { workshops } from 'machine-registry';
import { AxisColumn } from '../components/axis.jsx';
import { Modal } from '../components/modal.jsx';
import { BlankForm, GaugeControls, CncControls, Enclosure } from './cutting.jsx';
import { restoreSession, saveSession } from './session.js';
import { createViewer } from './viewer.js';
import { MotorSound } from '../../engine/audio/audio.js';
import { feedStep, filamentLabel } from '../../engine/processes/printing/filament.js';

const back = <a href="./#machines" className="back"><span aria-hidden="true">←</span> Machines</a>;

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

function Terrain({ id }) {
  const canvas = useRef();
  useEffect(() => observeTerrain(canvas.current, id), [id]);
  return <canvas className="terrain" ref={canvas} aria-hidden="true"/>;
}

function Camera({ spec, view, select, highlights, toggleHighlights, zoom, cabinet, toggleCabinet, cnc, toggleCnc, ams, toggleAms, hasParts }) {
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
    {spec?.enclosure && <button aria-pressed={cabinet} onClick={toggleCabinet}>Cabinet</button>}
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
      <button aria-label="Zoom out" onClick={() => zoom(.8)}>−</button>
      <button aria-label="Fit machine" title="Fit machine (F)" onClick={() => select('Fit')}>
        <svg width="17" height="17" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="2" fill="none"><path d="M7 2H2v5M13 2h5v5M18 13v5h-5M7 18H2v-5"/></svg>
      </button>
      <button aria-label="Zoom in" onClick={() => zoom(1.25)}>+</button>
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

function Workshop({ entry, workshop }) {
  const { spec, bind, Controls, Guide, Hardware } = workshop;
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
    createViewer(stage.current, model, { redraw, repaint, requestHover, power, view: setView, inspect, upload: () => usbInput.current?.click() }, bind).then(api => {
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
          cabinet={model.cabinet} toggleCabinet={() => { model.cabinet = !model.cabinet; select('Fit'); }}
          ams={model.ams} toggleAms={() => { model.setAms(!model.ams); select(view === 'Rear' || view === 'Display' ? view : 'Machine'); redraw(); }}
          cnc={model.cnc} toggleCnc={() => { model.setCnc(!model.cnc); select('Machine'); redraw(); }}/>
        <div ref={stage} className="world" data-monitor={view === 'Camera' || undefined}>
          <canvas aria-label={view === 'Camera' ? 'Chamber camera' : part ? (part.live ? part.stock.spec.label : (part.kind === 'purge' ? 'Purge curl ' : 'Part ') + part.id) + ' · Drag to rotate, scroll to zoom, click to return' : 'Interactive ' + entry.model} tabIndex={0}/>
          <div role="tooltip" className="part-tip" hidden><strong/><span/></div>
        </div>
        {part && <PartControls key={part.id} {...{ part, inspect, viewer }} parts={part.kind === 'purge' ? model.waste : model.parts.items} remove={deletePart}/>}
        {!ready && <div className="loading">{error || 'Loading model…'}</div>}
        {Hardware && (['Rear','Toolhead','Plate','Camera','Purges'].includes(view) || (!model.powered || (model.hardwareError && view!=='Display'))) ?
          <Hardware {...{ model, redraw, view, select, inspect }}/> :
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
          <Controls {...{ model, redraw, inspect, select, view, AxisColumn, extrude, power, showWork, openDialog, usbInput }}/>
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
  const workshop = workshops[id];
  const root = createRoot(document.getElementById('workshop'));
  root.render(entry ? (workshop ? <Workshop entry={entry} workshop={workshop}/> : <Inspection entry={entry}/>)
    : <div className="topbar">{back}Machine unavailable</div>);
  return () => root.unmount();
}
