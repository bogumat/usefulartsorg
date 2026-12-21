import { useEffect, useRef, useState } from 'react';
import printWorker from '../simulation/print-worker.js?worker';
import { miniRocket } from '../simulation/print-samples.js';

export function PrintFile({ model, redraw }) {
  const input = useRef(), source = useRef(), worker = useRef();
  const [error, setError] = useState('');
  const { plan, reading, started, calibration } = model;
  const reason = model.printing ? 'Pause and clear the plate first' : started ? 'Clear the plate first' :
    calibration ? 'Finish calibration first' : reading ? 'Reading toolpaths' : '';
  const locked = !!reason;
  const supports = plan?.pieces.filter(piece => piece.support).length;
  useEffect(() => () => worker.current?.terminate(), []);
  useEffect(() => { if (started) setError(''); }, [started]);
  useEffect(() => {
    if (!started && !plan && !calibration) load({ sample:'vase' });
  }, [model,started,plan,!!calibration]);
  useEffect(() => {
    model.panel.loadSample = sample => load({ sample, fromPanel:true });
    return () => { delete model.panel.loadSample; };
  }, [model]);

  function load({ file, plate, sample, fromPanel }) {
    if ((!file && !sample) || model.started || model.calibration || model.reading) return;
    setError('');
    function finish({plan,error}) {
      worker.current?.terminate();
      worker.current = null;
      model.reading = false;
      if (error) setError(error);
      else if (!model.calibration && !model.started) {
        source.current = file;
        model.selectPrint(plan);
        if (fromPanel) {
          model.panel.tabAt(3);
          model.panel.go('print');
        }
      }
      redraw();
    }
    if (sample === 'vase' && model.vasePlan) return finish({plan:model.vasePlan});
    model.reading = true;
    redraw();
    try {
      const reader = worker.current = new Worker(new URL(printWorker, import.meta.url), { type:'module' });
      reader.onmessage = e => finish(e.data);
      reader.onerror = () => finish({ error:'Could not load this print. Try a smaller sliced plate.' });
      reader.postMessage({ file, plate, sample });
    } catch (e) { finish({ error:e.message }); }
  }
  return <>
    <div className="row print-file">
      <input ref={input} hidden type="file" aria-label="Sliced print file" disabled={locked}
        accept=".3mf.gcode,.gcode.3mf,.3mf,.gcode,.gco,.gc"
        onChange={e => { load({file:e.target.files[0]}); e.target.value = ''; }}/>
      <button disabled={locked} title={reason || 'Open sliced Bambu Studio G-code or 3MF'}
        onClick={() => input.current.click()}>↑ Upload G-code</button>
      {reading ? <button onClick={() => {
        worker.current.terminate(); worker.current = null; model.reading = false; redraw();
      }}>Cancel</button> : plan?.sample !== 'vase' ? <>
        {plan?.plates?.length > 1 && <select disabled={locked} title={reason || undefined} aria-label="Build plate" value={plan.plate}
          onChange={e => load({file:source.current, plate:e.target.value})}>
          {plan.plates.map(name => <option key={name} value={name}>{name.split('/').pop().replace(/\.gcode$/i,'').replace(/^plate_/i,'Plate ')}</option>)}
        </select>}
        <button disabled={locked} title={reason || undefined} onClick={() => load({sample:'vase'})}>Vase</button>
      </> : <button disabled={locked} title={reason || 'Load a four-filament MakerWorld sample'}
        onClick={() => load({sample:'rocket'})}>
        <svg aria-hidden="true" width="16" height="18" viewBox="0 0 20 24">
          <g transform="rotate(32 10 12)">
            <path fill="#ff9016" d="M7 17Q7 21 10 24Q13 21 13 17Z"/>
            <path fill="#ff4433" d="M7 10Q2 12 2 20L10 16L18 20Q18 12 13 10Z"/>
            <path fill="white" d="M10 0Q3 6 6 17H14Q17 6 10 0"/>
            <circle cx="10" cy="9" r="2.5" fill="#10bdef"/>
          </g>
        </svg>
        Mini rocket · AMS
      </button>}
    </div>
    {plan?.sample === 'rocket' && <small className="print-credit">
      <a href={miniRocket.source} target="_blank" rel="noreferrer">Dimensions Expanded · MakerWorld ↗</a> · CC0
    </small>}
    {reading && <small role="status">Reading toolpaths…</small>}
    {error && <div role="alert" className="program-error">{error}</div>}
    {plan && plan.sample !== 'vase' && <div className="print-tools" aria-label="Print materials">
      {plan.filaments.map(({ id }) => {
        const reel = !model.ams ? model.filaments[4] : Math.floor(id/4) === model.bank ?
          model.filaments[id%4] : model.banks.get(Math.floor(id/4))[id%4];
        return <small key={id} data-active={model.run.tool === id} title={reel.colours[0]}>
          <i style={{ background:reel.colours[0] }}/>{model.ams ? 'T'+id : 'Rear'} · {reel.label || reel.material}
        </small>;
      })}
      {!!supports && <small title="Flex the plate to break these away">
        {supports} {supports === 1 ? 'support' : 'supports'}
      </small>}
    </div>}
  </>;
}
