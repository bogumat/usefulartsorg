import { useEffect, useRef, useState } from 'react';
import { EvaLevelBars } from '../evangelion/level-bars';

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
    const button = e.currentTarget;
    function repeat() {
      if (!button.isConnected || button.matches(':disabled') || button.closest('[inert]') || document.hidden) return;
      jog(true);
      timer.current = setTimeout(repeat, 75);
    }
    timer.current = setTimeout(repeat, 360);
  }
  return <button className="jog" aria-label={axis.spec.id + (direction < 0 ? ' decrease' : ' increase')}
    onPointerDown={start} onLostPointerCapture={stop} onPointerUp={stop} onPointerCancel={stop}
    onClick={e => { if (!e.detail) jog(); }}>{direction < 0 ? '−' : '+'}</button>;
}

export function NumberField({ value, label, apply, disabled = false, title, min, max, step }) {
  const [draft, setDraft] = useState(null);
  return <input className="numeric" aria-label={label} title={title} disabled={disabled}
    type={step ? 'number' : 'text'} min={min} max={max} step={step} inputMode="decimal" value={draft ?? value}
    onFocus={e => { setDraft(String(value)); e.target.select(); }}
    onChange={e => setDraft(e.target.value)}
    onBlur={e => {
      if (!e.target.matches(':disabled') && draft?.trim() && Number.isFinite(Number(draft))) {
        const n = Number(draft);
        apply(step ? Math.min(max, Math.max(min, Math.round(n / step) * step)) : n);
      }
      setDraft(null);
    }}
    onKeyDown={e => {
      if (e.key === 'Enter') e.currentTarget.blur();
      if (e.key === 'Escape') setDraft(null);
    }} />;
}

export function AxisColumn({ axis, inches, model, redraw }) {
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
