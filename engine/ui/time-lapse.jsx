export function TimeLapse({ label, speeds, value, onChange }) {
  const readout = value === 1 ? '1× Real time' : value + '×';
  return (
    <div className="row setting time-scale">
      <label htmlFor="time-scale">Time-lapse</label>
      <input
        id="time-scale"
        type="range"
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
