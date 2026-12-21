import test from 'node:test';
import assert from 'node:assert/strict';
import { definitions } from '../tools/build/definitions.js';
import { Machine } from '../engine/mechanics/machine.js';
import { planGcode } from '../engine/processes/gcode.js';
import { Laser } from '../machines/xtool-d1/simulation/mechanics.js';
import { traceRecord } from '../engine/processes/laser/laser-paths.js';
import { saveSession, restoreSession } from '../website/workshop/session.js';

const mill = () => new Machine(definitions['sherline-5400']);
const laser = () => new Laser(definitions['xtool-d1']);
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-6,a+' vs '+b);
function reload(machine) {
  const saved = new Map();
  globalThis.sessionStorage = { setItem:(k,v)=>saved.set(k,v), getItem:k=>saved.get(k) };
  try {
    saveSession(machine.spec.asset,machine);
    return restoreSession(machine.spec.asset,machine.spec);
  } finally { delete globalThis.sessionStorage; }
}

test('Sherline · loosen before moving the blank or a single T-slot stud', () => {
  const m = mill(), {setup} = m, [stud, other] = setup.clamps;
  const move = () => { m.moveStock(4,5); m.moveStepClamp(stud,-62); };
  move();
  assert.equal(setup.x,0);
  assert.equal(stud.x,-54);
  m.setFixture(1,true);
  m.advance(.2);
  move();
  assert.equal(setup.z,0);
  assert.equal(stud.x,-54);
  m.advance(1);
  move();
  assert.deepEqual([setup.x,setup.z,stud.x,stud.z,other.x],[4,5,-62,-19.05,-54]);
  m.toggle();
  assert.equal(m.running,false);
  const copy=reload(m);
  assert.equal(copy.canPosition,true);
  assert.deepEqual(copy.setup.clamps,setup.clamps);
  assert.deepEqual([copy.setup.x,copy.setup.z],[4,5]);
  m.setFixture(.35);
  m.moveStock(2,1);
  assert.equal(setup.x,2);
  m.moveStepClamp(stud,-55);
  m.setFixture(0,true);
  move();
  m.advance(1);
  move();
  assert.deepEqual([setup.x,setup.z,stud.x,other.x],[2,1,-55,-54]);
  assert.ok(m.secured);
});

test('Sherline · moving the work preserves old cuts and applies the new origin in both modes', () => {
  for (const cnc of [false,true]) {
    const m=mill();
    m.changeTool(m.process.tools[0]);
    m.setCnc(cnc);
    const {stock} = m;
    const at = (x,z) => stock.field[(z+26)/stock.dz*(stock.nx+1)+(x+42)/stock.dx];
    const plunge = () => {
      if (cnc) {
        m.program={source:'G1 Z-1 F120'};
        m.runProgram();
        assert.ok(m.job,m.message);
        m.advance(2);
      } else {
        m.toggle();
        m.advance(.1);
        m.move('Z',m.process.datum(m.blank).Z-1);
        m.advance(.1);
        m.stop();
      }
    };
    plunge();
    assert.ok(at(0,0)<13.1);
    m.setFixture(1);
    m.moveStock(14,-5);
    m.setFixture(0);
    near(m.axes.X.position,0);
    near(m.axes.Y.position,0);
    assert.equal(at(-14,5),14);
    assert.deepEqual(m.process.stockOrigin(m),[14,77.7,23.81]);
    plunge();
    assert.ok(at(-14,5)<13.1 && at(0,0)<13.1);
    m.undo();
    assert.equal(at(-14,5),14);
    assert.ok(at(0,0)<13.1);
    const copy=reload(m);
    assert.deepEqual(copy.stockPoint(),m.stockPoint());
    assert.deepEqual(copy.stock.field,m.stock.field);
  }
});

test('Sherline · shifted clamps block the new swept tool path and hold the correct edge', () => {
  const m=mill();
  m.changeTool(m.process.tools[0]);
  m.setCnc(true);
  m.setFixture(1);
  m.moveStock(20,6);
  m.setFixture(0);
  assert.ok(m.setup.holds(-41,13));
  assert.ok(!m.setup.holds(-41,-14));
  assert.throws(()=>planGcode('G0 X-20 Y-18',m),/clamp/);
  assert.doesNotThrow(()=>planGcode('G0 X34 Y12',m));
  m.move('Y',-18);
  m.move('X',-20);
  assert.match(m.message,/clamp/);
  near(m.axes.X.position,0);
});

const strokes=record=>{
  const result=[];
  traceRecord(record,0,seg=>result.push(seg));
  return result;
};
function line(m) {
  m.settings.custom=[[[-1,0],[1,0]]];
  m.settings.size=100;
  m.settings.mark.speed=600;
  m.toggle();
  m.advance(m.current.until+2);
  assert.equal(m.current.op,'mark');
}

