// Manual extrusion in the build plate's frame (mm, Y up). Samples run
// from the oldest plastic to the nozzle. Only the hot end can be drawn
// out or peeled. Landed, cold samples never follow a subsequent jog.
import { clamp } from '../../mechanics/mechanics.js';
import { validFilament } from './filament.js';

export const manualFeedRate = 4; // mm/s of 1.75 mm stock

export function nozzlePoint(printer) {
  const { X,Y,Z } = printer.axes;
  return { x:X.position-128, y:Z.position, z:128-Y.position-printer.overtravel };
}

export function newStrand(job, phase) {
  return { diameter:job.diameter, filament:job.filament, phase, length:0,
    time:0, age:0, falling:false, resting:false, tip:job.tip,
    points:[], blobs:[], landed:0, cold:0, pull:0, slip:0 };
}

const distance = (a,b) => Math.hypot(b.x-a.x,b.z-a.z);
const area = s => Math.PI*(s.diameter/2)**2;
const peelSpeed = s => Math.max(95,2.4*manualFeedRate*(1.75/s.diameter)**2);

// With no support below the orifice, excess strand buckles into loose
// loops. Moving across the bed consumes that slack and straightens it.
function land(s, p, previous) {
  const step = previous ? p.d-previous.d : 0;
  const slack = step ? clamp(1-distance(p,s.lastContact)/step,0,1) : 0;
  s.lastContact = { x:p.x, z:p.z };
  const r = 3.5 + 1.2*Math.sin(.084*p.d) + .6*Math.cos(.19*p.d);
  s.phase += step*slack/r;
  s.pile = ((s.pile || 0) + step/44)*slack;
  p.x += slack*(r*Math.cos(s.phase) + 1.6*Math.sin(.038*p.d));
  p.z += slack*(r*Math.sin(s.phase) + 1.4*Math.cos(.055*p.d));
  p.y = p.h + s.diameter*(s.pile + slack*.4*(1-Math.cos(s.phase*2.3)));
  s.landed++;
}

// Use extruded volume / distance for the bead cross-section. At very
// low speed the excess pools into a flattened drop instead of an
// arbitrarily wide line. The pool stays where the nozzle paused.
function press(s, p, travel, length) {
  const r = s.diameter/2;
  const volume = area(s)*length;
  const section = volume/Math.max(.001,travel);
  p.h = clamp(Math.max(p.y/2,section/(Math.PI*3*r)),.2*r,1.6*r);
  p.y = p.h;
  p.w = clamp(section/(Math.PI*p.h),r*.45,r*3);
  p.stuck = true;
  const extra = volume - Math.PI*p.h*p.w*travel;
  if (extra > .00001) {
    let blob = s.blobs.at(-1);
    if (!blob || s.time-blob.time > s.cool || distance(blob,p) > Math.max(2*r,blob.w*.7)) {
      blob = { x:p.x, z:p.z, volume:0, born:s.time };
      s.blobs.push(blob);
    }
    blob.volume += extra;
    // An oblate ellipsoid. Rise beside the tip as the footprint grows.
    blob.h = Math.max(p.h,Math.cbrt(blob.volume*.025));
    blob.w = Math.sqrt(3*blob.volume/(4*Math.PI*blob.h));
    blob.time = s.time;
  }
  s.lastContact = { x:p.x,z:p.z };
  s.landed++;
}

// A fast pull strips the still-soft end. Older bonds resist the pull.
// The peeled tail lifts, trails the tip, then drops back as loose waste.
function peel(s, dx, dz) {
  const travel = Math.hypot(dx,dz);
  for (let i=s.landed-1; i>=s.cold; i--) {
    const p = s.points[i];
    if (!p.stuck && !p.loose) continue;
    const soft = clamp(1-(s.time-p.time)/s.cool,0,1);
    p.stuck = false;
    p.loose = true;
    // Tension drags the tail along the sweep. Released slack buckles
    // across it. Limit lateral deflection as the material stiffens.
    const curl = Math.sin(p.d*.62+s.phase);
    const recoil = Math.min(soft*travel*.2, 2.8-(p.recoil || 0));
    p.recoil = (p.recoil || 0)+recoil;
    const bend = recoil*curl/Math.max(travel,.001);
    p.x += dx*soft*.75 - dz*bend;
    p.z += dz*soft*.75 + dx*bend;
    p.h = p.w = Math.min(p.w,s.diameter/2);
    p.lift = Math.max(p.lift || 0, soft*s.diameter*(1+curl));
    p.y = Math.max(p.h,p.y + soft*travel*.35);
    p.y = Math.min(p.y,4*soft+p.h);
  }
  for (let i=s.blobs.length-1; i>=0; i--) {
    const b = s.blobs[i];
    if (s.time-b.born >= s.cool) break;
    const drag = .45*(1-(s.time-b.born)/s.cool);
    b.x += dx*drag;
    b.z += dz*drag;
  }
}

function settle(s, dt) {
  // Frozen samples form a prefix. Keep updates proportional to the
  // length of the soft section even after a long trail on the bed.
  for (let i=s.cold; i<s.landed; i++) {
    const p = s.points[i];
    if (p.loose) p.y = Math.max(p.h+(p.lift || 0),p.y-dt*25);
    if (s.time-p.time >= s.cool) {
      if (p.loose) p.y = p.h+(p.lift || 0);
      s.cold = i+1;
    }
  }
}

