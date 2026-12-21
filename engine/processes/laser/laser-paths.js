import { tau } from '../../mechanics/mechanics.js';

// Artwork uses normalised coordinates in a unit disc. A pen-up between
// paths becomes an explicit traverse with the diode off.
const polar = (a,r) => [r*Math.sin(a),-r*Math.cos(a)];
const curve = (n,fn) => Array.from({length:n+1}, (_,i) => fn(tau*i/n,i));
export const sectors=512;
const ring = (r,n=320) => curve(n,a => polar(a,r));
const copies = (n,fn) => Array.from({length:n},(_,i) => fn(tau*i/n,i));

export const artwork = {
  Rosette: () => [
    ring(.105),ring(.125),
    ...copies(3,b => curve(960,a => polar(a,.56+.335*Math.cos(12*a+b)))),
    ...copies(12,b => curve(80,a => polar(b+.111*Math.sin(a),.48+.316*Math.cos(a)))),
    ring(.934),ring(.96),ring(1),
  ],
  Compass: () => [
    ring(.135),ring(.16),ring(.86),ring(.91),ring(.99),
    ...copies(72,(a,i)=>[polar(a,i%3?.935:.911),polar(a,.978)]),
    ...copies(16,(a,i) => [polar(a-.19,.16),polar(a,i%2?.55:i%4?.71:.85),polar(a+.19,.16)]),
    ...copies(16,(a,i) => [polar(a,.16),polar(a,i%2?.55:i%4?.71:.85)]),
    ...copies(8,b=>curve(36,a=>polar(b+tau/16+.061*Math.sin(a),.693+.06*Math.cos(a)))),
  ],
  'Useful Arts': () => [
    ring(1,6),ring(.945,6),ring(.905,6),
    [[-.65,-.31],[-.65,.12],[-.6,.24],[-.49,.31],[-.28,.31],[-.17,.24],[-.12,.12],[-.12,-.31],
      [-.26,-.31],[-.26,.1],[-.31,.17],[-.46,.17],[-.51,.1],[-.51,-.31],[-.65,-.31]],
    [[-.03,.3],[.21,-.31],[.41,-.31],[.65,.3],[.49,.3],[.44,.16],[.18,.16],[.13,.3],[-.03,.3]],
    [[.226,.04],[.31,-.172],[.394,.04],[.226,.04]],
    ...copies(2,b=>[polar(b-.54,.692),polar(b+.54,.692)]),
  ],
  'Orbital weave': () => [
    ...copies(24,b=>curve(160,a=>[.62*Math.sin(b+a)+.38*Math.sin(b),-.62*Math.cos(b+a)-.38*Math.cos(b)])),
    ring(1),ring(.215),ring(.2),
  ],
};

