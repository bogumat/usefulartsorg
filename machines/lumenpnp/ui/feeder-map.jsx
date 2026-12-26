import { useMemo, useState } from 'react';
import { drawArtwork } from '../simulation/artwork-render.js';
import { Modal } from '../../../website/components/modal.jsx';
import { assignFeeder, autoAssign, compatibleLanes, feederGroups, feederLimit, importJob } from '../simulation/import.js';
import { lanes, nozzleAngle, packages, pulseBoard, pulseFiducials } from '../simulation/pulse.js';

const nameOf = group => group.value || group.ref;
const slotFor = type => lanes.find(l => l.type === type);

// Keep showing the board while the user resolves an unknown package or
// a missing feeder. A cross marks a placement without a package yet.
function Preview({ rows, mapping, selected, focus, artwork }) {
  const image = useMemo(() => {
    if (!artwork) return;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(artwork.width * 10);
    canvas.height = Math.ceil(artwork.height * 10);
    drawArtwork(artwork, canvas);
    return canvas.toDataURL();
  }, [artwork]);
  const middle = key => {
    const coords = rows.map(p => p[key]);
    return (Math.min(...coords) + Math.max(...coords)) / 2;
  };
  const x = artwork ? pulseBoard.x - artwork.offsetX : middle('x');
  const y = artwork ? pulseBoard.y - artwork.offsetY : middle('y');
  const { width, height } = artwork ?? { width: pulseBoard.width, height: pulseBoard.depth };
  return <svg viewBox={[-width / 2, -height / 2, width, height].join(' ')} role="img" aria-label="Placement preview · top side">
    {image ? <image href={image} x={-width / 2} y={-height / 2} width={width} height={height}/> : <>
      <rect x="-44.8" y="-36.8" width="89.6" height="73.6" rx="2" className="pnp-mask"/>
      {pulseFiducials.map((p, i) => <circle key={i} cx={p.x - pulseBoard.x} cy={pulseBoard.y - p.y} r="1.15"/>)}
    </>}
    {rows.map(p => {
      const { type, kind } = mapping[p.group];
      const part = slotFor(kind);
      const slot = slotFor(type)?.slot;
      // Leave dense rows visible when there is no room for a reference.
      const showRef = !artwork && p.ref.length <= 4 && Math.abs(p.x - x) < 39 && y - p.y < 29 &&
        !rows.some(q => q !== p && Math.abs(p.x - q.x) < 10 && Math.abs(p.y - 6 - q.y) < 6);
      return <g key={p.ref} opacity={artwork && type && selected !== p.group ? .35 : 1} data-selected={selected === p.group} data-ready={!!type}
        onClick={() => focus(p.group)} transform={'translate(' + (p.x - x) + ' ' + (y - p.y) + ')'}>
        <title>{p.ref} · {nameOf(p)} · {slot ? 'Slot ' + slot : 'Unassigned'}</title>
        {part ? <rect x={-part.length / 2} y={-part.depth / 2} width={part.length} height={part.depth}
          transform={'rotate(' + -nozzleAngle(kind, p.angle) + ')'}/>
          : <path d="M-1-1 1 1M-1 1 1-1"/>}
        {showRef && <text y="7.5" textAnchor="middle">{p.ref}</text>}
        {selected === p.group && <circle r={part ? Math.hypot(part.length, part.depth) / 2 + 1 : 2}/>}
      </g>;
    })}
  </svg>;
}