test('D1 · a live drag sweeps across a long line, a paused drag leaves a gap', () => {
  const m=laser();
  line(m);
  const before=m.elapsed, job=m.program;
  m.moveSheet(m.sheet,0,20);
  m.advance(2);
  assert.ok(m.running && m.firing);
  assert.equal(m.program,job);
  near(m.elapsed,before+2);
  assert.deepEqual(m.position,[-10,0]);
  m.stop();
  m.moveSheet(m.sheet,0,-20);
  m.toggle();
  m.advance(1);
  m.endJob();
  const record=m.sheet.history[0];
  const paths=strokes(record);
  assert.equal(paths.length,3);
  near(paths[0].x,-50);
  near(paths[0].u,-30);
  near(paths[0].v,0);
  near(paths[1].y,0);
  near(paths[1].v,-20);
  near(paths[2].y,20);
  near(paths[2].u,0);
  assert.deepEqual(strokes(reload(m).sheet.history[0]),paths);
});

test('D1 · a second sheet starts receiving the current job only when added', () => {
  const m=laser(), a=m.sheet;
  assert.equal(m.addSheet(),undefined);
  line(m);
  m.moveSheet(a,140,0);
  m.advance(1);
  assert.ok(m.running && !m.firing);
  const time=m.elapsed, pose=m.position, b=m.addSheet();
  assert.ok(b && m.running && m.firing);
  assert.equal(m.elapsed,time);
  assert.deepEqual(m.position,pose);
  assert.ok(Math.hypot(...a.position.map((n,i)=>n-b.position[i]))>=190);
  m.advance(1);
  const copy=reload(m);
  assert.equal(copy.sheets.length,2);
  assert.ok(copy.locked && !copy.running);
  near(copy.elapsed,m.elapsed);
  assert.deepEqual(copy.sheet.position,b.position);
  copy.toggle();
  copy.advance(20);
  const [first,second]=copy.sheets;
  assert.equal(first.history.length,1);
  assert.equal(second.history.length,1);
  near(strokes(second.history[0])[0].x,-20-b.position[0]);
  const piece=copy.take();
  assert.ok(piece && copy.onBed && copy.sheet===first);
  assert.equal(copy.sheets.length,1);
});

test('D1 · displaced boards fit together, do not overlap and do not share cuts', () => {
  for (const kind of ['pine','ply']) {
    const m=laser();
    m.load(kind);
    const a=m.sheet;
    m.moveSheet(a,0,-160);
    const b=m.addSheet();
    assert.ok(b);
    m.moveSheet(b,0,-150);
    assert.ok(b.position[1]-a.position[1]>=m.blank.width);
    m.centreDesign();
    m.settings.mode='Cut';
    m.settings.size=36;
    m.toggle();
    m.advance(1000);
    assert.ok(m.through);
    assert.equal(a.history.length,0);
    const disc=m.take();
    assert.ok(disc);
    assert.ok(!m.onMaterial(b.position));
    m.moveSheet(b,25,110);
    assert.ok(!m.onMaterial(b.position));
    assert.ok(m.onMaterial([0,110]));
    const copy=reload(m);
    assert.ok(!copy.onMaterial(b.position));
    assert.ok(copy.onMaterial(a.position));
  }
});

test('D1 · shifting a cut partway never invents a complete circle on either piece', () => {
  const m=laser();
  m.load('pine');
  const a=m.sheet;
  m.settings.mode='Cut';
  m.settings.size=48;
  m.toggle();
  m.advance(m.program.duration*.51);
  m.moveSheet(m.sheet,0,-151);
  m.advance(.2);
  const b=m.addSheet();
  m.advance(1000);
  assert.ok(b && !m.through);
  assert.ok(m.sheets.every(s=>s.contours.every(c=>!c.complete)));
  assert.ok(a.history.length && b.history.length);
  const copy=reload(m);
  assert.deepEqual(copy.sheets.map(s=>s.contours),m.sheets.map(s=>s.contours));
});

test('D1 · a displaced disc and its hole follow the stock through inspection and reload', () => {
  const m=laser();
  m.settings.mode='Cut';
  m.settings.size=40;
  m.moveSheet(m.sheet,-60,30);
  m.aim([-50,45]);
  m.toggle();
  m.advance(1000);
  assert.ok(m.through);
  assert.deepEqual(m.disc.offset,[10,15]);
  m.moveSheet(m.sheet,100,0);
  const copy=reload(m);
  assert.equal(copy.onBed.sheet,copy.sheet);
  assert.ok(copy.onMaterial([110,15]));
  const disc=copy.take();
  assert.deepEqual(disc.stock.laser.settings.offset,[10,15]);
  assert.ok(!copy.onMaterial([110,15]));
  assert.ok(copy.onMaterial([78,0]));
  copy.moveSheet(copy.sheet,10,45);
  assert.ok(!reload(copy).onMaterial([20,60]));
});