// Import only path data, never attach an uploaded document or its resources.
// Sample in browser SVG coordinates then apply the accumulated transforms.
export function svgPaths(text) {
  if (text.length>256000 || /<!DOCTYPE/i.test(text)) throw Error('Use a plain SVG under 250 KB.');
  const doc=new DOMParser().parseFromString(text,'image/svg+xml');
  if (doc.documentElement.localName!=='svg') throw Error('Could not read this SVG.');
  const paths=[], ns='http://www.w3.org/2000/svg';
  let count=0, x1=Infinity,y1=Infinity,x2=-Infinity,y2=-Infinity;
  function read(el,matrix,level) {
    if(level>24 || ++count>600) throw Error('Simplify the SVG first.');
    const tag=el.localName;
    if(!['svg','g','path','circle','ellipse','rect','polygon','polyline','line'].includes(tag)) return;
    const shape=document.createElementNS(ns,tag);
    for(const k of ['transform','d','points','x','y','width','height','cx','cy','r','rx','ry','x1','x2','y1','y2']) {
      if(el.hasAttribute(k)) shape.setAttribute(k,el.getAttribute(k));
    }
    const transform=shape.transform?.baseVal.consolidate();
    if(transform) matrix=matrix.multiply(transform.matrix);
    if(tag==='svg' || tag==='g') {
      for(const child of el.children) read(child,matrix,level+1);
      return;
    }
    if(tag==='path' && (shape.getAttribute('d')?.match(/[mM]/g)?.length??0)>1)
      throw Error('Split compound paths into single paths first.');
    const length=shape.getTotalLength();
    if(!length)return;
    const steps=Math.min(900,Math.max(24,Math.ceil(length*2)));
    count+=steps/30;
    paths.push(Array.from({length:steps+1},(_,i)=>{
      const {x,y}=shape.getPointAtLength(length*i/steps).matrixTransform(matrix);
      x1=Math.min(x1,x); y1=Math.min(y1,y); x2=Math.max(x2,x); y2=Math.max(y2,y);
      return [x,y];
    }));
  }
  read(doc.documentElement,new DOMMatrix(),0);
  const cx=(x1+x2)/2,cy=(y1+y2)/2;
  const radius=Math.max(0,...paths.flat().map(([x,y])=>Math.hypot(x-cx,y-cy)));
  if(!Number.isFinite(radius)||!radius) throw Error('Use vector outlines or simple shapes.');
  return paths.map(path=>path.map(([x,y])=>[+((x-cx)/radius).toFixed(5),+((y-cy)/radius).toFixed(5)]));
}

export function layout(settings) {
  const {size,design,mode,custom}=settings;
  const marks=mode==='Cut'?[]:custom??artwork[design]();
  const radius=size/2;
  const scale=mode==='Both'?radius*.89:radius;
  return {
    marks: marks.map(path=>path.map(([x,y])=>[x*scale,y*scale])),
    outline: mode==='Engrave'?null:ring(radius,sectors),
  };
}

// A rectangular SVG may have very different X and Y extents. The selected
// corner belongs to its actual bounding box, not its circumscribed circle.
export function bounds(settings) {
  const {marks,outline}=layout(settings);
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
  for(const path of outline?[outline]:marks) for(const [x,y] of path) {
    left=Math.min(left,x); right=Math.max(right,x);
    top=Math.min(top,y); bottom=Math.max(bottom,y);
  }
  return {left,right,top,bottom};
}

export function anchorPoint(settings,anchor) {
  const {left,right,top,bottom}=bounds(settings);
  const x=anchor.endsWith('left')?left:anchor.endsWith('right')?right:(left+right)/2;
  const y=anchor.startsWith('Top')?top:anchor.startsWith('Bottom')?bottom:(top+bottom)/2;
  return [x,y];
}

// Clip segments against physical travel before scheduling them. Clamping
// vertices instead would burn a spurious line along the limit of travel.
function clip(x,y,u,v,[w,h]) {
  let lo=0,hi=1;
  for(const [origin,d,extent] of [[x,u-x,w],[y,v-y,h]]) {
    if(!d) {if(Math.abs(origin)>extent) return;continue;}
    const a=(-extent-origin)/d,b=(extent-origin)/d;
    lo=Math.max(lo,Math.min(a,b)); hi=Math.min(hi,Math.max(a,b));
    if(lo>=hi) return;
  }
  return [[x+lo*(u-x),y+lo*(v-y)],[x+hi*(u-x),y+hi*(v-y)]];
}

