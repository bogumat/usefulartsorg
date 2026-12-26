export function AlignmentSetup({ model, redraw, lens = false }) {
  if (model.manual || model.complete || (lens && model.locked)) return null;
  const label = lens ? 'Vary pickups' : 'Pickup variation';
  return <button className="pnp-variation" aria-label={label} aria-pressed={model.variation}
    disabled={model.locked} title="Offset and rotate parts in their pockets. Watch Next alignment in the up camera."
    onClick={() => { model.setVariation(!model.variation); redraw(); }}>
    {label}{!lens && <span>{model.variation ? 'On' : 'Off'}</span>}
  </button>;
}

// The underside camera looks up. Positive machine Y points down the screen,
// so both Y and rotation have the same sign as the SVG coordinates.
export function AlignmentOverlay({ part, scale, small }) {
  const { lane, angle, alignment } = part;
  const box = { x: -lane.length * scale / 2, width: lane.length * scale,
    y: -lane.depth * scale / 2, height: lane.depth * scale };
  const weight = small ? .9 : .36;
  if (!alignment) return <rect {...box} transform={'rotate(' + angle + ')'} stroke="#ff5147" strokeWidth={weight}/>;
  const { measured, target } = alignment;
  return <>
    <rect {...box} transform={'rotate(' + target + ')'} stroke="currentColor" strokeWidth={weight}/>
    <rect {...box} transform={'translate(' + measured.x * scale + ' ' + measured.y * scale + ') rotate(' + measured.angle + ')'}
      stroke="#ff8c76" strokeWidth={weight} strokeDasharray={small ? '2 1' : '1 .65'}/>
  </>;
}

function signed(value, places = 2) {
  const label = Math.abs(value).toFixed(places);
  if (Number(label) === 0) return label;
  return (value > 0 ? '+' : '−') + label;
}

function measurement({ x, y, angle }) {
  return 'X' + signed(x) + ' Y' + signed(y) + ' ' + signed(angle, 1) + '°';
}

export function AlignmentReadout({ alignment: { measured, correction, phase }, small }) {
  if (small) return <span className="pnp-align-inset" data-done={phase === 'Aligned'}>
    <b>{phase}</b>
    <span>Pickup {measurement(measured)}</span>
    <span>Shift {measurement(correction)}</span>
  </span>;
  return <div className="pnp-alignment" aria-label="Pickup alignment">
    <span>{phase}</span><span>XY mm<span> · Angle °</span></span>
    <b>Pickup</b><span>{measurement(measured)}</span>
    <b>Correction</b><span>{measurement(correction)}</span>
  </div>;
}
