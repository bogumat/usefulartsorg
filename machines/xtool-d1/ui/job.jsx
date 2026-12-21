import { useMemo, useRef, useState } from 'react';
import { artwork, layout, anchorPoint, plan } from '../../../engine/processes/laser/laser-paths.js';
import { closed } from '../../../engine/processes/laser/contours.js';
import { ControlSection } from '../../../engine/ui/control-section.jsx';
import { NumberField } from '../../../website/components/axis.jsx';
import { duration } from '../../../engine/simulation/duration.js';

const mm=n=>+n.toFixed(2);
const formats='.svg,.dxf,.gc,.gcode,.nc';
const trace=paths=>paths.map(path=>'M'+path.map(([x,y])=>mm(x)+' '+mm(y)).join('L')).join('');

async function readJob(file) {
  if(file.size>1024*1024) throw Error('Choose a laser file up to 1 MiB.');
  const {name}=file, text=await file.text();
  if(/\.(?:gc|gcode|nc)$/i.test(name)) {
    const {parseLaserGcode}=await import('../../../engine/processes/laser/laser-gcode.js');
    return {name,...parseLaserGcode(text,name)};
  }
  const {parseVector}=await import('../../../engine/processes/laser/vectors.js');
  return {name,...parseVector(text,name)};
}

function Preview({model,art,showBed}) {
  const {settings:s,anchor,sheet}=model;
  const [x,y]=anchorPoint(s,anchor), [u,v]=model.locked?s.offset:model.origin;
  const strokes=useMemo(()=>[trace(art.marks),trace(art.cuts)],[art]);
  const r=s.size*.55;
  const [w,h]=model.centre;
  const path=<g fill="none" strokeWidth={showBed?1.25:s.size*.007}>
    <path d={strokes[0]} stroke="var(--eu-mint)"/>
    <path d={strokes[1]} stroke="var(--eu-accent)"/>
    <circle cx={x} cy={y} r={showBed?3:s.size*.033} fill="#ff4231"/>
  </g>;
  if(!showBed) return <svg className="laser-preview" viewBox={[-r,-r,2*r,2*r].join(' ')} aria-label="Toolpath preview">{path}</svg>;
  return <svg className="laser-bed" viewBox={[-w-6,-h-6,2*w+12,2*h+12].join(' ')} aria-label="Toolpaths on stock">
    <rect x={-w} y={-h} width={w*2} height={h*2} stroke="var(--eu-muted)" fill="#07130f"/>
    {model.sheets.map((part,i)=>{
      const {length,width,round}=part.blank;
      return <g key={i} transform={'translate('+part.position.join(' ')+')'} fill={part===sheet?'#403528':'#252628'} stroke="#977353">
        {round?<circle r={length/2}/>:<rect x={-length/2} y={-width/2} width={length} height={width}/>}
        {part.contours.filter(c=>c.removed).map(({offset,points,size},j)=>
          <g key={j} transform={'translate('+offset.join(' ')+')'} fill="#07130f">
            {points?<path d={trace([points])}/>:<circle r={size/2}/>}
          </g>)}
      </g>;
    })}
    <g transform={'translate('+u+' '+v+')'}>{path}</g>
  </svg>;
}

function Placement({model,art}) {
  const {settings:s,sheet,centre:[w,h]}=model;
  const [x,y]=model.locked?s.offset:model.origin;
  const {left,right,top,bottom}=art.box;
  const warning=useMemo(()=>{
    if(model.taken) return '';
    if(x+left < -w || x+right > w || y+top < -h || y+bottom > h) return 'Outside travel · Re-centre in Setup';
    if(art.strokes.some(({points,op})=>points.some(([a,b])=>
      !sheet.fits([a+x-sheet.position[0],b+y-sheet.position[1]],op==='cut'?.5:0)))) return 'Path extends beyond selected stock';
    if(art.cuts.some(p=>!closed(p))) return 'Open lines cannot release a part';
    return '';
  },[art,x,y,sheet,...sheet.position,model.taken]);
  return warning?<p className="laser-error">{warning}</p>:null;
}

