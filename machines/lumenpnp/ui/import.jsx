import { useRef, useState } from 'react';
import { railView } from '../simulation/feeder-views.js';
import { importRows } from '../simulation/import.js';
import { checkFile, readBoardFile } from '../simulation/board-file.js';
import pulseProject from '../hardware/pulse-12/archive.json?zip';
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
      checkFile(file.name, file.size);
      setDraft(readBoardFile(new Uint8Array(await file.arrayBuffer()), file.name));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  function edit() {
    setError('');
    const job = model.feederJob;
    setDraft({ name: job.name, rows: importRows(job), artwork: job.artwork, editing: true, placed: model.placed });
  }
  function load(job, slot) {
    if (draft.editing) model.remapImport(job);
    else model.loadImport(job);
    setDraft(null);
    select(draft.editing ? railView('Feeders', slot.rear) : 'PCB');
    redraw();
  }

  return <div className="pnp-import">
    <input hidden ref={picker} type="file" accept=".csv,.zip,text/csv,application/zip" aria-label="Placement CSV or board ZIP"
      disabled={disabled} onChange={read}/>
    <div className="row">
      <button disabled={disabled} onClick={() => picker.current.click()}
        title="Top-side placements in mm, alone or zipped with Gerber artwork">Upload CSV or ZIP</button>
      <span className="pnp-examples">
        Examples
        <a aria-label="Example CSV" href={'data:text/csv;charset=utf-8,' + encodeURIComponent(example)}
          download="lumenpnp-sample.csv" title="12 example placements">CSV ↓</a>
        <a aria-label="Example ZIP" href={new URL(pulseProject, import.meta.url).href} download="pulse-12.zip"
          title="Pulse 12 with placements, Gerbers and drill file">ZIP ↓</a>
      </span>
    </div>
    {model.boardId !== 'practice' && <button disabled={disabled} onClick={edit}>
      {model.canRemap ? 'Edit feeder assignments' : 'View feeder assignments'}
    </button>}
    {error && <span role="alert">{error}</span>}
    {draft && <FeederMap {...draft} close={() => setDraft(null)} load={load}
      readOnly={!!draft.editing && !model.canRemap} replacing={!!model.imported && !draft.editing}/>}
  </div>;
}