function step(s, tip, length, dt) {
  const dx = tip.x-s.tip.x, dz = tip.z-s.tip.z;
  const travel = Math.hypot(dx,dz), r = s.diameter/2;
  const close = tip.y <= s.diameter*1.5;
  s.time += dt;
  settle(s,dt);
  // Accumulate excess draw in mm, so a single sub-pixel pointer
  // fluctuation does not break adhesion. Keep slipping until slowed.
  const limit = peelSpeed(s)*dt;
  s.pull = clamp(s.pull+Math.hypot(travel,Math.max(0,tip.y-s.tip.y))-limit,0,4);
  if (s.pull > 1.5) s.slip = .1;
  else s.slip = Math.max(0,s.slip-dt);
  if (s.slip) peel(s,dx,dz);

  // Carry each sample down from the nozzle at the outflow speed. The
  // hot section bends with the head. Cool plastic retains the bends
  // made earlier. The newest point is always exactly at the orifice.
  const end = s.points.length;
  for (let i=s.landed; i<end; i++) {
    const p = s.points[i];
    const soft = Math.max(0,1-(s.time-p.time)/s.cool);
    const follow = 1-Math.exp(-dt*8*soft);
    p.x += (tip.x-p.x)*follow;
    p.z += (tip.z-p.z)*follow;
    p.y = tip.y-(s.length+length-p.d);
    if (p.y <= r || close) land(s,p,s.points[i-1]);
  }
  s.length += length;
  const p = { ...tip, w:r, h:r, time:s.time, d:s.length };
  if (close) {
    if (s.slip) {
      p.loose = true;
      p.y = p.h = p.w = r*Math.sqrt(clamp(length/Math.max(travel,.001),.16,1));
      s.landed++;
      s.lastContact = { x:p.x,z:p.z };
    } else press(s,p,travel,length);
  }
  s.points.push(p);
  s.tip = tip;
}

export function drawStrand(s, tip, length, dt, printer) {
  // Estimated soft interval, not a calibrated material curve. Thicker,
  // hotter strands cool more slowly. Part cooling shortens the interval.
  s.cool = clamp(.4*(s.diameter/.46)*(printer.nozzle/220)/(1+printer.fan/100),.12,1);
  const start = s.tip;
  if (!s.points.length) {
    const r = s.diameter/2;
    const first = { ...start, w:r, h:r, time:0, d:0 };
    if (start.y <= 3*r) {
      first.stuck = true;
      first.y = first.h = clamp(start.y/2,.2*r,r);
      s.landed++;
      s.lastContact = { x:start.x,z:start.z };
    }
    s.points.push(first);
  }
  // Interpolate the complete sweep, including a large typed jog or
  // time-lapse step, rather than depositing it all at the destination.
  const steps = Math.ceil(Math.max(length/.8,distance(start,tip)/1.5,Math.abs(start.y-tip.y)/2,1));
  for (let i=1; i<=steps; i++) {
    const t = i/steps;
    step(s,{ x:start.x+(tip.x-start.x)*t, y:start.y+(tip.y-start.y)*t,
      z:start.z+(tip.z-start.z)*t },length/steps,dt/steps);
  }
}

export function relaxStrand(s, seconds, tip) {
  if (seconds <= 0) return;
  if (tip && !s.age && s.cold < s.landed && s.tip.y <= 1.5*s.diameter) {
    const draw = Math.hypot(distance(s.tip,tip),Math.max(0,tip.y-s.tip.y));
    if (draw > 1.5 + peelSpeed(s)*seconds)
      peel(s,tip.x-s.tip.x,tip.z-s.tip.z);
  }
  s.time += seconds;
  settle(s,seconds);
  if (!s.falling) return;
  const drop = 9810*seconds*(s.age+seconds/2);
  s.age += seconds;
  for (let i=s.landed; i<s.points.length; i++) {
    const p = s.points[i];
    p.y -= drop;
    if (p.y <= p.h) land(s,p,s.points[i-1]);
  }
  if (s.landed === s.points.length) {
    s.resting = true;
    s.falling = false;
  }
}

export function restoreStrand(s, printer) {
  if (!s || !validFilament(s.filament) || ![s.length,s.diameter,s.age].every(Number.isFinite) ||
      s.length <= 0 || s.length >= 1000 || s.diameter < .2 || s.diameter > 1 || s.age < 0) return;
  // Older snapshots only recorded a stationary extrusion and its length.
  if (!s.points && Number.isFinite(s.x) && Number.isFinite(s.z)) {
    const tip = { x:s.x, y:printer.axes.Z.position, z:s.z };
    const strand = newStrand({ ...s, tip },0);
    drawStrand(strand,tip,s.length,s.length*(s.diameter/1.75)**2/manualFeedRate,printer);
    strand.falling = s.resting || s.falling;
    relaxStrand(strand,s.resting ? 1 : s.age);
    return strand;
  }
  if (!Array.isArray(s.points) || s.points.length < 2 || !Array.isArray(s.blobs) ||
      !Number.isInteger(s.landed) || !Number.isInteger(s.cold) || s.cold < 0 ||
      s.landed < s.cold || s.landed > s.points.length ||
      ![s.time,s.cool,s.phase,s.pull,s.slip,s.tip?.x,s.tip?.y,s.tip?.z].every(Number.isFinite) ||
      !s.points.every(p => p && [p.x,p.y,p.z,p.w,p.h,p.d,p.time].every(Number.isFinite)) ||
      !s.blobs.every(b => b && [b.x,b.z,b.w,b.h,b.volume,b.time].every(Number.isFinite))) return;
  for (const b of s.blobs) b.born ??= b.time;
  return s;
}