function BedView({model,art}) {
  const {settings:s}=model;
  const [x,y]=model.locked?s.offset:model.origin;
  const time=useMemo(()=>model.program?.duration??plan({...s,offset:[x,y],limits:model.centre},
    model.position,model.position,model.spec.laser.rapid).duration,
    [model.program,art,x,y,s.mark.speed,s.mark.passes,s.cut.speed,s.cut.passes,model.anchor,model.alignment]);
  return <>
    <Preview {...{model,art}} showBed/>
    <div className="row laser-legend"><span>Mark</span><span>Cut</span><span>Origin</span><small>{duration(time)} at 1×</small></div>
  </>;
}

export function Job({model,redraw,children}) {
  const {locked,settings:s,reading}=model;
  const file=useRef();
  const [error,setError]=useState('');
  const [preview,setPreview]=useState(false);
  const art=layout(s);
  const {left,right,top,bottom}=art.box;
  const width=right-left,height=bottom-top;
  const dimension=width||height;
  const choose=name=>{model.selectDesign(name);setError('');redraw();};
  async function open(input) {
    const next=input.files[0];
    if(!next || model.locked || model.reading) return;
    input.value='';
    model.reading=true;
    setError('');
    redraw();
    try {
      const job=await readJob(next);
      model.addDesign(job);
      setPreview(true);
    } catch(e) {setError(e.message);}
    finally {model.reading=false;redraw();}
  }
  return <ControlSection className="laser-path" title="Job" actions={
    !s.gcode && <div className="rocker" role="group" aria-label="Operation">
      {['Engrave','Cut','Both'].map(mode=><button key={mode} disabled={locked||reading} aria-pressed={s.mode===mode}
        onClick={()=>{model.setMode(mode);redraw();}}>{mode}</button>)}
    </div>}>
    <fieldset disabled={locked||reading} title={locked?'Stop the job before adjusting this setting':undefined}>
      <div className="row laser-art">
        <Preview {...{model,art}}/>
        <div>
          <div className="row">
            <select aria-label="Design" value={s.file??s.design} onChange={e=>choose(e.target.value)}>
              {Object.keys(artwork).map(name=><option key={name}>{name}</option>)}
              {model.files.map(({name})=><option key={name}>{name}</option>)}
            </select>
            <input aria-label="Laser file" hidden type="file" accept={formats} ref={file} onChange={e=>open(e.target)}/>
            <button onClick={()=>file.current.click()} title="Open a local SVG, DXF or laser G-code file">{reading?'Reading…':'Upload'}</button>
          </div>
          <div className="row laser-size">
            {s.file ? <>
              {s.gcode?<span>{mm(width)} × {mm(height)} mm</span>:<>
                <NumberField label={width?'Design width':'Design height'} value={mm(dimension)}
                  min={.1} max={2000} step={.01} apply={n=>{s.size*=n/dimension;redraw();}}/>
                <span>{width?'× '+mm(height):'high'} mm</span>
              </>}
            </>:<>
              <span>Ø</span>
              <input type="range" aria-label="Design diameter" min="5" max="430" value={s.size}
                onChange={e=>{s.size=+e.target.value;redraw();}}/><output>{s.size} mm</output>
            </>}
          </div>
        </div>
      </div>
      <div className="row laser-files">
        <small>{s.gcode?'Laser G-code · S1000':'SVG · DXF · G-code'}</small>
        <button aria-expanded={preview} onClick={()=>setPreview(!preview)}>Preview</button>
      </div>
      {error&&<p className="laser-error" role="alert">{error}</p>}
      {preview&&<BedView {...{model,art}}/>}
      <Placement {...{model,art}}/>
      {s.mode==='Both'&&<small className="laser-hint">Engrave design and cut a circular border</small>}
      {s.mode==='Cut'&&!s.gcode&&<small className="laser-hint">{s.custom?'Cut imported outlines':'Circular cut-out'}</small>}
      {s.gcode?<small className="laser-hint">{s.gcode.strokes.length} powered paths · File controls speed and power</small>:children}
      <div className="row laser-files">
        <small>microSD · {model.cardInserted?'Inserted':'Ejected'}</small>
        <button onClick={()=>{model.toggleCard();redraw();}}>{model.cardInserted?'Eject card':'Insert card'}</button>
      </div>
    </fieldset>
  </ControlSection>;
}
