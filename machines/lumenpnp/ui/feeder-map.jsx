import { useEffect, useMemo, useRef, useState } from 'react';
import { drawArtwork } from '../simulation/artwork-render.js';
import { Modal } from '../../../website/components/modal.jsx';
import { assignFeeder, autoAssign, compatibleLanes, feederGroups, slotTypes } from '../simulation/assignments.js';
import { importJob } from '../simulation/import.js';
import { nozzleAngle, packages, profileFor } from '../simulation/packages.js';
import { pulseBoard, pulseFiducials } from '../simulation/pulse.js';
import { slotFor, slots } from '../simulation/slots.js';

const nameOf = group => group.value || group.ref;
const slotLabel = types => types.map(type => slotFor(type).slot).join('–');
const rails = [
  { name: 'Front', positions: slots.filter(s => !s.rear) },
  { name: 'Rear', positions: slots.filter(s => s.rear) },
];
// Show the rails as seen from the operator's side. Keep menus in numeric order.
const physicalRails = [rails[1], rails[0]].map(rail => ({
  ...rail, positions: rail.positions.slice().sort((a, b) => a.x - b.x),
}));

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
      const part = profileFor(kind);
      const slot = slotLabel(slotTypes(type, kind));
      // Leave dense rows visible when there is no room for a reference.
      const showRef = !artwork && p.ref.length <= 4 && Math.abs(p.x - x) < 39 && y - p.y < 29 &&
        !rows.some(q => q !== p && Math.abs(p.x - q.x) < 10 && Math.abs(p.y - 6 - q.y) < 6);
      return <g key={p.ref} opacity={artwork && type && selected !== p.group ? .35 : 1} data-selected={selected === p.group} data-ready={!!type}
        onClick={() => focus(p.group)} transform={'translate(' + (p.x - x) + ' ' + (y - p.y) + ')'}>
        <title>{p.ref + ' · ' + nameOf(p) + ' · ' + (slot ? 'Slot ' + slot : 'Unassigned')}</title>
        {part ? <rect x={-part.length / 2} y={-part.depth / 2} width={part.length} height={part.depth}
          transform={'rotate(' + -nozzleAngle(kind, p.angle) + ')'}/>
          : <path d="M-1-1 1 1M-1 1 1-1"/>}
        {showRef && <text y="7.5" textAnchor="middle">{p.ref}</text>}
        {selected === p.group && <circle r={part ? Math.hypot(part.length, part.depth) / 2 + 1 : 2}/>}
      </g>;
    })}
  </svg>;
}

