import test from 'node:test';
import assert from 'node:assert/strict';
import spec from '../simulation/definition.js';
import { Laser, machineStatus } from '../simulation/mechanics.js';
import { parseLaserGcode } from '../../../engine/processes/laser/laser-gcode.js';
import { parseVector } from '../../../engine/processes/laser/vectors.js';
import { bounds } from '../../../engine/processes/laser/laser-paths.js';

const outline='G21 G90\nG0 X5 Y5\nM4 S1000\nG1 X45 F300\nY35\nX5\nY5\nM5\n';
const laserFile=(name,text)=>({name,...parseLaserGcode(text,name)});
const svgFile=(name,content)=>({name,...parseVector(
  '<svg width="60mm" height="40mm" viewBox="0 0 60 40">'+content+'</svg>',name)});
function finish(m) {
  m.toggle();
  assert.ok(m.running);
  m.advance(m.program.duration+.01);
  for(let i=0;i<120 && m.jogging;i++) m.advance(1/60);
  assert.ok(!m.jogging);
}

test('D1 · lifting the card blocks offline jobs, a powered XY loop cuts at file speed and preserves its dimensions',()=>{
  const m=new Laser(spec);
  m.load('ply',3);
  m.addDesign(laserFile('part.gc',outline));
  m.settings.cut={speed:24000,power:1,passes:1};
  m.toggleCard();
  m.advance(.6);
  assert.equal(m.cardPosition,0);
  assert.equal(machineStatus(m).state,'blocked');
  m.toggle();
  assert.ok(!m.running);
  m.toggleCard();
  m.advance(.6);
  m.toggle(true);
  assert.ok(!m.running);
  m.toggle();
  m.toggleCard();
  assert.ok(m.cardInserted);
  const cuts=m.program.segments.filter(s=>s.op==='cut');
  assert.equal(cuts.length,4);
  assert.equal(cuts[0].profile.power,100);
  assert.equal(cuts[0].until-cuts[0].time,8);
  m.advance(2);
  const copy=new Laser(spec);
  copy.restore(JSON.parse(JSON.stringify(m.snapshot())));
  assert.ok(copy.locked && !copy.running);
  assert.equal(copy.files[0].name,'part.gc');
  finish(copy);
  const [part]=copy.parts.items;
  assert.equal(part.stock.spec.label,'Cutout');
  assert.deepEqual([part.stock.spec.length,part.stock.spec.width],[39.75,29.75]);
  assert.equal(copy.onMaterial([0,0]),false);
  assert.equal(copy.onMaterial([21,0]),true);
  assert.ok(Math.abs(copy.position[0])===215 && copy.position[1]===-174);
});

test('D1 · open strokes score, repeated closed G-code laps accumulate and release once',()=>{
  const m=new Laser(spec);
  m.addDesign(laserFile('two.nc','G0 X7 Y7\nM3 S200\nG1 X10 F1200\nM5\n'+outline.repeat(2)));
  finish(m);
  assert.equal(m.parts.items.length,0);
  assert.ok(m.contours[0].depth.every(d=>d>0 && d<10));
  assert.match(machineStatus(m).message,/No part/);
  m.addDesign(laserFile('three.gcode',outline.repeat(3)));
  finish(m);
  assert.equal(m.parts.items.length,1);
  assert.equal(m.files.length,1);
  assert.ok(m.undo());
  assert.ok(m.onMaterial([0,0]));
  assert.equal(m.parts.items.length,0);
});

test('D1 · switching between samples and imports preserves native dimensions and undoes both cutouts together',()=>{
  const m=new Laser(spec);
  m.addDesign(svgFile('pair.svg','<rect width="15" height="20"/><rect x="30" width="15" height="20"/>'));
  m.selectDesign('Compass');
  assert.equal(m.settings.size,146);
  m.selectDesign('pair.svg');
  m.setMode('Cut');
  const {left,right,top,bottom}=bounds(m.settings);
  assert.ok(Math.abs(right-left-45)<.001 && Math.abs(bottom-top-20)<.001);
  finish(m);
  assert.equal(m.parts.items.length,2);
  assert.equal(m.onMaterial([0,0]),true);
  assert.equal(m.onMaterial([15,0]),false);
  assert.equal(m.onMaterial([-15,0]),false);
  m.parts.remove(m.parts.items[0]);
  assert.ok(m.undo());
  assert.equal(m.parts.items.length,0);
  assert.equal(m.contours.length,0);
});

test('D1 · open and clipped vector paths leave marks without false releases',()=>{
  for(const [shape,x] of [['<polyline points="0,0 25,0 25,25"/>',0],['<rect width="25" height="25"/>',90]]) {
    const m=new Laser(spec);
    m.addDesign(svgFile('open.svg',shape));
    m.setMode('Cut');
    m.aim([x,0]);
    finish(m);
    assert.ok(m.done && !m.through && !m.parts.items.length);
    assert.equal(m.position[0],x,'partial cuts keep their starting point');
  }
});
