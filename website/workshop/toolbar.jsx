import { PartsButton } from '../../engine/ui/parts-button.jsx';
import { useState } from 'react';
import { TimeLapse } from '../../engine/ui/time-lapse.jsx';

export function Camera({ model, view, select, highlights, toggleHighlights, zoom, paused, redraw }) {
  const caps = model?.spec.capabilities;
  const config = caps?.configuration;
  const views = caps && [
    { name: caps.workView, label: 'Work', title: 'Focus on the work area (C)' },
    ...(caps.views ?? []).map(v => typeof v === 'string' ? { name: v } : v),
    caps.bench && { name: 'Bench', title: 'View the bench and loose parts (B)' },
  ].filter(v => v?.name && (!v.when || v.when(model)));
  function changeConfiguration() {
    const next = config.toggle(model, view);
    if (next) select(next);
    redraw();
  }
  const reason = paused ? 'Resume the simulation first' : config?.reason?.(model);
  return <div className="viewbar">
    {views?.length > 0 && <div className="preset-group" role="group" aria-label="Views">
      {views.map(({ name, label, title, exit, movesHardware }) => {
        const locked = paused && movesHardware;
        return <button key={name} aria-pressed={view === name} disabled={locked}
          title={locked ? 'Resume to move the gauge' : title}
          onClick={() => select(view === name ? exit ?? 'Fit' : name)}>{label || name}</button>;
      })}
    </div>}
    {config && <div className="configuration" role="group" aria-label="Configuration">
      <button aria-pressed={config.active(model)} disabled={!!reason} title={reason || config.title}
        onClick={changeConfiguration}>{config.label}</button>
    </div>}
    <div className="display-group" role="group" aria-label="Display options">
      {model && view !== 'Camera' && <button onClick={toggleHighlights}
        aria-pressed={highlights} title="Highlight controls (H)">Highlights</button>}
      <div className="zoom">
        <button aria-label="Zoom out" onClick={() => zoom(.8)}>−</button>
        <button aria-label="Fit machine" title="Fit machine (F)" onClick={() => select('Fit')}>
          <svg width="17" height="17" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="2" fill="none"><path d="M7 2H2v5M13 2h5v5M18 13v5h-5M7 18H2v-5"/></svg>
        </button>
        <button aria-label="Zoom in" onClick={() => zoom(1.25)}>+</button>
      </div>
    </div>
  </div>;
}

export function Utilities({ audio, clock, ready, part, status, paused, togglePause, openDialog, refresh }) {
  const label = paused ? 'Resume simulation' : 'Pause simulation';
  return <div className="utilities">
    <span role="status" className="machine-state" data-state={status.state} title={status.message}>{status.state}</span>
    <button className="simulation-toggle" onClick={togglePause} aria-label={label}
      title={part ? 'Return from inspection first' : label + ' (Space)'} disabled={!ready || !!part} data-paused={paused}>
      <svg width="12" height="14" viewBox="0 0 12 14" fill="currentColor" aria-hidden="true">
        <path d={paused ? 'M1 0L12 7 1 14Z' : 'M1 1h3v12H1zM8 1h3v12H8z'}/>
      </svg>
      <span>{paused ? 'Resume' : 'Pause'}</span>
    </button>
    {audio && <button onClick={() => { audio.toggle(); audio.update(clock.model, clock.paused); refresh(); }}
      aria-label="Machine sound" aria-pressed={audio.enabled} title={audio.enabled ? 'Mute machine sound' : 'Unmute machine sound'}>
      <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none">
        <path d="M3 9v6h4l5 4V5L7 9Z"/><path d={audio.enabled ? 'M16 8q4 4 0 8M19 5q7 7 0 14' : 'M16 9l6 6m0-6-6 6'}/>
      </svg>
    </button>}
    <button disabled={!!part || !ready} title={part ? 'Return from inspection first' : 'Choose what to reset'}
      onClick={() => openDialog('Reset')}>Reset</button>
    <button aria-label="Help" title="Operating instructions (?)" onClick={() => openDialog('Help')}>?</button>
  </div>;
}

