import { filamentTypes } from './filament.js';
import { releaseWaste, fall } from './purge.js';
import { printPiece, stride, E, WIDTH, HEIGHT, TIME, LAYER, TOOL } from './print-path.js';
import { supportGroups } from './print-supports.js';

// Tool numbers are logical (and may be sparse). One bank of four is
// visible on the machine at a time. Keep each bank's spool settings.
export function prepareReels(printer, plan) {
  const banks = new Map();
  for (const { id, type, colour } of plan.filaments) {
    const bank = Math.floor(id/4);
    if (!banks.has(bank)) banks.set(bank,printer.filaments.slice(0,4));
    const source = banks.get(bank);
    const rear = !printer.ams;
    const spool = rear ? printer.filaments[4] : source[id%4];
    const name = type.toUpperCase();
    const material = Object.keys(filamentTypes).find(k => name.startsWith(k.toUpperCase())) ?? (type ? 'pla' : spool.material);
    const reel = { material, colours:spool.colours.slice() };
    if (type && type.toUpperCase() !== filamentTypes[material].name.toUpperCase()) reel.label = type;
    if (colour) reel.colours[0] = colour;
    if (rear) printer.filaments[4] = reel;
    source[id%4] = reel;
  }
  return banks;
}

function path(piece, moves, colours, palette) {
  return { piece, moves, colours, palette,
    x:(piece.minX+piece.maxX)/2-128, z:128-(piece.minY+piece.maxY)/2 };
}

export class PrintRun {
  constructor(printer,plan) {
    this.plan = plan;
    this.index = this.event = this.layer = this.height = 0;
    this.tool = plan.filaments[0].id;
    this.colours = new Uint32Array(plan.count+1);
    this.parts = plan.pieces.map(piece => path(piece,plan.moves,this.colours,printer.palette));
  }
  // Freeze the material on the plate, including the visible fraction of
  // the current bead. A later replay still needs the original endpoints.
  deposited(fraction) {
    if (this.index === this.plan.count) return this.parts;
    const active = fraction > 0 && this.plan.moves[(this.index+1)*stride+WIDTH] > 0;
    const last = this.index + Number(active);
    const moves = this.plan.moves.slice(0,(last+1)*stride);
    if (active) {
      const i = last*stride;
      const tip = this.point(fraction);
      moves.set([tip.x+128,tip.y+128,tip.z],i);
      moves[i+E] *= fraction;
      moves[i+TIME] *= fraction;
    }
    const colours = this.colours.slice(0,last+1);
    const result = [];
    for (const {piece,palette} of this.parts) {
      let n = 0;
      while (n < piece.ends.length && piece.ends[n] <= last) n++;
      if (!n) continue;
      const ends = piece.ends.slice(0,n);
      // A bridge later in the job may be all that connects two trees.
      const groups = piece.support ? supportGroups(moves,ends) : [ends];
      groups.forEach((group,i) => {
        const key = i ? piece.key + '-' + (i+1) : piece.key;
        result.push(path(printPiece(moves,key,group,piece.support),moves,colours,palette));
      });
    }
    return result;
  }
  // The bundled vase can be fetched again. Save just its cursor and the
  // colour changes along its single path, never the G-code or mesh.
  cursor(fraction) {
    const changes = [];
    for (const n of this.plan.pieces[0].ends) {
      if (n > this.index + Math.ceil(fraction)) break;
      if (this.colours[n] !== changes.at(-1)?.[1]) changes.push([n,this.colours[n]]);
    }
    const {index,event,layer,height} = this;
    return { count:this.plan.count, index, event, layer, height, fraction, changes };
  }
  seek({count,index,event,layer,height,fraction,changes}) {
    if (count !== this.plan.count || !Number.isInteger(index) || index < 0 || index > count ||
        !Number.isInteger(event) || event < 0 || event > this.plan.events.length ||
        !Number.isFinite(layer) || !Number.isFinite(height) || !(fraction >= 0 && fraction < 1) ||
        !Array.isArray(changes) || changes.some(([n,c]) => !Number.isInteger(n) || !this.parts[0].palette[c])) return false;
    Object.assign(this,{index,event,layer,height});
    for (let i=0; i<changes.length; i++) {
      const [n,c] = changes[i];
      this.colours.fill(c,n,changes[i+1]?.[0] ?? index+2);
    }
    return true;
  }
  select(printer, id) {
    const bank = Math.floor(id/4);
    if (!printer.banks?.has(bank)) return;
    if (printer.bank !== bank) {
      if (printer.bank != null) printer.banks.set(printer.bank,printer.filaments.slice(0,4));
      printer.filaments.splice(0,4,...printer.banks.get(bank));
      printer.bank = bank;
    }
    this.tool = id;
    printer._slot = id%4;
  }
  point(t) {
    const { moves, count } = this.plan;
    const i = this.index*stride;
    const at = k => moves[i+k] + (this.index < count ? (moves[i+stride+k]-moves[i+k])*t : 0);
    return { x:at(0)-128, y:at(1)-128, z:at(2) };
  }
  purgeFraction(t) {
    const p = this.purge;
    return p ? Math.max(0,(this.index+t-p.start)/(p.end-p.start)) : 0;
  }
  release(printer,left) {
    const p = releaseWaste(printer.feed,printer.waste.length);
    p.filament = this.purge?.filament ?? printer.filament;
    fall(p,left/printer.rate);
    printer.waste.push(p);
    this.purge = null;
  }
  advance(printer, left) {
    const { moves, count, events, timeFactor } = this.plan;
    while (left > 0 && this.index < count) {
      while (events[this.event]?.index === this.index) {
        const event = events[this.event++];
        if (event.pause) { printer.stop(); return; }
        for (const key of ['hotend','heatbed','fan']) if (key in event) printer[key] = event[key];
      }
      const i = (this.index+1)*stride;
      if (!printer.fraction) {
        const id = moves[i+TOOL];
        if (id !== this.tool && this.plan.filaments.some(f => f.id === id)) {
          this.select(printer,id);
          const purge = this.plan.purges.get(this.index);
          if (purge && purge.end > purge.start) this.purge = { ...purge, filament:printer.filament };
          else this.release(printer,left);
        }
        this.layer = moves[i+LAYER];
        if (moves[i+WIDTH]) this.colours[this.index+1] = printer.depositionIndex();
      }
      const dt = moves[i+TIME]*timeFactor;
      const remaining = dt*(1-printer.fraction);
      const used = Math.min(remaining,left);
      printer.extrude(moves[i+E]*(used/dt));
      printer.elapsed += used;
      left -= used;
      if (remaining-used > 1e-9) {
        printer.fraction += used/dt;
        return;
      }
      if (moves[i+WIDTH]) this.height = Math.max(this.height,moves[i+2]);
      this.index++;
      printer.fraction = 0;
      if (this.index === this.purge?.end) this.release(printer,left);
    }
    if (this.index === count) printer.elapsed = this.plan.duration;
  }
}

