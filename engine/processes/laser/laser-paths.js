import { closed, contour, footprint } from './contours.js';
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

// Retain powered moves in source order for G-code. Consecutive laps can
// be one continuous stroke in a file, so split when a loop closes.
function fromGcode(strokes) {
  const result=[];
  for(const {points,power,speed} of strokes) {
    const profile={power,speed};
    let path=[points[0]];
    for(const point of points.slice(1)) {
      path.push(point);
      if(closed(path)) {
        result.push({points:path,op:'cut',profile});
        path=[point];
      }
    }
    if(path.length>1) result.push({points:path,op:'mark',profile});
  }
  return result;
}

const layouts=new WeakMap();
export function layout(settings) {
  const {size,design,mode,custom,gcode}=settings;
  const prior=layouts.get(settings);
  if(prior && prior.size===size && prior.design===design && prior.mode===mode &&
      prior.custom===custom && prior.gcode===gcode) return prior;
  const scale=size/2*(mode==='Both'?.89:1);
  let strokes, outline=null;
  if(gcode) strokes=fromGcode(gcode.strokes);
  else {
    // Sample jobs and Both retain their circular border. Cut follows
    // the actual size and shape of an imported vector drawing.
    const op=mode==='Cut'?'cut':'mark';
    const paths=custom??(mode==='Cut'?[]:artwork[design]());
    strokes=paths.map(path=>({op,points:path.map(([x,y])=>[x*scale,y*scale])}));
    if(mode==='Both' || (mode==='Cut' && !custom)) {
      outline=ring(size/2,sectors);
      strokes.push({points:outline,op:'cut'});
    }
  }
  const marks=[], cuts=[];
  for(const stroke of strokes) (stroke.op==='mark'?marks:cuts).push(stroke.points);
  const box=footprint(strokes.flatMap(stroke=>stroke.points));
  const result={size,design,mode,custom,gcode,marks,cuts,outline,strokes,box};
  layouts.set(settings,result);
  return result;
}

export function bounds(settings) { return layout(settings).box; }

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
  const {strokes,outline}=layout(settings);
  const segments=[];
  let [x,y]=start, time=0;
  function line([u,v],speed,op,pass=0,sector,shape,profile) {
    const length=Math.hypot(u-x,v-y);
    if(length<1e-7) return;
    const until=time+length/speed;
    segments.push({x,y,u,v,op,pass,time,until,sector,shape,profile});
    x=u; y=v; time=until;
  }
  function trace(points,op,speed,pass,shape,profile) {
    const z=cy-(frame?settings.crossY??0:0);
    for(let i=1;i<points.length;i++) {
      const [a,b]=points[i-1], [c,d]=points[i];
      const clipped=clip(cx+a,z+b,cx+c,z+d,limits);
      if(!clipped) continue;
      line(clipped[0],rapid,'travel');
      const sector=op==='cut' && (points===outline || shape) ? i-1 : undefined;
      line(clipped[1],speed,op,pass,sector,shape,profile);
    }
  }
  if(frame) {
    const {left:l,right:r,top:t,bottom:b}=bounds(settings);
    trace([[l,t],[r,t],[r,b],[l,b],[l,t]],'frame',settings.frameSpeed??120,0);
    line(start,rapid,'travel');
  } else {
    const shapes=new Map();
    for(const {points,op} of strokes) {
      if(op==='cut' && points!==outline) shapes.set(points,contour(points));
    }
    if(settings.gcode) {
      for(const {points,op,profile} of strokes) trace(points,op,profile.speed/60,1,shapes.get(points),profile);
    } else {
      for(const [op,layer] of [['mark',mark],['cut',cut]]) {
        for(let n=1;n<=layer.passes;n++) for(const stroke of strokes) {
          if(stroke.op===op) trace(stroke.points,op,layer.speed/60,n,shapes.get(stroke.points));
        }
      }
    }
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
      visit({op, pass:seg.pass, sector, shape:seg.shape, profile:seg.profile, a, b,
        x:x+f*(u-x)-a-vx*(start-t), y:y+f*(v-y)-b-vy*(start-t),
        u:x+g*(u-x)-a-vx*(end-t), v:y+g*(v-y)-b-vy*(end-t)});
      start=end;
    }
  }
}
