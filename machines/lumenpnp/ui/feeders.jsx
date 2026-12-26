import { lanes, pulsePlacements, pulsePockets } from '../simulation/pulse.js';

const views = { Feeders: 'Bank', 'Pick window': 'Pick window', Reels: 'Reels' };
export const isFeederView = name => Object.hasOwn(views, name);

export function FeederControls({ model, view, select, redraw }) {
  const pulse = model.boardId === 'pulse';
  const index = model.pickIndex;
  const { type, ref } = pulsePlacements[index];
  const { slot, pitch } = lanes.find(lane => lane.type === type);
  const travel = model.feedDistance(type) - pulsePockets[index].offset;
  const disabled = pulse ? !model.canPick : model.locked;
  const inspect = () => {
    if (pulse) model.nextPick();
    else model.selectBoard('pulse');
    redraw();
  };
  return <div className="pnp-feeders">
    {pulse && <div className="pnp-index" data-feeding={!!model.feeding}>
      <span>Slot {slot} · {ref}</span>
      <progress aria-label="Tape advance" value={travel} max={pitch}/>
      <output aria-label="Feed travel">{travel.toFixed(1)} / {pitch} mm</output>
    </div>}
    <div className="row pnp-below">
      <div className="rocker" role="group" aria-label="Feeder views">
        {Object.entries(views).map(([name, label]) => <button key={name} aria-pressed={view === name}
          onClick={() => select(name)}>{label}</button>)}
      </div>
      <button className="primary" disabled={disabled} onClick={inspect}
        title={!pulse ? model.locked ? 'Stop Practice first' : 'Use the eight powered feeders'
          : model.running ? 'Pause the job first' : 'Watch one pick and tape advance at 1×, then pause'}>
        {pulse ? 'Next pick' : 'Select Pulse 12'}
      </button>
    </div>
  </div>;
}