// Sample a column grid along the beads. This leaves through holes open,
// gives separate sliced objects separate bodies and avoids a rigid body
// with millions of triangle contacts.
function printedPart(part, resolution) {
  const { piece, moves, palette, colours, x, z } = part;
  const length = piece.maxX-piece.minX, width = piece.maxY-piece.minY;
  const cells = new Map(), names = new Set();
  const pitch = Math.max(.5, Math.max(length,width)/resolution);
  for (const end of piece.ends) {
    const i = end*stride, j = i-stride;
    const f = palette[colours[end]];
    names.add(f.label || filamentTypes[f.material].name);
    const dx = moves[i]-moves[j], dy = moves[i+1]-moves[j+1];
    const steps = Math.max(1,Math.ceil(Math.hypot(dx,dy)*2/pitch));
    const r = moves[i+WIDTH]/2;
    for (let k=0;k<=steps;k++) {
      const u = moves[j]+dx*k/steps, v = moves[j+1]+dy*k/steps;
      const key = Math.floor((u-piece.minX)/pitch)*16 + Math.floor((v-piece.minY)/pitch);
      let box = cells.get(key);
      if (!box) cells.set(key,box = [u,v,u,v,0,Infinity]);
      box[0] = Math.min(box[0],u-r);
      box[1] = Math.min(box[1],v-r);
      box[2] = Math.max(box[2],u+r);
      box[3] = Math.max(box[3],v+r);
      box[4] = Math.max(box[4],moves[i+2],.05);
      box[5] = Math.min(box[5],Math.max(0,moves[i+2]-moves[i+HEIGHT]));
    }
  }
  // Merge adjacent columns into strips, limiting coplanar contacts
  // while retaining the empty centre of a ring or a frame.
  const strips = [];
  for (const key of [...cells.keys()].sort((a,b)=>a-b)) {
    const [u,v,a,b,h,lo] = cells.get(key);
    const last = strips.at(-1);
    if (last && last.key+1 === key && Math.abs(last.h-h) < piece.top*.15 && Math.abs(last.lo-lo) < pitch*.5) {
      last.u = Math.min(last.u,u);
      last.a = Math.max(last.a,a);
      last.b = Math.max(last.b,b);
      last.h = Math.max(last.h,h);
      last.lo = Math.min(last.lo,lo);
      last.key = key;
    } else strips.push({ u,v,a,b,h,lo,key });
  }
  const boxes = strips.map(({u,v,a,b,h,lo}) =>
    [(u+a)/2-128-x,(lo+h)/2,128-(v+b)/2-z,a-u,h-lo,b-v]);
  const label = piece.support ? 'Support' : piece.key === 'tower' ? 'Prime tower' : 'Part';
  return { path:part, boxes, spec:{ label,length,width,height:piece.top-piece.bottom,material:[...names].join(' / ') } };
}

// The actual beads have a breakaway gap, but the coarser contact strips can
// fill it. Trim support contacts against the finished objects before creating
// bodies, so the solver never has to force interlocking boxes apart on release.
export function releasedPrint(paths) {
  const supported = paths.some(part => part.piece.support);
  const stocks = paths.map(part => printedPart(part,supported ? 9 : 7));
  if (!supported) return stocks;
  const occupied = [];
  // The parser orders supports before the models. Give model geometry priority.
  for (let i=stocks.length-1; i>=0; i--) {
    const stock = stocks[i], { x,z,piece } = stock.path;
    if (piece.support) {
      const trimmed = [];
      for (const [u,y,v,w,h,d] of stock.boxes) {
        let lo = y-h/2, hi = y+h/2;
        for (const [left,right,bottom,top,front,back] of occupied) {
          if (x+u+w/2 < left || x+u-w/2 > right || z+v+d/2 < front || z+v-d/2 > back ||
              hi <= bottom || lo >= top) continue;
          if (hi-top > bottom-lo) lo = top;
          else hi = bottom;
        }
        if (hi-lo > .04) trimmed.push([u,(lo+hi)/2,v,w,hi-lo,d]);
      }
      if (trimmed.length) stock.boxes = trimmed;
    }
    // Allow one nozzle width for the change in tangent across the flexed bed.
    const gap = .4;
    for (const [u,y,v,w,h,d] of stock.boxes) {
      occupied.push([x+u-w/2-gap,x+u+w/2+gap,y-h/2-gap,y+h/2+gap,z+v-d/2-gap,z+v+d/2+gap]);
    }
  }
  return stocks;
}
