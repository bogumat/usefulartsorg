// Cut geometry is measured in sheet-local mm. Only closed, isolated paths
// can become solid parts. Open and crossing strokes still burn the surface.
const distance = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1]);
const cross = (a,b,c) => (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);

export function contains(points,x,y) {
  let inside=false;
  for(let i=1;i<points.length;i++) {
    const [a,b]=points[i-1], [c,d]=points[i];
    if((b>y)!==(d>y) && x<(c-a)*(y-b)/(d-b)+a) inside=!inside;
  }
  return inside;
}

function intersects(a,b,c,d) {
  for(let i=0;i<2;i++) {
    if(Math.max(a[i],b[i])<Math.min(c[i],d[i]) || Math.min(a[i],b[i])>Math.max(c[i],d[i])) return false;
  }
  return cross(a,b,c)*cross(a,b,d)<=0 && cross(c,d,a)*cross(c,d,b)<=0;
}

function simple(points) {
  let area=0;
  for(let i=1;i<points.length;i++) {
    const a=points[i-1], b=points[i];
    area+=a[0]*b[1]-b[0]*a[1];
    for(let j=i+2;j<points.length;j++) {
      if(i===1 && j===points.length-1) continue;
      if(intersects(a,b,points[j-1],points[j])) return false;
    }
  }
  return Math.abs(area)>1;
}

export function footprint(points) {
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
  for(const [x,y] of points) {
    left=Math.min(left,x); right=Math.max(right,x);
    top=Math.min(top,y); bottom=Math.max(bottom,y);
  }
  return {left,right,top,bottom};
}

export function closed(points) {
  return points.length>3 && distance(points[0],points.at(-1))<.001;
}

export function contour(points) {
  if(!closed(points) || points.length>2049) return;
  const {left,right,top,bottom}=footprint(points);
  const length=right-left, width=bottom-top;
  if(Math.min(length,width)<.5 || !simple(points)) return;
  const offset=[left+length/2,top+width/2];
  const local=points.map(([x,y])=>[x-offset[0],y-offset[1]]);
  local[local.length-1]=local[0];
  return {length,width,points:local,offset,size:Math.hypot(length,width)};
}

export function insideCut(c,x,y) {
  const u=x-c.offset[0], v=y-c.offset[1];
  return c.points ? contains(c.points,u,v) : Math.hypot(u,v)<c.size/2;
}

// Treat overlapping bounding boxes conservatively for polygon cuts. This
// prevents intersecting/nested paths from duplicating the same material.
export function overlaps(a,b) {
  const dx=Math.abs(a.offset[0]-b.offset[0]), dy=Math.abs(a.offset[1]-b.offset[1]);
  if(!a.points && !b.points) return Math.hypot(dx,dy)<(a.size+b.size)/2+.5;
  return dx<((a.length??a.size)+(b.length??b.size))/2+.5 &&
    dy<((a.width??a.size)+(b.width??b.size))/2+.5;
}

export function sameCut(a,b) {
  if(distance(a.offset,b.offset)>.005 || Math.abs(a.size-b.size)>.005) return false;
  if(!a.points) return !b.points;
  return a.points===b.points || (a.points.length===b.points?.length && a.points.every((p,i)=>distance(p,b.points[i])<.005));
}
