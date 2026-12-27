import { useLayoutEffect, useRef } from 'react';
import { slotName } from '../simulation/slots.js';
import { centredFiducial, centredPart, downHeight, fieldAt, lensHeight } from '../simulation/vision.js';
import { RegistrationTarget } from './registration.jsx';
import { AlignmentOverlay, AlignmentReadout, AlignmentSetup } from './alignment.jsx';
import { InspectionTarget } from './inspection.jsx';
import { TeachingTarget } from './teaching.jsx';
import { Insets } from './insets.jsx';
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
    {!down && part && <AlignmentOverlay {...{ part, scale, small }}/>}
  </svg>;
}

function Feed({ down, model, part, fiducial }) {
  const zoom = down ? model.downZoom : model.cameraZoom;
  const target = down ? (fiducial ? 'F' + fiducial : '') : part?.part.ref;
  return <>
    <Reticle {...{ down, part, fiducial, zoom }} small/>
    {!down && part?.alignment && <AlignmentReadout alignment={part.alignment} small/>}
    <span className="pnp-caption">
      <b>{down ? 'Down' : 'Up'}</b>
      {down && <span className="pnp-location">X{model.x.toFixed(1)} Y{model.y.toFixed(1)}</span>}
      {!down && part && <span className="pnp-location">N{part.tip + 1}</span>}
      <span>{target}</span>
      <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <path d="M2 7V2h5 M9 2h5v5 M14 9v5H9 M7 14H2V9"/>
      </svg>
    </span>
  </>;
}

function CameraViews({ view, select, back }) {
  return <>
    <button onClick={back}>Back</button>
    <div className="rocker" role="group" aria-label="Camera views">
      {[['Down camera', 'Down'], ['Up camera', 'Up'], ['Cameras', 'Side']].map(([name, label]) =>
        <button key={name} aria-pressed={view === name} onClick={() => select(name)}>{label}</button>)}
    </div>
  </>;
}

function Lens({ down, model, part, fiducial, redraw, views, children }) {
  const zoom = down ? model.downZoom : model.cameraZoom;
  const name = down ? 'Down camera' : 'Up camera';
  const canStep = down ? model.canLocate : model.canAlign;
  let target, detail;
  if (down) {
    target = 'X ' + model.x.toFixed(2) + ' · Y ' + model.y.toFixed(2);
    if (model.teaching?.stage === 'teach') {
      detail = slotName(model.teaching.lane) + ' · Tap the centre of ' + model.teaching.ref;
    } else if (!model.manual) detail = fiducial ? model.board.label + ' · Fiducial ' + fiducial + ' of ' + model.board.fiducials.length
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
  return <>
    <div className="pnp-scope" role="img" aria-label={'Live view from the ' + (down ? 'down' : 'up') + '-looking camera'}>
      <Reticle {...{ down, part, fiducial, zoom }}/>
      <div className="pnp-feed-title">{name} <span>· Live</span></div>
      <output aria-label="Camera target">{target}</output>
      {!down && part?.alignment ? <AlignmentReadout alignment={part.alignment}/>
        : detail && <div className="pnp-footprint">{detail}</div>}
    </div>
    {model.manual && children}
    {down && model.inspection && <InspectionTarget model={model}/>}
    <div className="row pnp-below pnp-lens-controls">
      {views}
      <div className="rocker" role="group" aria-label="Lens magnification">
        {[1, 2, 4].map(value => <button key={value} aria-pressed={zoom === value}
          onClick={() => magnify(value)}>{value}×</button>)}
      </div>
      {!model.manual && children}
    </div>
  </>;
}

export function Hardware({ model, view, select, redraw, children }) {
  if (isFeederView(view)) return <FeederControls {...{ model, view, select, redraw }}/>;
  const down = view === 'Down camera';
  if (!down && view !== 'Up camera') return children;
  // Tapping the lens moves the head. Keep these targets in the workshop's
  // hardware fieldset so pausing only leaves camera navigation enabled.
  if (down && model.registering) return <RegistrationTarget {...{ model, redraw }}/>;
  if (down && model.teaching?.stage === 'teach') return <TeachingTarget {...{ model, redraw }}/>;
  if (model.manual) return null;
  function advance() {
    if (down) model.nextFiducial();
    else model.nextAlignment();
    redraw();
  }
  return <>
    {!down && <AlignmentSetup {...{ model, redraw }} lens/>}
    <button className="primary" disabled={down ? !model.canLocate : !model.canAlign}
      title={model.running ? 'Pause the job first' : undefined} onClick={advance}>
      {down ? 'Next fiducial' : 'Next alignment'}
    </button>
  </>;
}

export function ViewControls({ model, view, select, redraw, status, children }) {
  const previous = useRef('Fit');
  const down = view === 'Down camera', full = down || view === 'Up camera';
  useLayoutEffect(() => {
    if (!full && view !== 'Cameras') previous.current = view;
  }, [full, view]);
  function back() {
    const last = previous.current;
    if (isFeederView(last) && model.boardId === 'practice') select('Strip');
    else if (['Strip', 'Practice strip'].includes(last) && model.boardId !== 'practice') select('Feeders');
    else select(last);
  }
  const views = <CameraViews {...{ view, select, back }}/>;
  const part = centredPart(model), fiducial = centredFiducial(model);
  if (full) return <Lens {...{ down, model, part, fiducial, redraw, views }}>{children}</Lens>;
  return <>
    {status.state !== 'loading' && model.showFeeds && <Insets layout={model.insets} redraw={redraw} select={select}>
      {down => <Feed {...{ down, model, part, fiducial }}/>}
    </Insets>}
    {view === 'Cameras' ? <div className="row pnp-below">{views}</div> : children}
  </>;
}
