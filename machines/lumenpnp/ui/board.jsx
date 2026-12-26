import { useState } from 'react';
import { ControlSection } from '../../../engine/ui/control-section.jsx';
import { boards } from '../simulation/boards.js';
import { isFeederView } from './feeders.jsx';
import pulseProject from '../hardware/pulse-12/archive.json?zip';

function PracticeSite({ x, y, angle, name }) {
  const centre = x < 0 ? -13 : 13;
  const dx = x - centre;
  return <g transform={'translate(' + (dx + centre * 1.3) + ' ' + y + ')'}>
    <rect x="-3.9" y="-1" width="7.8" height="2" rx=".36" transform={'rotate(' + angle + ')'}/>
    <text x={Math.sign(dx) * 5} y={angle ? .85 : (y > 0 ? -2.1 : 3.8)}>{name}</text>
  </g>;
}

function PulseSite({ x, y, angle, lane }) {
  const width = lane.length + 1.3, depth = lane.depth + 1;
  return <g transform={'translate(' + x + ' ' + y + ') rotate(' + -angle + ')'}>
    <rect x={-width / 2} y={-depth / 2} width={width} height={depth} rx=".35"/>
  </g>;
}

function MapView({ model, select }) {
  const { board, label, placements, lanes } = model.board;
  const mixed = model.boardId === 'pulse';
  return <button className="pnp-map" aria-label={'Inspect ' + label + ' board'} onClick={() => select('PCB')}>
    <svg viewBox={mixed ? '-45 -30 90 60' : '-33 -15 66 30'} aria-hidden="true">
      {placements.map(({ ref, x, y, angle, type }, i) => {
        const state = i < model.placed ? 'placed' : model.held.includes(i) ? 'held' : 'open';
        const point = { x: x - board.x, y: board.y - y, angle };
        return <g key={ref} data-part={state} data-lit={model.testing && model.lit(ref) || undefined}>
          <title>{ref}</title>
          {mixed ? <PulseSite {...point} lane={lanes.find(l => l.type === type)}/>
            : <PracticeSite {...point} name={ref}/>}
        </g>;
      })}
    </svg>
  </button>;
}

export function Job({ model, select, redraw, view }) {
  const [showMap, setShowMap] = useState(false);
  const choose = id => {
    if (!model.selectBoard(id)) return;
    if (['Strip', 'Practice strip'].includes(view) || isFeederView(view)) {
      if (id === 'practice') select('Strip');
      else if (!isFeederView(view)) select('Feeders');
    }
    else if (view === 'Work view') select(view);
    else if (['PCB', 'Practice PCB', 'Pulse PCB'].includes(view)) select('PCB');
    redraw();
  };
  return <ControlSection title="Job"
    readout={<small>{model.board.label} · {model.placed} / {model.board.placements.length} placed</small>}>
    <div className="row pnp-boards">
      <div className="rocker" role="group" aria-label="Board selection">
        {Object.values(boards).map(({ id, label, placements }) =>
          <button key={id} aria-label={label} aria-pressed={id === model.boardId} disabled={model.locked}
            title={model.locked ? 'Stop the job before switching boards' : 'Select ' + label}
            onClick={() => choose(id)}>
            {label} · {placements.length} parts
          </button>)}
      </div>
      <button aria-expanded={showMap} onClick={() => setShowMap(!showMap)}>Map</button>
    </div>
    <div className="pnp-steps">
      {['Locate', 'Pick', 'Align', 'Place'].map(label =>
        <span key={label} data-active={model.action === label.toLowerCase()}>
          {label === 'Pick' && model.feeding ? 'Feed' : label}
        </span>)}
    </div>
    {showMap && <>
      <MapView {...{ model, select }}/>
      <div className="row pnp-key"><span>Open</span><span>Held</span><span>Placed</span></div>
    </>}
    {model.boardId === 'pulse' && <div className="pnp-project">
      <a href={new URL(pulseProject, import.meta.url).href} download="pulse-12.zip">Download KiCad ZIP ↓</a>
      <small>5 V prototype</small>
    </div>}
  </ControlSection>;
}

export function Material({ model, select }) {
  const [showAll, setShowAll] = useState(false);
  const { placements, lanes } = model.board;
  const remaining = placements.filter((_, i) => i >= model.placed && !model.held.includes(i));
  const mixed = lanes.length > 1;
  const active = mixed ? placements[model.pickIndex].type : lanes[0].type;
  const visible = showAll ? lanes : lanes.filter(lane => lane.type === active);
  return <ControlSection title="Material" className="pnp-material"
    readout={<output aria-label={mixed ? 'Parts in feeders' : 'Parts in strip'}>{remaining.length} left</output>}
    actions={mixed ? <>
      <button aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>All {lanes.length}</button>
      <button aria-label="Inspect reels" onClick={() => select('Reels')}>Reels</button>
    </> : <button onClick={() => select('Strip')}>Inspect strip</button>}>
    <div className="pnp-inventory">
      {visible.map(({ type, label, width, slot }) => {
        const total = placements.filter(p => p.type === type).length;
        const left = remaining.filter(p => p.type === type).length;
        return <div key={type} className="row" data-active={mixed && showAll && active === type}>
          {mixed && <small title={'Feeder slot ' + slot}>{slot}</small>}
          <span>{label}</span><small>{width} mm</small>
          <output aria-label={type + ' inventory'}>{left}/{total}</output>
        </div>;
      })}
    </div>
  </ControlSection>;
}