// Bed mm from the centre of travel. Never infer marking from
// head motion alone. Each operation captures its origin once, at Start.
export function plan(settings,start,park,rapid,frame=false) {
  const {offset:[cx,cy],mark,cut,limits=[Infinity,Infinity]}=settings;
  const {marks,outline}=layout(settings);
  const segments=[];
  let [x,y]=start, time=0;
  function line([u,v],speed,op,pass=0,sector) {
    const length=Math.hypot(u-x,v-y);
    if(length<1e-7) return;
    const until=time+length/speed;
    segments.push({x,y,u,v,op,pass,time,until,sector});
    x=u; y=v; time=until;
  }
  function trace(points,op,speed,pass) {
    const z=cy-(frame?settings.crossY??0:0);
    for(let i=1;i<points.length;i++) {
      const [a,b]=points[i-1], [c,d]=points[i];
      const clipped=clip(cx+a,z+b,cx+c,z+d,limits);
      if(!clipped) continue;
      line(clipped[0],rapid,'travel');
      line(clipped[1],speed,op,pass,op==='cut'?i-1:undefined);
    }
  }
  if(frame) {
    const {left:l,right:r,top:t,bottom:b}=bounds(settings);
    trace([[l,t],[r,t],[r,b],[l,b],[l,t]],'frame',settings.frameSpeed??120,0);
    line(start,rapid,'travel');
  } else {
    for(let n=1;n<=mark.passes;n++) for(const path of marks) trace(path,'mark',mark.speed/60,n);
    if(outline) for(let n=1;n<=cut.passes;n++) trace(outline,'cut',cut.speed/60,n);
    line(park,rapid,'park');
  }
  return {start,park,rapid,segments,duration:time,frame};
}

// Keep completed and stopped strokes as compact recipes. Reuse the timed
// plan while displaying it, and regenerate it on reload or part pickup.
const cached=new WeakMap();
export function historyPlan(record,existing) {
  if(existing) cached.set(record,existing);
  if(!cached.has(record)) {
    const {settings,start,park=start,rapid=240}=record;
    cached.set(record,plan(settings,start,park,rapid));
  }
  return cached.get(record);
}

// Record only changes of sheet position, in job seconds. Equal timestamps
// represent a reposition while paused, with no exposure between the poses.
export function trackSheet(record, [x,y], until) {
  const [time,u,v] = record.motion.at(-1);
  if (u !== x || v !== y) {
    if (time < record.elapsed) record.motion.push([record.elapsed,u,v]);
    // A whole paused drag needs only its first and last positions.
    if (record.motion.at(-2)?.[0]===until) record.motion.pop();
    record.motion.push([until,x,y]);
  }
  record.elapsed = until;
}

function firstAfter(list, time, end) {
  let lo=0, hi=list.length;
  while (lo < hi) {
    const mid=(lo+hi)>>>1;
    if (end(list[mid]) <= time) lo=mid+1;
    else hi=mid;
  }
  return lo;
}

// Transform the timed bed path into the moving sheet's frame. Split at
// motion boundaries even inside a single long SVG line. Both the live
// texture and replay use these intervals, independent of render cadence.
export function traceRecord(record, from, visit) {
  const {elapsed, motion=[[0,0,0]]}=record;
  from=Math.max(from,motion[0][0]);
  if (from>=elapsed) return;
  const {segments}=historyPlan(record);
  let k=firstAfter(motion,from,p=>p[0])-1;
  for(let i=firstAfter(segments,from,s=>s.until);i<segments.length;i++) {
    const seg=segments[i], {time,until,x,y,u,v,op}=seg;
    if(time>=elapsed) break;
    if(op!=='cut' && op!=='mark') continue;
    let start=Math.max(time,from);
    while(start<Math.min(until,elapsed)) {
      while(motion[k+1]?.[0]<=start) k++;
      const [t,a,b]=motion[k], next=motion[k+1];
      const end=Math.min(until,elapsed,next?.[0]??Infinity);
      const vx=next?(next[1]-a)/(next[0]-t):0, vy=next?(next[2]-b)/(next[0]-t):0;
      const f=(start-time)/(until-time), g=(end-time)/(until-time);
      // Only an intact stationary sector can contribute to a removable disc.
      const sector=end===until && t<=time && !vx && !vy ? seg.sector : undefined;
      visit({op, pass:seg.pass, sector, a, b,
        x:x+f*(u-x)-a-vx*(start-t), y:y+f*(v-y)-b-vy*(start-t),
        u:x+g*(u-x)-a-vx*(end-t), v:y+g*(v-y)-b-vy*(end-t)});
      start=end;
    }
  }
}
