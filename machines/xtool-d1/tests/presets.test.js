import test from 'node:test';
import assert from 'node:assert/strict';
import spec from '../simulation/definition.js';
import { Laser, media, recipe, cutPlane, focusError, penetration } from '../simulation/mechanics.js';

for(const mode of ['Cut','Both']) {
  test('D1 · '+mode+' presets reach the underside on every thickness in either selection order',()=>{
    for(const [id,{heights}] of Object.entries(media)) for(const height of heights) {
      for(const modeFirst of [true,false]) {
        const label=[id,height,modeFirst?'mode first':'stock first'].join(' ');
        const m=new Laser(spec);
        if(modeFirst) m.setMode(mode);
        m.load(id);
        if(m.sheet.height!==height) m.load(id,height);
        if(!modeFirst) m.setMode(mode);
        const {cut}=m.settings;
        assert.equal(focusError(m.settingsFor(m.sheet),'cut'),0,label);
        assert.equal(m.estimate('cut'),height,label);
        assert.ok(cut.passes<=20 && penetration(id,cut,cut.passes-1)<height,label);
        m.timeScale=100;
        m.toggle();
        const frames=Math.ceil(m.program.duration*60/m.timeScale)+1;
        for(let i=0;i<frames && m.running;i++) m.advance(1/60);
        assert.equal(m.running,false,label);
        assert.equal(m.contours.length,1,label);
        assert.ok(m.contours[0].depth.every(d=>d===height),label);
        assert.equal(m.contours[0].remaining,0,label);
      }
    }
  });
}

test('D1 · preset focus follows the layer, manual plate and gauge adjustments persist',()=>{
  const m=new Laser(spec);
  m.load('ply',18);
  const s=m.settings;
  assert.equal(s.plate,0);
  m.setMode('Both');
  assert.equal(s.plate,cutPlane(18));
  m.setMode('Engrave');
  assert.equal(focusError(s,'mark'),0);
  m.setMode('Cut');
  m.toggleClamp();
  m.setPlate(2);
  m.toggleClamp();
  m.setMode('Engrave');
  assert.equal(s.plate,2);
  m.applyPreset();
  assert.equal(s.plate,0);
  m.toggleClamp();
  m.setLift(1.5);
  m.toggleClamp();
  m.setMode('Cut');
  assert.equal(s.lift,1.5);
  assert.equal(s.plate,0);
  assert.ok(m.estimate('cut')<18);
  m.applyPreset();
  assert.equal(focusError(s,'cut'),0);
  assert.equal(m.estimate('cut'),18);
});

test('D1 · keep manual layer settings until the operator requests an active-layer preset',()=>{
  const m=new Laser(spec);
  m.load('pine');
  const s=m.settings;
  assert.deepEqual(s.cut,{power:100,speed:700,passes:4});
  s.mark.power=36;
  s.cut.passes=2;
  s.air=false;
  m.setMode('Cut');
  m.load('pine',25);
  assert.equal(s.mark.power,36);
  assert.equal(s.cut.passes,2);
  assert.equal(s.air,false);
  m.applyPreset();
  assert.deepEqual(s.cut,recipe('pine',25).cut);
  assert.equal(s.mark.power,36);
  assert.equal(s.air,true);
  s.cut.power=72;
  m.setMode('Engrave');
  m.applyPreset();
  assert.equal(s.cut.power,72);
  assert.deepEqual(s.mark,recipe('pine').mark);
  m.setMode('Both');
  m.applyPreset();
  assert.equal(s.cut.power,100);
  m.load('ply',12);
  m.setMode('Engrave');
  m.undo();
  assert.equal(s.mode,'Both');
  assert.equal(s.plate,cutPlane(25));
  assert.deepEqual(s.cut,recipe('pine',25).cut);
});

test('D1 · a running or paused job holds its layer settings and focus',()=>{
  const m=new Laser(spec);
  m.load('pine',15);
  m.setMode('Cut');
  m.settings.cut.power=27;
  m.toggle();
  for(const pause of [false,true]) {
    if(pause) m.stop();
    m.setMode('Engrave');
    m.applyPreset();
    assert.equal(m.settings.mode,'Cut');
    assert.equal(m.settings.plate,cutPlane(15));
    assert.equal(m.settings.cut.power,27);
  }
});
