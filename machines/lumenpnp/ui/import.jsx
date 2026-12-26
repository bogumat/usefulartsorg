import { useRef, useState } from 'react';
import { importRows, maxFileSize, parsePlacements } from '../simulation/import.js';
import { FeederMap } from './feeder-map.jsx';

// Two resistor values and two ceramic capacitor values use separate reels.
const example = `Ref,Val,Package,PosX,PosY,Rot,Side
U1,NE555,SOIC-8_3.9x4.9mm_P1.27mm,95,80,90,top
C1,1uF,C_0805_2012Metric,102,80,90,top
Q1,AO3400A,SOT-23,80,80,180,top
D1,B5819W,D_SOD-123,110,80,90,top
LED1,Amber,LED_0805_2012Metric,68,96,0,top
R1,330R,R_0603_1608Metric,80,96,0,top
LED2,Amber,LED_0805_2012Metric,122,96,180,top
R2,330R,R_0603_1608Metric,110,96,180,top
LED3,Amber,LED_0805_2012Metric,68,64,0,top
R3,330R,R_0603_1608Metric,80,64,0,top
R4,10k,R_0603_1608Metric,110,64,180,top
C2,100nF,C_0805_2012Metric,122,64,90,top
`;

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
    setError('');
    setBusy(true);
    try {
      if (file.size > maxFileSize) throw Error('Choose a CSV up to 64 KiB.');
      setDraft({ name: file.name, rows: parsePlacements(await file.text()) });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  function edit() {
    setError('');
    setDraft({ name: model.imported.name, rows: importRows(model.imported), editing: true });
  }
  function load(job) {
    if (draft.editing) model.remapImport(job);
    else model.loadImport(job);
    setDraft(null);
    select(draft.editing ? 'Feeders' : 'PCB');
    redraw();
  }

  return <div className="pnp-import">
    <input hidden ref={picker} type="file" accept=".csv,text/csv" aria-label="Placement CSV"
      disabled={disabled} onChange={read}/>
    <div className="row">
      <button disabled={disabled} onClick={() => picker.current.click()}
        title="KiCad placement CSV · top side · millimetres">Upload CSV</button>
      <a href={'data:text/csv;charset=utf-8,' + encodeURIComponent(example)} download="lumenpnp-sample.csv">Example CSV ↓</a>
      <small>Top · mm</small>
    </div>
    {model.boardId === 'custom' && <button disabled={disabled} onClick={edit}>
      {model.canRemap ? 'Edit feeder assignments' : 'View feeder assignments'}
    </button>}
    {error && <span role="alert">{error}</span>}
    {draft && <FeederMap {...draft} close={() => setDraft(null)} load={load}
      readOnly={!!draft.editing && !model.canRemap} replacing={!!model.imported && !draft.editing}/>}
  </div>;
}
