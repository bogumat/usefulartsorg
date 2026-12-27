import { createRoot } from 'react-dom/client';
import { useEffect, useRef, useState } from 'react';
import { observeTerrain } from '../topography.js';
import { machines } from 'machine-catalogue';
import { workshops } from 'machine-registry';
import { prefetchWorkshops } from '../models.js';
import { AxisColumn } from '../components/axis.jsx';
import { Modal } from '../components/modal.jsx';
import { clearSession, loadSnapshot } from './session-store.js';
import { createViewer } from './viewer.js';
import { Camera, RunPanel, Utilities, ResetOptions, Shortcuts } from './toolbar.jsx';
import { SimulationClock } from '../../engine/simulation/clock.js';
import { MachineSound } from '../../engine/audio/audio.js';
import { audioDevice } from '../audio-device.js';
import { filamentLabel } from '../../engine/processes/printing/filament.js';

const preference = 'usefularts:machine-muted';
function useMachineSound(profile, clock) {
  const [audio] = useState(() => {
    if (!profile) return null;
    let muted = false;
    try { muted = localStorage.getItem(preference) === 'true'; } catch {}
    return new MachineSound(profile, !muted, audioDevice);
  });
  useEffect(() => {
    if (!audio) return;
    try { localStorage.setItem(preference, String(!audio.enabled)); } catch {}
    if (!audio.enabled || audio.context) return;
    // Prime the model before the first control moves, including keyboard
    // shortcuts. Touch browsers grant playback on pointer-up.
    function unlock(event) {
      if (event.type === 'pointerdown' && event.pointerType !== 'mouse') return;
      if (event.target.closest('a, .music, .utilities, .controls-tab, .display-group, .preset-group, dialog')) return;
      if (event.type === 'keydown' && (event.key === 'Escape' || event.metaKey || event.ctrlKey)) return;
      audio.unlock();
      audio.update(clock.model, clock.paused);
      remove();
    }
    const gestures = ['pointerdown', 'pointerup', 'keydown'];
    function remove() {
      for (const type of gestures) document.removeEventListener(type, unlock, true);
    }
    for (const type of gestures) document.addEventListener(type, unlock, true);
    return remove;
  }, [audio, audio?.enabled, clock]);
  return audio;
}

const back = <a href="./#machines" className="back"><span aria-hidden="true">←</span> Machines</a>;

const hints = <div className="footnote">
  <span>Drag to orbit</span><span>Scroll to zoom</span><span>Hover for actions</span>
</div>;

