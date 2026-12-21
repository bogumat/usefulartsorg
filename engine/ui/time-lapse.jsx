import { duration } from '../simulation/duration.js';

export function RunProgress({ label, fraction, remaining, speed = 1, percent = true }) {
  return <div className="row run-progress">
    <progress aria-label={label} max={1} value={fraction}/>
    {Number.isFinite(remaining) && <small title="Time left at the current simulation speed">
      {percent && Math.floor(fraction * 100) + '% · '}{duration(remaining / speed)} left
    </small>}
  </div>;
}

export function TimeLapse({ label, speeds, value, onChange, disabled }) {
  const readout = value === 1 ? '1× Real time' : value + '×';
  return (
    <div className="row setting time-scale">
      <label htmlFor="time-scale">Time-lapse</label>
      <input
        id="time-scale"
        type="range"
        disabled={disabled}
        aria-label={label}
        min={0}
        max={speeds.length - 1}
        value={speeds.indexOf(value)}
        aria-valuetext={readout}
        onChange={event => onChange(speeds[event.target.valueAsNumber])}
      />
      <output htmlFor="time-scale">{readout}</output>
    </div>
  );
}