export function RunPanel({ Run, controls, clock, status, disabled }) {
  const { model, redraw, onUndo, paused } = controls;
  const canUndo = model.spec.capabilities?.undo;
  const { parts } = model;
  const reason = disabled ? 'Return to the machine first' : paused ? 'Resume the simulation first' : !model.canUndo ?
    model.undoReason || 'No material change available to undo' : '';
  return <section className="run-panel" aria-label="Run">
    {controls.saveWarning && <div className="row physics-note">
      <span role="alert">{controls.saveWarning}</span>
      <button onClick={controls.checkpoint}>Retry save</button>
    </div>}
    {parts?.failed && !!parts.items.length && <div className="row physics-note">
      <span role="status" title={parts.failure?.message}>Basic physics · {parts.failure?.cause ? 'WebAssembly failed to start' : 'Engine failed to load'}</span>
      <button disabled={disabled || paused || parts.loading} title="Reload full collisions and keep your work"
        onClick={() => { parts.retryPhysics().then(redraw); redraw(); }}>
        {parts.loading ? 'Retrying…' : 'Retry physics'}
      </button>
    </div>}
    <div className="row run-heading">
      <h2>Run</h2>
      <span data-state={status.state} className="run-message">{status.message}</span>
      {paused && <PartsButton model={model} inspect={controls.inspect} disabled={disabled}/>}
      {canUndo && <button className="undo" aria-label="Undo" title={reason || 'Undo last material change (Ctrl/⌘ Z)'}
        disabled={disabled || !!reason} onClick={onUndo}>↶ Undo</button>}
    </div>
    {clock.speeds.length > 1 && <TimeLapse disabled={disabled} label="Simulation speed" speeds={clock.speeds} value={clock.speed}
      onChange={speed => { clock.speed = speed; redraw(); }}/>}
    <fieldset disabled={disabled || paused} title={paused ? 'Resume the simulation to operate the machine' : undefined}>
      <Run {...controls}/>
    </fieldset>
  </section>;
}

export function ResetOptions({ model, close, select, resetAll }) {
  const [confirm, setConfirm] = useState(false);
  const { material, resetHint, resetReason } = model.spec.capabilities ?? {};
  const machineReason = resetReason?.(model);
  const materialReason = material?.reason(model);
  function apply(command) {
    command(model);
    select('Fit');
    close();
  }
  if (confirm) return <>
    <p>Discard the setup, all workpieces, loaded files and undo history for this machine?</p>
    <div className="row reset-confirm">
      <button onClick={() => setConfirm(false)}>Cancel</button>
      <button className="primary" onClick={resetAll}>Discard and reset</button>
    </div>
  </>;
  return <div className="reset-options">
    <button disabled={!!machineReason} onClick={() => apply(m => m.reset())}>
      Reset machine<small>{machineReason || resetHint || 'Reset the machine controls.'}</small>
    </button>
    {material && <button disabled={!!materialReason} onClick={() => apply(material.reset)}>
      Reset material<small>{materialReason || material.hint}</small>
    </button>}
    <button onClick={() => setConfirm(true)}>Reset everything<small>Start again with the original machine and an empty bench.</small></button>
  </div>;
}

export function Shortcuts({ capabilities }) {
  return <>
    <p>Space pauses or resumes the simulation, including motion and heat. You can still move the camera. Job controls and physical power switches operate independently.</p>
    {!!capabilities.fileFormats?.length && <p>Job files stay in this tab. Supported formats include {capabilities.fileFormats.join(' and ')}.</p>}
    <dl className="shortcuts">
      <dt>F / Esc</dt><dd>Fit machine / leave inspection</dd>
      {capabilities.workView && <><dt>C</dt><dd>Work view</dd></>}
      {capabilities.bench && <><dt>B</dt><dd>Bench view</dd></>}
      <dt>H</dt><dd>Toggle highlights</dd>
      <dt>Tab</dt><dd>Toggle sidebar with the 3D view focused</dd>
      {capabilities.undo && <><dt>⌘ / Ctrl Z</dt><dd>Undo a supported material change</dd></>}
      <dt>?</dt><dd>Operating instructions</dd>
    </dl>
  </>;
}
