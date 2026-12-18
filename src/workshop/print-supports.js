import { stride, WIDTH, HEIGHT } from './print-path.js';

// Contact between two horizontal strands, including crossing interface lines.
function touches(m, i, j) {
  const ax = m[i-stride], ay = m[i-stride+1], bx = m[i], by = m[i+1];
  const cx = m[j-stride], cy = m[j-stride+1], dx = m[j], dy = m[j+1];
  const r = (m[i+WIDTH]+m[j+WIDTH])/2 + .02;
  function near(x,y,u,v,s,t) {
    const a = s-u, b = t-v;
    const f = Math.max(0,Math.min(1,((x-u)*a+(y-v)*b)/(a*a+b*b) || 0));
    return (x-u-a*f)**2 + (y-v-b*f)**2 <= r*r;
  }
  const cross = (bx-ax)*(dy-cy)-(by-ay)*(dx-cx);
  if (cross) {
    const u = ((cx-ax)*(dy-cy)-(cy-ay)*(dx-cx))/cross;
    const v = ((cx-ax)*(by-ay)-(cy-ay)*(bx-ax))/cross;
    if (u >= 0 && u <= 1 && v >= 0 && v <= 1) return true;
  }
  return near(ax,ay,cx,cy,dx,dy) || near(bx,by,cx,cy,dx,dy) ||
    near(cx,cy,ax,ay,bx,by) || near(dx,dy,ax,ay,bx,by);
}

// Slicers label the feature, not each support tree. Join only physically
// touching support paths. Work upwards so old layers drop out of the grid,
// then return the original command order for incremental rendering.
export function supportGroups(moves, ends) {
  const parent = new Uint32Array(ends.length);
  const grid = new Map();
  function root(n) {
    while (parent[n] !== n) n = parent[n] = parent[parent[n]];
    return n;
  }
  const bottom = n => moves[ends[n]*stride+2]-moves[ends[n]*stride+HEIGHT];
  const order = Uint32Array.from(ends, (_,n) => n).sort((a,b) => bottom(a)-bottom(b));
  for (const n of order) {
    parent[n] = n;
    const i = ends[n]*stride, z = bottom(n)-.025;
    const x = moves[i-stride], y = moves[i-stride+1], dx = moves[i]-x, dy = moves[i+1]-y;
    const radius = moves[i+WIDTH]/2+.01;
    // Cover long diagonals in short sections instead of visiting the whole
    // bounding rectangle. Grid cells are 2 mm square on the P1P bed.
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))/2));
    for (let s=0; s<steps; s++) {
      const x0 = x+dx*s/steps, x1 = x+dx*(s+1)/steps;
      const y0 = y+dy*s/steps, y1 = y+dy*(s+1)/steps;
      for (let u=Math.floor((Math.min(x0,x1)-radius)/2); u<=(Math.max(x0,x1)+radius)/2; u++)
        for (let v=Math.floor((Math.min(y0,y1)-radius)/2); v<=(Math.max(y0,y1)+radius)/2; v++) {
          const key = u*256+v;
          if (!grid.has(key)) grid.set(key,[]);
          const cell = grid.get(key);
          if (cell.at(-1) === n) continue;
          let size = 0;
          for (const k of cell) {
            const j = ends[k]*stride;
            if (moves[j+2] < z) continue;
            cell[size++] = k;
            const a = root(n), b = root(k);
            if (a !== b && touches(moves,i,j)) parent[a] = b;
          }
          cell.length = size;
          cell.push(n);
        }
    }
  }
  const groups = new Map();
  ends.forEach((end,n) => {
    const id = root(n);
    if (!groups.has(id)) groups.set(id,[]);
    groups.get(id).push(end);
  });
  return [...groups.values()];
}
