import { ControlSection } from '../../../engine/ui/control-section.jsx';
import { boardZ, height } from '../simulation/layout.js';
import { downHeight, fieldAt } from '../simulation/vision.js';
import { endInspection, inspectSite, practiceDefects, rework, scanBoard } from '../simulation/inspection.js';

const verdict = result => !result ? 'Unchecked' : result.issue || 'Pass';
const signed = n => (n > .005 ? '+' : '') + n.toFixed(2);

export function InspectionTarget({ model }) {
  const { travel, repair, results, index, sites } = model.inspection;
  const { ref, target, lane, kind } = sites[index];
  const result = results[index];
  const scale = 100 / fieldAt(downHeight - height(boardZ + lane.height), model.downZoom);
  const w = lane.length * scale, h = lane.depth * scale;
  return <div className="pnp-scope pnp-inspection-lens" data-issue={!!result?.issue}>
    {!travel && <svg viewBox="-50 -50 100 100" fill="none" aria-hidden="true">
      <g transform={'rotate(' + -target.angle + ')'}>
        <rect x={-w / 2} y={-h / 2} width={w} height={h} stroke="currentColor" strokeWidth=".36" strokeDasharray="1.25 .6"/>
        {kind === 'led' && <path transform={'translate(' + -w / 2 + ' 0)'} d="M-1 0 -4 -1.5 -4 1.5Z" fill="currentColor"/>}
      </g>
    </svg>}
    <span className="pnp-footprint">{ref} · {travel ? 'Moving' : repair ? 'Reworking' : verdict(result)}</span>
  </div>;
}

export function Inspection({ model, select, redraw, view }) {
  const run = model.inspection;
  const { sites, index, results, travel, repair, scanning, training, repaired } = run;
  const { ref, lane, kind } = sites[index];
  const result = results[index];
  const checked = results.filter(Boolean).length;
  const issues = results.filter(r => r?.issue).length;
  function viewSite(i) {
    inspectSite(model, i);
    select('Down camera');
    redraw();
  }
  return <>
    <ControlSection title="Inspection" readout={<small>{checked} / {sites.length} checked</small>}>
      <div className="pnp-inspection">
        <div className="row">
          <button aria-pressed={training} disabled={!!repair || scanning}
            onClick={() => { practiceDefects(model); select('Down camera'); redraw(); }}>
            Practice defects
          </button>
          {view !== 'Down camera' && <button onClick={() => select('Down camera')}>Show lens</button>}
        </div>
        <p>{training ? 'Training parts and repairs last until you finish this inspection.'
          : 'Compare each part with the dashed outline. Turn on practice defects to try rework.'}</p>
        <div className="pnp-verdict" data-issue={!!result?.issue}>
          <b>{ref} · {lane.label}</b>
          <output aria-label="Inspection result">{travel ? 'Moving to site' : repair ? 'Reworking' :
            repaired.has(index) ? 'Reworked · Pass' : verdict(result)}</output>
          {result?.x != null && !travel && !repair &&
            <span>X {signed(result.x)} · Y {signed(result.y)} mm · {result.angle.toFixed(1)}°</span>}
          {kind === 'led' && <small>The triangle marks the expected end stripe.</small>}
          {result?.issue && !travel && !repair &&
            <button className="primary" onClick={() => { rework(model); select('Down camera'); redraw(); }}>
              Rework {ref}
            </button>}
        </div>
        <div className="row pnp-scan-jog">
          <button disabled={!!repair || !index} onClick={() => viewSite(index - 1)}>Previous</button>
          <button disabled={!!repair || index === sites.length - 1} onClick={() => viewSite(index + 1)}>Next part</button>
        </div>
      </div>
    </ControlSection>
    <ControlSection title="Results" readout={<small>{checked - issues} pass · {issues} flagged</small>}>
      <div className="pnp-results">
        {sites.map((site, i) => <button key={site.ref} disabled={!!repair} aria-pressed={i === index}
          data-result={results[i]?.issue ? 'issue' : results[i] ? 'pass' : ''}
          aria-label={'Inspect ' + site.ref + ' · ' + verdict(results[i])}
          title={site.ref + ' · ' + verdict(results[i])} onClick={() => viewSite(i)}>{site.ref}</button>)}
      </div>
    </ControlSection>
  </>;
}

export function InspectionRun({ model, select, redraw }) {
  const { results, index, scanning, repair } = model.inspection;
  const next = results.findIndex((r, i) => i > index && r?.issue);
  const issue = next >= 0 ? next : results.findIndex(r => r?.issue);
  function act(change, view) {
    change(model);
    select(view);
    redraw();
  }
  return <div className="row pnp-scan-run">
    <button className="primary" disabled={!!repair} onClick={() => act(scanBoard, 'Down camera')}>
      {scanning ? 'Pause scan' : !results.includes(null) ? 'Scan again' : 'Scan all'}
    </button>
    <button disabled={!!repair || issue < 0} onClick={() => act(m => inspectSite(m, issue), 'Down camera')}>Next issue</button>
    <button onClick={() => act(endInspection, 'PCB')}>Finish</button>
  </div>;
}
