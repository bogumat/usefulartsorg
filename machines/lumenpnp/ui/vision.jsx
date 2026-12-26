import { useLayoutEffect, useRef } from 'react';
import { centredFiducial, centredPart, downHeight, fieldAt, insetLayout, lensHeight } from '../simulation/vision.js';
import { boardZ, height, travelZ } from '../simulation/layout.js';
import { FeederControls, isFeederView } from './feeders.jsx';

// The reticle spans the shorter canvas dimension. Project the nominal
// outline at the board surface or at the underside of the held part.
function Reticle({ down, part, fiducial, zoom, small }) {
  const distance = down ? downHeight - height(boardZ)
    : height(travelZ) - lensHeight - (part?.lane.height ?? 0);
  const scale = 100 / fieldAt(distance, zoom);
  return <svg viewBox="-50 -50 100 100" aria-hidden="true" fill="none">
    <path d="M-49 0h12 M49 0h-12 M0 -49v12 M0 49v-12 M-1.5 0h3 M0 -1.5v3" stroke="currentColor" strokeWidth={small ? .8 : .21}/>
    {down && !!fiducial && <circle r={2.4 * scale} stroke="currentColor" strokeWidth={small ? .8 : .32}/>}
    {!down && part && <rect transform={'rotate(' + part.angle + ')'}
      x={-part.lane.length * scale / 2} width={part.lane.length * scale}
      y={-part.lane.depth * scale / 2} height={part.lane.depth * scale}
      stroke="#ff5147" strokeWidth={small ? .9 : .36}/>}
  </svg>;
}

function Feeds({ model, select, part, fiducial }) {
  const frame = useRef(null);
  useLayoutEffect(() => {
    const el = frame.current;
    const size = () => {
      const { gap, w, h } = insetLayout(el.clientWidth, el.clientHeight);
      el.style.setProperty('--pip-gap', gap + 'px');
      el.style.setProperty('--pip-width', w + 'px');
      el.style.setProperty('--pip-height', h + 'px');
    };
    size();
    const observer = new ResizeObserver(size);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return <div ref={frame} className="pnp-feeds" role="group" aria-label="Camera feeds">
    {[true, false].map(down => {
      const name = down ? 'Down camera' : 'Up camera';
      const zoom = down ? model.downZoom : model.cameraZoom;
      const target = down ? (fiducial ? 'F' + fiducial : '') : part?.part.ref;
      return <button key={name} aria-label={'Expand ' + name.toLowerCase()} title={'Expand ' + name.toLowerCase()}
        className="pnp-inset" onClick={() => select(name)}>
        <Reticle {...{ down, part, fiducial, zoom }} small/>
        <span className="pnp-caption">
          <b>{down ? 'Down' : 'Up'}</b>
          {down && <span className="pnp-location">X{model.x.toFixed(1)} Y{model.y.toFixed(1)}</span>}
          {!down && part && <span className="pnp-location">N{part.tip + 1}</span>}
          <span>{target}</span>
          <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="M2 7V2h5 M9 2h5v5 M14 9v5H9 M7 14H2V9"/>
          </svg>
        </span>
      </button>;
    })}
  </div>;
}

function Lens({ down, model, part, fiducial, redraw, back }) {
  const zoom = down ? model.downZoom : model.cameraZoom;
  const name = down ? 'Down camera' : 'Up camera';
  const canStep = down ? model.canLocate : model.canAlign;
  let target, detail;
  if (down) {
    target = 'X ' + model.x.toFixed(2) + ' · Y ' + model.y.toFixed(2);
    detail = fiducial ? model.board.label + ' · Fiducial ' + fiducial + ' of ' + model.board.fiducials.length
      : canStep && 'Next fiducial centres a board marker';
  } else {
    target = part ? 'N' + (part.tip + 1) + ' · ' + part.part.ref + ' · ' + Math.round(part.angle) + '°'
      : 'No part centred';
    detail = part ? part.lane.label + ' · ' + part.lane.length + ' × ' + part.lane.depth + ' mm'
      : canStep && 'Next alignment brings a part over the lens';
  }
  function magnify(value) {
    if (down) model.downZoom = value;
    else model.cameraZoom = value;
    redraw();
  }
  function advance() {
    if (down) model.nextFiducial();
    else model.nextAlignment();
    redraw();
  }
  return <>
    <div className="pnp-scope" role="img" aria-label={'Live view from the ' + (down ? 'down' : 'up') + '-looking camera'}>
      <Reticle {...{ down, part, fiducial, zoom }}/>
      <div className="pnp-feed-title">{name} <span>· Live</span></div>
      <output aria-label="Camera target">{target}</output>
      {detail && <div className="pnp-footprint">{detail}</div>}
    </div>
    <div className="row pnp-below pnp-lens-controls">
      <button onClick={back}>Back</button>
      <div className="rocker" role="group" aria-label="Lens magnification">
        {[1, 2, 4].map(value => <button key={value} aria-pressed={zoom === value}
          onClick={() => magnify(value)}>{value}×</button>)}
      </div>
      <button className="primary" disabled={!canStep} title={model.running ? 'Pause the job first' : undefined}
        onClick={advance}>{down ? 'Next fiducial' : 'Next alignment'}</button>
    </div>
  </>;
}

export function Hardware({ model, view, select, redraw, children }) {
  const previous = useRef('Fit');
  const down = view === 'Down camera', full = down || view === 'Up camera';
  useLayoutEffect(() => { if (!full) previous.current = view; }, [full, view]);
  const part = centredPart(model), fiducial = centredFiducial(model);
  if (full) return <Lens {...{ down, model, part, fiducial, redraw }} back={() => select(previous.current)}/>;
  return <>
    {model.showFeeds && <Feeds {...{ model, select, part, fiducial }}/>}
    {isFeederView(view) ? <FeederControls {...{ model, view, select, redraw }}/>
      : view === 'Vision' ? <div className="row pnp-below">
        <button onClick={() => select('Up camera')}>Look through lens</button>
      </div> : children}
  </>;
}
