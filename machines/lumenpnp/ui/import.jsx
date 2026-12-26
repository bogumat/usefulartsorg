import { useRef, useState } from 'react';
import { importJob, maxFileSize, parsePlacements } from '../simulation/import.js';
import { lanes, packageType, pulseBoard, pulseFiducials } from '../simulation/pulse.js';

const packages = {
  resistor: 'R 0603', led: 'LED 0805', capacitor: 'C 0805', transistor: 'SOT-23', diode: 'SOD-123', ic: 'SOIC-8',
};

const example = `Ref,Val,Package,PosX,PosY,Rot,Side
U1,Driver,SOIC-8_3.9x4.9mm_P1.27mm,95,80,90,top
C1,100n,C_0805_2012Metric,102,80,90,top
Q1,FET,SOT-23,88,80,180,top
D1,Schottky,D_SOD-123,109,80,90,top
LED1,Amber,LED_0805_2012Metric,82,88,0,top
R1,330,R_0603_1608Metric,82,72,0,top
LED2,Amber,LED_0805_2012Metric,115,88,180,top
R2,330,R_0603_1608Metric,115,72,180,top
`;

function Preview({ job }) {
  const { x, y, width, depth } = pulseBoard;
  return <svg className="pnp-preview" viewBox={[-width / 2, -depth / 2, width, depth].join(' ')}
    role="img" aria-label="CSV layout on the 90 by 74 mm board">
    {pulseFiducials.map((p, i) => <circle key={i} cx={p.x - x} cy={y - p.y} r="1.7"/>)}
    {job.placements.map(p => {
      const lane = lanes.find(l => l.type === p.type);
      return <g key={p.ref} transform={'translate(' + (p.x - x) + ' ' + (y - p.y) + ') rotate(' + -p.angle + ')'}>
        <title>{p.ref} · {p.value} · Slot {lane.slot}</title>
        <rect x={-lane.length / 2} y={-lane.depth / 2} width={lane.length} height={lane.depth}/>
      </g>;
    })}
  </svg>;
}

export function ImportJob({ model, redraw, select }) {
  const picker = useRef(null);
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const disabled = model.locked || model.registering || busy;
  async function read(event) {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    setDraft(null);
    setError('');
    setBusy(true);
    try {
      if (file.size > maxFileSize) throw Error('Choose a CSV up to 64 KiB.');
      const rows = parsePlacements(await file.text());
      const groups = new Map();
      for (const row of rows) {
        if (!groups.has(row.group)) groups.set(row.group, { ...row, count: 0 });
        groups.get(row.group).count++;
      }
      setDraft({ name: file.name, rows, groups: [...groups.values()], mapping: {} });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  let job, problem;
  if (draft) {
    try { job = importJob(draft.rows, draft.mapping, draft.name); }
    catch (e) { problem = e.message; }
  }
  function load() {
    if (!job || disabled) return;
    try {
      model.loadImport(job);
      setDraft(null);
      setError('');
      select('PCB');
      redraw();
    } catch (e) {
      setError(e.message);
    }
  }
  return <div className="pnp-import">
    <input hidden ref={picker} type="file" accept=".csv,.pos,text/csv" aria-label="Placement CSV"
      disabled={disabled} onChange={read}/>
    <div className="row">
      <button disabled={disabled} onClick={() => picker.current.click()}
        title="KiCad placement CSV · top side · millimetres">Upload CSV</button>
      <a href={'data:text/csv;charset=utf-8,' + encodeURIComponent(example)} download="lumenpnp-sample.csv">Example CSV ↓</a>
      <small>Top · mm</small>
    </div>
    {draft && <>
      <div className="pnp-import-title"><span>{draft.name}</span><small>{draft.rows.length} {draft.rows.length === 1 ? 'part' : 'parts'}</small></div>
      {job && <Preview job={job}/>}
      {draft.groups.map(({ ref, value, footprint, count, group, suggested }) =>
        <label key={group}>
          <span>{count} × {value || ref}<small title={footprint}>{footprint}</small></span>
          <select aria-label={'Feeder for ' + ref} disabled={disabled} value={draft.mapping[group] ?? suggested}
            onChange={e => {
              setError('');
              setDraft({ ...draft, mapping: { ...draft.mapping, [group]: e.target.value } });
            }}>
            <option value="">Choose slot</option>
            {lanes.map(lane => <option key={lane.type} value={lane.type}>{lane.slot} · {packages[packageType(lane.type)]}</option>)}
          </select>
        </label>)}
      {draft.groups.some(g => !g.suggested) && <small>Choose a substitute feeder for each unknown package.</small>}
      {job && <small>Centred on 90 × 74 mm. {model.imported && 'Loading replaces your previous CSV job.'}</small>}
    </>}
    {(error || problem) && <span role="alert">{error || problem}</span>}
    {(draft || error) && <div className="row">
      {draft && <button className="primary" disabled={!job || disabled} onClick={load}>Load board</button>}
      <button onClick={() => { setDraft(null); setError(''); }}>Cancel</button>
    </div>}
  </div>;
}