function PartControls({ part, parts, inspect, remove, viewer, paused }) {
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
      <button className="delete-part" disabled={paused} title={paused ? 'Resume the simulation first' : undefined} onClick={() => remove(part)}>{curl ? 'Delete curl' : 'Delete part'}</button>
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

function Credits({ entry }) {
  return <a className="machine-credits" href={'https://github.com/bogumat/usefulartsorg/tree/main/machines/' + entry.id}
    target="_blank" rel="noopener noreferrer">Model notes{entry.authors?.length ? ' · ' + entry.authors.join(', ') : ''} ↗</a>;
}

function useBackgroundFiles(id, ready, physicsReady) {
  useEffect(() => {
    if (!ready || navigator.connection?.saveData) return;
    let controller;
    function refresh() {
      controller?.abort();
      if (document.hidden) return;
      controller = new AbortController();
      // The build supplies the versioned files for each catalogue entry.
      prefetchWorkshops(WORKSHOP_FILES, id, controller.signal, physicsReady);
    }
    refresh();
    document.addEventListener('visibilitychange', refresh);
    document.addEventListener('musicloadstart', refresh);
    return () => {
      controller?.abort();
      document.removeEventListener('visibilitychange', refresh);
      document.removeEventListener('musicloadstart', refresh);
    };
  }, [id, ready, physicsReady]);
}

// A new catalogue entry can be inspected before it has a working rig.
function Inspection({ entry }) {
  const stage = useRef(), viewer = useRef();
  const [view, setView] = useState('Machine');
  const [status, setStatus] = useState('Loading model…');
  useBackgroundFiles(entry.id, !status);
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
    <header className="topbar">{back}<div className="identity"><h1>{entry.model}</h1><span>{entry.kind}</span></div><Credits entry={entry}/></header>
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

function Workshop({ entry, workshop, restart, saved }) {
  const { spec, bind, Controls, Guide, Hardware, Run, machineStatus, BlankForm, saveSession, restoreSession } = workshop;
  const caps = spec.capabilities ?? {};
  const selected = entry.id;
  const [model] = useState(() => restoreSession(selected, spec, saved.data));
  const [saveWarning, setSaveWarning] = useState(saved.warning);
  const checkpoint = () => Promise.resolve(saveSession(selected, model)).then(setSaveWarning);
  const [clock] = useState(() => new SimulationClock(model));
  const audio = useMachineSound(caps.sound, clock);
  const discard = useRef(false);
  const usbInput = useRef();
  const stage = useRef(), viewer = useRef(), schedule = useRef(() => {});
  const [view, setView] = useState('Machine');
  const [highlights, setHighlights] = useState(true);
  const [controlsOpen, setControlsOpen] = useState(true);
  const [dialog, setDialog] = useState(null);
  const [part, setPart] = useState(null);
  const [ready, setReady] = useState(false);
  // Releasing a part can start the physics download after the viewer is ready.
  // Yield the connection while it loads, including on a restored workpiece.
  useBackgroundFiles(selected, ready, model.parts?.ready);
  const [error, setError] = useState('');
  const [, render] = useState(0);
  const redraw = () => schedule.current();
  const paused = clock.holds.has('user');
  function hold(source, active) {
    if (active) clock.pause(source);
    else clock.resume(source);
    viewer.current?.setPaused(clock.paused);
    audio?.update(model, clock.paused);
    redraw();
  }
  function togglePause() { hold('user', !clock.holds.has('user')); }
  function onUndo() {
    if (clock.paused || part || !model.canUndo) return;
    model.undo();
    redraw();
  }
  function power(motor, mode) {
    if (clock.paused) return;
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
    select(caps.workView);
  }
  function toggleHighlights() {
    setHighlights(prev => !prev);
    viewer.current?.setHighlights(!highlights);
  }
  useEffect(() => {
    document.title = entry.model + ' · Useful Arts';
    let frame, uiTime = 0, dirty = true, paint = true, saveTimer;
    // A pagehide handler cannot reliably finish an IndexedDB transaction.
    // Save settled work early and coalesce edits during drags and long jobs.
    function scheduleSave() {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(checkpoint, 500);
    }
    function tick(now) {
      frame = null;
      const input = dirty, simulate = input || clock.last !== undefined || (!clock.paused && model.busy);
      const hoverOnly = !simulate && !paint;
      dirty = paint = false;
      if (simulate) {
        clock.tick(now);
        audio?.update(model, clock.paused);
      }
      viewer.current?.render(hoverOnly);
      const busy = !clock.paused && model.busy;
      if (simulate && (input || now - uiTime > 55 || !busy)) {
        render(n => n+1);
        uiTime = now;
      }
      if (simulate && !busy && viewer.current) scheduleSave();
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
      api.setPaused(clock.paused);
      setReady(true);
      redraw();
    }).catch(reason => {
      console.error(reason);
      setError('3D view unavailable. Check WebGL and reload.');
    });
    // Start the model download before initialising the shared audio device.
    audio?.prepare();
    function visibility() { hold('visibility', document.hidden); }
    function leave() {
      clearTimeout(saveTimer);
      model.stop();
      audio?.update(model, true);
      if (!discard.current) saveSession(selected, model);
    }
    const sleepTimer = model.panel && setInterval(()=>{
      const panel = model.panel;
      if (!clock.paused && !panel.asleep && panel.sleep && Date.now()-panel.lastKey>=panel.sleep*60000) {
        panel.asleep=true;
        redraw();
      }
    },1000);
    document.addEventListener('visibilitychange', visibility);
    if (document.hidden) visibility();
    window.addEventListener('pagehide', leave);
    return () => {
      schedule.current = () => {};
      leave();
      viewer.current?.dispose();
      model.parts?.world?.free();
      audio?.dispose();
      clearInterval(sleepTimer);
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', leave);
    };
  }, []);
  useEffect(() => {
    function shortcut(e) {
      const target = e.target;
      if (!ready || e.defaultPrevented || dialog || document.querySelector('dialog[open]') ||
          (!(part && e.code === 'Escape') && target.closest('input, select, textarea, [contenteditable], .music')) || e.altKey ||
          (e.repeat && !(view === 'Display' && e.code.startsWith('Arrow')))) return;
      if (part) {
        if (e.code === 'Escape') inspect(null);
        return;
      }
      if (e.metaKey || e.ctrlKey) {
        if (caps.undo && e.code === 'KeyZ' && !e.shiftKey) {
          e.preventDefault();
          onUndo();
        }
        return;
      }
      if (target.closest('button, a') && ['Space', 'Enter'].includes(e.code)) return;
      if (e.code === 'Tab' && target.matches('.world canvas') && !e.shiftKey) {
        e.preventDefault();
        setControlsOpen(open => !open);
        // Leave a forward path to the controls after the panel reopens.
        if (!controlsOpen) stage.current.parentElement.querySelector('.controls-tab').focus();
      }
      if (caps.keypad && !clock.paused && view === 'Display') {
        const key = {ArrowUp:'Up',ArrowLeft:'Left',ArrowRight:'Right',ArrowDown:'Down',Enter:'OK',Backspace:'Back',KeyP:'Pause'}[e.code];
        if (key) { e.preventDefault(); model.panel.press(key); redraw(); return; }
      }
      if (caps.extruder && !clock.paused && e.code === 'KeyE' && (view === 'Nozzle' || view === caps.workView)) {
        e.preventDefault();
        if (!model.feedError) extrude();
        return;
      }
      if (e.code === 'Space') { e.preventDefault(); togglePause(); }
      if (e.code === 'KeyF' || e.code === 'Escape') select('Fit');
      if (e.code === 'KeyC' && caps.workView) select(view === caps.workView ? 'Fit' : caps.workView);
      if (e.code === 'KeyB' && caps.bench) select(view === 'Bench' ? 'Fit' : 'Bench');
      if (e.code === 'KeyH' || e.code === 'KeyL') toggleHighlights();
      if (e.key === '?') openDialog('Help');
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [dialog, part, ready, highlights, view, controlsOpen]);

  function openDialog(name) {
    hold('dialog', true);
    setDialog(name);
  }
  function closeDialog() {
    setDialog(null);
    hold('dialog', false);
  }
  function resetAll() {
    discard.current = true;
    clearSession(selected);
    restart();
  }
  function inspect(piece) {
    hold('part', !!piece && piece.kind !== 'purge');
    viewer.current.inspect(piece);
    setPart(piece);
  }
  function deletePart(piece) {
    if (piece.kind === 'purge') model.removeCurl(piece);
    else model.parts.remove(piece);
    model.message = '';
    inspect(null);
  }

  const status = error ? { state: 'fault', message: error }
    : !ready ? { state: 'loading', message: 'Loading model…' }
    : clock.paused ? { state: 'paused', message: 'Simulation paused' }
    : machineStatus?.(model) ?? { state: 'ready', message: '' };
  const controls = { model, redraw, inspect, select, view, AxisColumn, extrude, power, showWork, saveWarning, checkpoint,
    openDialog, usbInput, status, paused, onUndo };

  // A pointer click on a Run command should leave Space controlling time.
  // Keyboard users retain native button activation and focus order.
  function focusStage(event) {
    if (event.detail && event.target.closest('.run-panel button, .simulation-toggle, .viewbar button')) {
      stage.current?.querySelector('canvas').focus({ preventScroll: true });
    }
  }
  return <>
    <header className="topbar" onClickCapture={focusStage}>
      {back}
      <div className="identity"><h1>{entry.model}</h1><span>{entry.kind}</span></div>
      <Utilities {...{ audio, clock, ready, part, status, paused, togglePause, openDialog }}
        refresh={() => render(n => n + 1)}/>
    </header>
    <div className="workspace" data-controls-open={controlsOpen} onClickCapture={focusStage}>
      <div className="scene">
        <Terrain id={selected}/>
        <Camera {...{ model, view, select, highlights, toggleHighlights, redraw }} paused={paused || !!part}
          zoom={by => viewer.current?.zoom(by)}/>
        <div ref={stage} className="world" data-monitor={view === 'Camera' || undefined}>
          <canvas aria-label={view === 'Camera' ? 'Chamber camera' : part ? (part.live ? part.stock.spec.label : (part.kind === 'purge' ? 'Purge curl ' : 'Part ') + part.id) + ' · Drag to rotate, scroll to zoom, click to return' : 'Interactive ' + entry.model} tabIndex={0}/>
          <div role="tooltip" className="part-tip" hidden><strong/><span/></div>
        </div>
        {part && <PartControls key={part.id} {...{ part, inspect, viewer, paused }} parts={part.kind === 'purge' ? model.waste : model.parts.items} remove={deletePart}/>}
        {!ready && <div className="loading">{error || 'Loading model…'}</div>}
        <fieldset className="scene-tools" disabled={paused || !!part}>
          {Hardware ? <Hardware {...controls}>{hints}</Hardware> : hints}
        </fieldset>
        <ControlsTab open={controlsOpen} onClick={() => setControlsOpen(open => !open)}/>
      </div>
      <aside id="machine-controls" aria-label="Machine controls" inert={!controlsOpen}>
        <div className="panel-scroll">
          <fieldset disabled={!ready || !!part || paused} title={paused ? 'Resume the simulation first' : undefined}>
            <Controls {...controls}/>
          </fieldset>
        </div>
        {Run && <RunPanel {...{ Run, controls, clock, status }} disabled={!ready || !!part}/>}
      </aside>
    </div>
    {dialog && <Modal title={dialog === 'Blank' ? 'Load blank' : dialog === 'Reset' ? 'Reset ' + entry.model : entry.model} close={closeDialog}>
      {dialog === 'Reset' ? <ResetOptions model={model} close={closeDialog} select={select} resetAll={resetAll}/>
        : dialog === 'Blank' ? <BlankForm model={model} finish={blank => { model.load(blank); closeDialog(); showWork(); redraw(); }}/>
        : <><Shortcuts capabilities={caps}/><Guide model={model}/><p><Credits entry={entry}/></p></>}
    </Modal>}
  </>;
}

function WorkshopHost(props) {
  const [generation, setGeneration] = useState(0);
  const id = props.entry.id;
  const [saved, setSaved] = useState(null);
  useEffect(() => {
    let active = true;
    loadSnapshot(id).then(value => { if (active) setSaved(value); });
    return () => { active = false; };
  }, [id, generation]);
  function restart() {
    setSaved(null);
    setGeneration(n => n + 1);
  }
  if (!saved) return <>{back}<span role="status">Restoring work…</span></>;
  if (saved.error) return <>{back}<p role="alert">{saved.error}</p>
    <button onClick={restart}>Retry</button>
    <button onClick={() => {
      if (window.confirm('Discard this machine’s saved work?')) { clearSession(id); restart(); }
    }}>Discard saved work</button></>;
  return <Workshop key={generation} {...props} saved={saved} restart={restart}/>;
}

// Resolve the requested machine before touching the DOM. Navigation may have
// changed while that module was in flight, so the caller owns the mount.
export async function prepareWorkshop(id) {
  const entry = machines.find(machine => machine.id === id);
  const workshop = entry && await workshops.get(id)?.();
  return () => {
    const host = document.getElementById('workshop');
    if (entry) host.dataset.machine = id;
    const root = createRoot(host);
    root.render(!entry ? <div className="topbar">{back}Machine unavailable</div>
      : workshop ? <>
          {workshop.styles && <style>{workshop.styles}</style>}
          <WorkshopHost entry={entry} workshop={workshop}/>
        </> : <Inspection entry={entry}/>);
    return () => {
      root.unmount();
      delete host.dataset.machine;
    };
  };
}
