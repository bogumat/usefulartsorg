import { useState } from 'react';
import { ControlSection } from '../../../engine/ui/control-section.jsx';
import { slotName, slotNumbers } from '../simulation/slots.js';
import { boards } from '../simulation/boards.js';
import { isFeederView, ReelSetup } from './feeders.jsx';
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
  const { board, label, placements, lanes } = model.nominal;
  const mixed = model.boardId !== 'practice';
  return <button className="pnp-map" aria-label={'Inspect ' + label + ' board'} onClick={() => select('PCB')}>
    <svg viewBox={mixed ? '-45 -37 90 74' : '-33 -15 66 30'} aria-hidden="true">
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

function kinds(placements) {
  const count = new Set(placements.map(p => p.type)).size;
  return count === 1 ? '1 type' : count + ' types';
}

export function Job({ model, select, redraw, view }) {
  const [showMap, setShowMap] = useState(false);
  const choose = id => {
    if (!model.selectBoard(id)) return;
    if (['Strip', 'Practice strip'].includes(view) || isFeederView(view)) {
      if (id === 'practice') select('Strip');
      else select(isFeederView(view) ? view : 'Feeders');
    }
    else if (view === 'Work view') select(view);
    else if (['PCB', 'Practice PCB', 'Pulse PCB'].includes(view)) select('PCB');
    redraw();
  };
  const locked = model.locked ? 'Stop the job before switching boards'
    : model.registering ? 'Finish registration before switching boards' : '';
  return <ControlSection title="Job" className="pnp-job" tooltip={model.board.label}
    readout={<small><span>{model.board.label}</span> · {model.placed} / {model.board.placements.length} placed</small>}>
    <div className="row pnp-boards">
      <div className="rocker" role="group" aria-label="Board selection">
        {Object.values(model.imported ? model.fixtures : boards).map(({ id, label, placements }) =>
          <button key={id} aria-label={label} aria-pressed={id === model.boardId} disabled={!!locked}
            title={locked || 'Select ' + label} onClick={() => choose(id)}>
            {id === 'custom' ? <><span>{label}</span>{placements.length} {placements.length === 1 ? 'part' : 'parts'} · {kinds(placements)}</>
              : label + ' · ' + placements.length + ' parts'}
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

export function Material({ model, select, redraw }) {
  const [showAll, setShowAll] = useState(false);
  const { placements, lanes } = model.board;
  const remaining = placements.filter((_, i) => i >= model.placed && !model.held.includes(i));
  const powered = model.boardId !== 'practice';
  const used = lanes.filter(lane => placements.some(p => p.type === lane.type));
  const active = powered ? placements[model.pickIndex].type : used[0].type;
  const visible = showAll ? used : used.filter(lane => lane.type === active);
  return <ControlSection title="Material" className="pnp-material"
    readout={<output aria-label={powered ? 'Parts in feeders' : 'Parts in strip'}>{remaining.length} left</output>}
    actions={powered ? <>
      {used.length > 1 && <button aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>All {used.length}</button>}
      <button aria-label="Inspect reels" onClick={() => select('Reels')}>Reels</button>
    </> : <button onClick={() => select('Strip')}>Inspect strip</button>}>
    <div className="pnp-inventory">
      {visible.map(lane => {
        const { type, label, width } = lane;
        const total = placements.filter(p => p.type === type).length;
        const left = remaining.filter(p => p.type === type).length;
        return <div key={type} className="row" data-active={visible.length > 1 && active === type}>
          {powered && <small title={slotName(lane)}>{slotNumbers(lane)}</small>}
          <span title={label}>{label}</span><small>{width} mm</small>
          <output aria-label={model.boardId === 'custom' ? slotName(lane) + ' inventory' : type + ' inventory'}>{left}/{total}</output>
        </div>;
      })}
    </div>
    {powered && <ReelSetup key={model.board.label} {...{ model, select, redraw }}/>}
  </ControlSection>;
}