function Assignment({ item, mapping, occupants, active, focus, change, readOnly }) {
  const { group, value, ref, refs, footprint, suggested, count } = item;
  const { type, kind } = mapping[group];
  const lane = slotFor(type);
  const bad = !lane || count > feederLimit(lane);
  return <div className="pnp-assignment" data-active={active} data-problem={bad} onFocus={() => focus(group)}
    onClick={() => focus(group)}>
    <button className="pnp-part" aria-pressed={active} title={footprint + ' · ' + refs.join(', ')}>
      <strong>{value || ref}</strong><small>{refs.join(' · ')}</small>
    </button>
    <span>{count}</span>
    {suggested ? <span title={footprint}>{packages[kind]}</span>
      : <select aria-label={'Package for ' + ref} value={kind} disabled={readOnly}
          onChange={e => change(group, { kind: e.target.value })}>
        <option value="">Choose…</option>
        {Object.entries(packages).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>}
    <select aria-label={'Feeder for ' + ref} disabled={readOnly || !kind} value={type}
      onChange={e => change(group, { type: e.target.value })}>
      {!type && <option value="">—</option>}
      {compatibleLanes(kind).map(l => {
        const other = occupants.get(l.type);
        return <option key={l.type} value={l.type} disabled={!lane && !!other}>
          {l.slot}{l.type === type ? '' : other ? ' · Swap with ' + nameOf(other) : ' · Free'}
        </option>;
      })}
    </select>
  </div>;
}

export function FeederMap({ name, rows, artwork, editing, replacing, readOnly, load, close }) {
  const groups = feederGroups(rows);
  const [mapping, setMapping] = useState(() => editing
    ? Object.fromEntries(rows.map(p => [p.group, { type: p.type, kind: p.kind }])) : autoAssign(groups));
  const [selected, focus] = useState(() => groups.find(g => !mapping[g.group].type)?.group ??
    groups.find(g => g.count > 1)?.group ?? groups[0].group);
  const [error, setError] = useState('');
  const current = groups.find(g => g.group === selected);
  const { kind, type } = mapping[selected];
  const lane = slotFor(type);
  const partName = current.count === 1 ? current.ref : nameOf(current) + ' × ' + current.count;
  const occupants = new Map(groups.filter(g => mapping[g.group].type).map(g => [mapping[g.group].type, g]));
  const allowed = compatibleLanes(kind);
  const missing = groups.filter(g => !mapping[g.group].type);
  const unknown = missing.find(g => !mapping[g.group].kind);

  let job, problem;
  if (unknown) problem = 'Choose a simulated package for ' + unknown.ref + ' · ' + unknown.footprint;
  else if (missing.length) {
    const [part] = missing;
    const choices = compatibleLanes(mapping[part.group].kind);
    const free = choices.find(l => !occupants.has(l.type));
    problem = free ? 'Choose slot ' + free.slot + ' for ' + part.ref + ' or use Auto-assign.'
      : 'No free ' + choices[0].width + ' mm slot for ' + part.ref + '. Split the CSV into smaller jobs.';
  } else {
    try { job = importJob(rows, mapping, name, artwork); }
    catch (e) { problem = e.message; }
  }

  function change(group, update) {
    setMapping(assignFeeder(groups, mapping, group, update));
    focus(group);
    setError('');
  }
  function apply() {
    try { load(job); }
    catch (e) { setError(e.message); }
  }
  return <Modal title={readOnly ? 'Feeder assignments' : 'Assign feeders'} close={close}>
    <div className="pnp-map-body">
      <div className="pnp-file">
        <span title={name}>{name}</span>
        <span>{rows.length} {rows.length === 1 ? 'part' : 'parts'} · {occupants.size} / {lanes.length} slots</span>
        {!readOnly && <button onClick={() => { setMapping(autoAssign(groups, mapping)); setError(''); }}>
          Auto-assign
        </button>}
      </div>
      <div className="pnp-layout">
        <div className="pnp-list">
          <div className="pnp-assignment pnp-columns"><span>Part / refs</span><span>Qty</span><span>Package</span><span>Slot</span></div>
          {groups.map(item => <Assignment key={item.group} active={selected === item.group}
            {...{ item, mapping, occupants, focus, change, readOnly }}/>)}
        </div>
        <div className="pnp-layout-detail">
          <div className="pnp-diagram">
            <Preview {...{ rows, mapping, selected, focus, artwork }}/>
            <small>{artwork ? 'Gerbers · ' + +artwork.width.toFixed(2) + ' × ' + +artwork.height.toFixed(2) + ' mm'
              : '90 × 74 mm · Top'}</small>
          </div>
          <div className="pnp-selected">
            <strong>{nameOf(current)} · {current.refs.join(', ')}</strong>
            <span>{current.footprint}</span>
            {lane ? <span>Slot {lane.slot} · {lane.width} mm tape · {lane.pitch} mm pitch</span>
              : <span>Unassigned</span>}
            {artwork && <span className="pnp-layers">{artwork.layers.join(' · ')}
              {artwork.fallback && ' · Fixture fiducials'}</span>}
          </div>
        </div>
      </div>
      <div className="pnp-rail-caption" aria-live="polite">
        {readOnly ? 'Front rail' : !kind ? 'Choose a package to see compatible slots.'
          : allowed.length === 1 ? partName + ' needs 12 mm tape. Only slot 21 fits.'
          : 'Choose a slot for ' + partName + '. Selecting a used slot swaps the reels.'}
      </div>
      <div className="pnp-rail" role="group" aria-label="Front feeder rail">
        {lanes.map(l => {
          const other = occupants.get(l.type);
          const label = other ? nameOf(other) : 'Free';
          return <button key={l.type} disabled={readOnly || !allowed.includes(l) || (!lane && !!other)}
            aria-pressed={type === l.type} aria-label={'Slot ' + l.slot + ' · ' + label}
            title={label + ' · ' + l.width + ' mm tape'} onClick={() => change(selected, { type: l.type })}>
            <b>{l.slot}</b><span>{label}</span>
          </button>;
        })}
      </div>
    </div>
    <div className="pnp-map-action">
      {problem || error ? <span role="alert">{problem || error}</span>
        : <span>{readOnly ? 'Assignments are fixed once assembly starts.'
          : editing ? 'Saving keeps registration and clears simulated faults.'
          : replacing ? 'Loading replaces the previous import and its history.' : 'All parts assigned'}</span>}
      <button onClick={close}>{readOnly ? 'Done' : 'Cancel'}</button>
      {!readOnly && <button className="primary" disabled={!job} onClick={apply}>
        {editing ? 'Save assignments' : 'Load board'}
      </button>}
    </div>
  </Modal>;
}