function Assignment({ item, mapping, choice, active, focus, change, readOnly, placed }) {
  const { group, value, ref, refs, footprint, suggested, count } = item;
  const { type, kind } = mapping[group];
  return <div className="pnp-assignment" data-active={active} data-problem={!type} onFocus={() => focus(group)}
    onClick={() => focus(group)}>
    <button className="pnp-part" aria-pressed={active} title={footprint + ' · ' + refs.join(', ')}>
      <strong>{value || ref}</strong><small>{refs.join(' · ')}</small>
    </button>
    <span>{count}</span>
    {suggested ? <span title={footprint}>{packages[kind]}</span>
      : <select aria-label={'Package for ' + ref} value={kind} disabled={readOnly || placed}
          title={placed ? 'This package is already on the board' : footprint}
          onChange={e => change(group, { kind: e.target.value })}>
        <option value="">Choose…</option>
        {Object.entries(packages).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>}
    <select aria-label={'Feeder for ' + ref} disabled={readOnly || !kind} value={type}
      onChange={e => change(group, { type: e.target.value })}>
      {!type && <option value="">—</option>}
      {kind && rails.map(({ name, positions }) => <optgroup key={name} label={name + ' rail'}>
        {positions.map(slot => {
          const { number, other, blocked } = choice(group, slot.type);
          if (!number) return null;
          return <option key={slot.type} value={slot.type} disabled={blocked}>
            {number}{slot.type === type ? '' : blocked ? ' · Blocked' : other ? ' · Swap with ' + nameOf(other) : ' · Free'}
          </option>;
        })}
      </optgroup>)}
    </select>
  </div>;
}

function Rails({ current, mapping, occupants, choice, change, focus, readOnly }) {
  const [hint, setHint] = useState('');
  const { kind } = mapping[current.group];
  const part = current.count === 1 ? current.ref : nameOf(current) + ' × ' + current.count;
  const instruction = readOnly ? 'Select a feeder to see its placements.'
    : !kind ? 'Choose a package before installing this feeder.'
    : profileFor(kind).width === 16 ? 'Choose the lower number of two adjacent slots for ' + part + '.'
    : 'Choose a slot for ' + part + '. Occupied slots swap feeders.';
  return <>
    <div className="pnp-rail-caption">
      <span>{hint || instruction}</span>
      <small>Installed</small><small>Selected</small>
    </div>
    <div className="pnp-rails">
      {physicalRails.map(({ name, positions }) => <div key={name} className="pnp-rail" role="group" aria-label={name + ' feeder rail'}>
        <div>{name} <small>{positions.filter(s => occupants.has(s.type)).length}/{positions.length}</small></div>
        {positions.map(slot => {
          const owner = occupants.get(slot.type);
          const label = owner ? nameOf(owner) : 'Free';
          const { number, other, blocked } = choice(current.group, slot.type);
          const description = name + ' slot ' + slot.slot + ' · ' + label +
            (owner ? ' · ' + profileFor(mapping[owner.group].kind).width + ' mm tape' : '');
          const action = readOnly || !kind || slot.type === mapping[current.group].type ? description
            : blocked ? description + ' · Blocked'
            : name + ' ' + number + (other ? ' · Swap with ' + nameOf(other) : ' · Move ' + part);
          return <button key={slot.type} aria-pressed={owner === current} data-installed={!!owner}
            disabled={readOnly ? !owner : blocked} aria-label={'Slot ' + slot.slot + ' · ' + label}
            title={action} onMouseEnter={() => setHint(action)} onMouseLeave={() => setHint('')}
            onFocus={() => setHint(action)} onBlur={() => setHint('')}
            onClick={() => {
              if (readOnly) focus(owner.group);
              else change(current.group, { type: slot.type });
              setHint('');
            }}>{slot.slot}</button>;
        })}
      </div>)}
    </div>
  </>;
}

export function FeederMap({ name, rows, artwork, editing, replacing, readOnly, placed = 0, load, close }) {
  const groups = useMemo(() => feederGroups(rows), [rows]);
  const placedGroups = new Set(rows.slice(0, placed).map(p => p.group));
  const [mapping, setMapping] = useState(() => editing
    ? Object.fromEntries(rows.map(p => [p.group, { type: p.type, kind: p.kind }])) : autoAssign(groups));
  const [selected, focus] = useState(() => groups.find(g => !mapping[g.group].type)?.group ??
    groups.find(g => g.count > 1)?.group ?? groups[0].group);
  const [error, setError] = useState('');
  const list = useRef(null);
  useEffect(() => {
    list.current?.querySelector('[data-active=true]')?.scrollIntoView({ block: 'nearest' });
  }, [selected]);
  // Avoid creating a 50-option menu for every group in an oversized file.
  if (groups.length > slots.length) return <Modal title="Too many feeders" close={close}>
    <div className="pnp-map-body" role="alert">
      This board needs {groups.length} feeders, one per value and footprint.
      Split the placements into files with at most {slots.length} groups each.
    </div>
    <div className="pnp-map-action"><button onClick={close}>Cancel</button></div>
  </Modal>;
  const current = groups.find(g => g.group === selected);
  const { kind, type } = mapping[selected];
  const slot = slotFor(type), feeder = profileFor(kind);
  const occupants = new Map();
  for (const item of groups) {
    const entry = mapping[item.group];
    for (const key of slotTypes(entry.type, entry.kind)) occupants.set(key, item);
  }
  // A start can be free while its second slot is occupied. Use the same
  // swap rules for the rail buttons and every row's slot menu.
  function choice(group, target) {
    const entry = mapping[group];
    const keys = slotTypes(target, entry.kind);
    const other = keys.map(key => occupants.get(key)).find(g => g && g.group !== group);
    const wide = keys.length > 1 || other && profileFor(mapping[other.group].kind).width > 12;
    const blocked = !keys.length || !!other && (!entry.type ||
      wide && assignFeeder(groups, mapping, group, { type: target }) === mapping);
    return { number: slotLabel(keys), other, blocked };
  }
  const missing = groups.filter(g => !mapping[g.group].type);
  const unknown = missing.find(g => !mapping[g.group].kind);
  const installed = groups.length - missing.length;

  let job, problem;
  if (unknown) problem = 'Choose a simulated package for ' + unknown.ref + ' · ' + unknown.footprint;
  else if (missing.length) {
    const [part] = missing;
    const free = compatibleLanes(mapping[part.group].kind).map(l => choice(part.group, l.type)).find(c => !c.blocked);
    const extra = groups.filter(g => profileFor(mapping[g.group].kind).width === 16).length;
    problem = free ? 'Choose ' + free.number + ' for ' + part.ref + ' or use Auto-assign.'
      : groups.length + extra > slots.length ? 'This board needs ' + (groups.length + extra) + ' slots. Only 50 are available.'
      : extra > 24 ? 'Each rail fits up to 12 feeders with 16 mm tape.'
      : 'No room for ' + part.ref + '. Use Auto-assign to make space.';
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
    try { load(job, slot); }
    catch (e) { setError(e.message); }
  }
  return <Modal title={readOnly ? 'Feeder assignments' : 'Assign feeders'} close={close}>
    <div className="pnp-map-body">
      <div className="pnp-file">
        <span title={name}>{name}</span>
        <span>{rows.length} {rows.length === 1 ? 'part' : 'parts'} · {installed} {installed === 1 ? 'feeder' : 'feeders'} · {occupants.size} / {slots.length} slots</span>
        {!readOnly && <button onClick={() => { setMapping(autoAssign(groups, mapping)); setError(''); }}>
          Auto-assign
        </button>}
      </div>
      <div className="pnp-layout">
        <div className="pnp-list" ref={list}>
          <div className="pnp-assignment pnp-columns"><span>Part / refs</span><span>Qty</span><span>Package</span><span>Slot</span></div>
          {groups.map(item => <Assignment key={item.group} active={selected === item.group} placed={placedGroups.has(item.group)}
            {...{ item, mapping, choice, focus, change, readOnly }}/>)}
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
            {slot ? <span>{slot.rear ? 'Rear' : 'Front'} {feeder.width === 16 ? 'slots' : 'slot'} {slotLabel(slotTypes(type, kind))} · {feeder.width} mm tape · {feeder.pitch} mm pitch</span>
              : <span>Unassigned</span>}
            {artwork && <span className="pnp-layers">{artwork.layers.join(' · ')}
              {artwork.fallback && ' · Fixture fiducials'}</span>}
          </div>
        </div>
      </div>
      <Rails {...{ current, mapping, occupants, choice, change, focus, readOnly }}/>
    </div>
    <div className="pnp-map-action">
      {problem || error ? <span role="alert">{problem || error}</span>
        : <span>{readOnly ? 'Choose New board to edit feeder assignments.'
          : editing ? 'Saving keeps registration and resets pickups and faults.'
          : replacing ? 'Loading replaces the previous import and its history.' : 'All parts assigned'}</span>}
      <button onClick={close}>{readOnly ? 'Done' : 'Cancel'}</button>
      {!readOnly && <button className="primary" disabled={!job} onClick={apply}>
        {editing ? 'Save assignments' : 'Load board'}
      </button>}
    </div>
  </Modal>;
}
