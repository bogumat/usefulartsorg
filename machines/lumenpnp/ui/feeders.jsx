import { useState } from 'react';
import { slotName, slotNumbers } from '../simulation/slots.js';
import { hasRail, railView, rearView } from '../simulation/feeder-views.js';
import { problem } from '../simulation/recovery.js';

const views = { Feeders: 'Bank', 'Pick window': 'Pick window', Reels: 'Reels' };
export const isFeederView = name => Object.hasOwn(views, name);

export function FeederControls({ model, view, select, redraw }) {
  const pulse = model.boardId !== 'practice';
  const { lanes, placements, pockets } = model.bank;
  const index = model.pickIndex;
  const { type, ref } = placements[index];
  const lane = lanes.find(lane => lane.type === type);
  const { pitch } = lane;
  const t = model.teaching;
  const follow = view === 'Pick window', rear = rearView(model);
  const switchable = !follow && !t && hasRail(model.bank, !rear);
  const choose = name => select(follow && name !== view ? railView(name, pockets[index].rear) : name);
  const travel = t ? Math.max(0, pitch + t.travel)
    : model.feedDistance(type) - pockets[index].offset - model.reels[type].skipped * pitch;
  const disabled = model.registering || (pulse ? !model.canPick : model.locked);
  const inspect = () => {
    if (pulse) {
      const next = model.nextMove('pick');
      if (!follow && next && !!pockets[next.to.pickIndex].rear !== rear) select(railView(view, !rear));
      model.nextPick();
    } else model.selectBoard(model.mounted);
    redraw();
  };
  return <div className="pnp-feeders">
    {pulse && <div className="pnp-index" data-feeding={!!model.feeding}>
      <span>{pockets[index].rear ? 'Rear' : 'Front'} · {slotName(lane)} · {ref}</span>
      <progress aria-label="Tape advance" value={travel} max={pitch}/>
      <output aria-label="Feed travel">{travel.toFixed(1)} / {pitch} mm</output>
    </div>}
    <div className="row pnp-below">
      <div className="rocker" role="group" aria-label="Feeder views">
        {Object.entries(views).map(([name, label]) => <button key={name} aria-pressed={view === name}
          onClick={() => choose(name)}>{label}</button>)}
      </div>
      {switchable && <div className="rocker" role="group" aria-label="Feeder rail">
        <button aria-pressed={!rear} onClick={() => select(railView(view, false))}>Front</button>
        <button aria-pressed={rear} onClick={() => select(railView(view, true))}>Rear</button>
      </div>}
      {!t && <button className="primary" disabled={disabled} onClick={inspect}
        title={!pulse ? model.locked ? 'Stop Practice first' : 'Use the installed powered feeders'
          : model.running ? 'Pause the job first' : 'Watch one pick and tape advance at 1×, then pause'}>
        {pulse ? 'Next pick' : model.mounted === 'custom' ? 'Select import' : 'Select Pulse 12'}
      </button>}
    </div>
  </div>;
}

const issues = { wrong: 'Wrong reel', empty: 'Empty pocket', miss: 'Missed pickup' };

export function ReelSetup({ model, select, redraw }) {
  const { lanes, placements } = model.bank;
  const [selected, pick] = useState(placements[0].type);
  const used = lanes.filter(lane => placements.some(p => p.type === lane.type));
  const lane = used.find(l => l.type === selected) ?? used[0];
  const { type } = lane;
  const { loaded, fault } = model.reels[type];
  const active = used.filter(l => problem(model.reels, l.type));
  const change = (load, problem) => {
    if (model.setupReel(type, load, problem)) redraw();
  };
  return <details className="pnp-reels">
    <summary>Simulate a feeder fault {active.length > 0 && <span>· {active.length} flagged</span>}</summary>
    <fieldset disabled={model.locked || model.registering || model.complete}>
      <label>Slot<select aria-label="Feeder slot" value={type} onChange={e => pick(e.target.value)}>
        {used.map(l => <option key={l.type} value={l.type}>{slotNumbers(l)} · {l.label}</option>)}
      </select></label>
      <label>Loaded reel<select aria-label="Loaded reel" value={loaded} onChange={e => change(e.target.value, '')}>
        {used.map(l => <option key={l.type} value={l.type}>{slotNumbers(l)} · {l.label}</option>)}
      </select></label>
      <label>Next pick<select aria-label="Next pick" value={fault} disabled={loaded !== type} onChange={e => change(type, e.target.value)}>
        <option value="">Normal</option><option value="empty">Empty pocket</option><option value="miss">Missed pickup</option>
      </select></label>
      <div className="row"><button onClick={() => select(railView('Feeders', lane.rear))}>Inspect bank</button>
        <button disabled={!problem(model.reels, type)} onClick={() => change(type, '')}>Restore slot</button>
      </div>
    </fieldset>
    {active.map(l => <small key={l.type}>{slotName(l)} · {issues[problem(model.reels, l.type)]}
      {model.reels[l.type].loaded !== l.type && ' · Expected ' + l.label + ', loaded ' +
        lanes.find(item => item.type === model.reels[l.type].loaded).label}
    </small>)}
  </details>;
}

export function Recovery({ model, select, redraw }) {
  const { type, index, reason } = model.fault;
  const { lanes, placements } = model.bank;
  const lane = lanes.find(l => l.type === type);
  const { label, pitch } = lane;
  const loaded = lanes.find(l => l.type === model.reels[type].loaded);
  const message = reason === 'empty' ? 'Advance ' + pitch + ' mm to the next part.'
    : reason === 'miss' ? 'Lift the tip and retry the same pocket.'
      : 'Expected ' + label + '. Loaded ' + loaded.label + '.';
  return <div className="pnp-recovery">
    <p role="alert"><b>{issues[reason]} · {slotName(lane)} · {placements[index].ref}</b>{message}</p>
    <div className="row">
      <button className="primary" onClick={() => { model.recover(); select('Pick window'); redraw(); }}>
        {reason === 'wrong' ? 'Load correct reel' : reason === 'empty' ? 'Advance tape' : 'Retry pick'}
      </button>
      <button onClick={() => select('Pick window')}>Inspect</button>
      <button onClick={() => { model.endJob(); redraw(); }}>Stop</button>
    </div>
  </div>;
}
