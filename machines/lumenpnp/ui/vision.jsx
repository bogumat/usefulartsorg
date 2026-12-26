import { fieldAt, lensHeight, centredPart } from '../simulation/vision.js';
import { height, travelZ } from '../simulation/layout.js';
import { FeederControls, isFeederView } from './feeders.jsx';

// The reticle spans the shorter canvas dimension. Project the known
// package envelope at the height of its underside, in the lens's axes.
function Reticle({ part, zoom }) {
  const span = fieldAt(height(travelZ) - lensHeight - (part?.lane.height ?? 0), zoom);
  const scale = 100 / span;
  return <svg viewBox="-50 -50 100 100" aria-hidden="true">
    <path d="M-49 0h12 M49 0h-12 M0 -49v12 M0 49v-12 M-1.5 0h3 M0 -1.5v3" stroke="currentColor" strokeWidth=".21"/>
    {part && <rect transform={'rotate(' + part.angle + ')'}
      x={-part.lane.length * scale / 2} width={part.lane.length * scale}
      y={-part.lane.depth * scale / 2} height={part.lane.depth * scale}
      stroke="#ff5147" strokeWidth=".36" fill="none"/>}
  </svg>;
}

export function Hardware({ model, view, select, redraw, children }) {
  if (isFeederView(view)) return <FeederControls {...{ model, view, select, redraw }}/>;
  if (view === 'Vision') return <div className="row pnp-below">
    <button onClick={() => select('Up camera')}>Look through lens</button>
  </div>;
  if (view !== 'Up camera') return children;
  const part = centredPart(model);
  return <>
    <div className="pnp-scope" role="img" aria-label="Live view from the up-looking camera">
      <Reticle part={part} zoom={model.cameraZoom}/>
      <div className="pnp-feed-title">Up camera <span>· Live</span></div>
      <output aria-label="Camera target">{part
        ? 'N' + (part.tip + 1) + ' · ' + part.part.ref + ' · ' + Math.round(part.angle) + '°'
        : 'No part centred'}</output>
      {part && <div className="pnp-footprint">{part.lane.label} · {part.lane.length} × {part.lane.depth} mm</div>}
      {!part && model.canAlign && <div className="pnp-footprint">Next alignment brings a part over the lens</div>}
    </div>
    <div className="row pnp-below">
      <div className="rocker" role="group" aria-label="Lens magnification">
        {[1, 2, 4].map(zoom => <button key={zoom} aria-pressed={model.cameraZoom === zoom}
          onClick={() => { model.cameraZoom = zoom; redraw(); }}>{zoom}×</button>)}
      </div>
      <button className="primary" disabled={!model.canAlign}
        title={model.running ? 'Pause the job first' : 'Run until the next part is aligned and pause'}
        onClick={() => { model.nextAlignment(); redraw(); }}>Next alignment</button>
    </div>
  </>;
}
