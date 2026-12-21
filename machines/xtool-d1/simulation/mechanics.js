import { packJob, unpackJob } from './session.js';
import { Axis, Stepper, clamp } from '../../../engine/mechanics/mechanics.js';
import { insideCut, overlaps, sameCut } from '../../../engine/processes/laser/contours.js';
import { panel } from './routes.js';
import { LooseParts } from '../../../engine/physics/parts.js';
import { place, vacant, touches } from './placement.js';
import { plan, anchorPoint, historyPlan, sectors, trackSheet, traceRecord } from '../../../engine/processes/laser/laser-paths.js';

// Published through-cut endpoints, not validated machine settings.
// [feed in mm/min, depth in mm, passes, fraction of 40 W]. The cork datum
// scales a reported 20 W, 80% trial by optical power. See machines/xtool-d1/README.
export const media = {
  cork: {name:'IKEA HEAT · cork', length:190, width:190, round:true, heights:[10],
    limit:10, falloff:4, tests:[[1800,1.5,3,.4]], mark:[19,9600], cut:[100,300,5]},
  pine: {name:'Pine board',length:320,width:215,heights:[10,15,17,25,40],
    limit:40, falloff:18, tests:[[300,17,2.5,1],[600,17,4.5,1],[700,10,4,1]], mark:[25,10800], cut:[100,700,4]},
  ply: {name:'Poplar plywood',length:300,width:210,heights:[6,3,12,18],
    limit:18, falloff:12, tests:[[300,18,6,1]], mark:[20,13800], cut:[100,300,2]},
};

// Calibrate an energy budget for each measured feed. Logarithmic depth
// models attenuation inside a kerf. Beyond the measured feeds, scale by
// energy per unit length, never beyond the material's tested envelope.
export function penetration(material,{power,speed},passes,air=true,lift=0) {
  const {tests,limit,falloff}=media[material];
  if(!(speed>0 && passes>0 && power>0)) return 0;
  const rate=([feed,d,n,f])=>Math.expm1(d/falloff)*feed/(n*f);
  const hi=tests.findIndex(t=>t[0]>=speed);
  let k=rate(tests[hi<0?tests.length-1:hi]);
  if(hi>0) {
    const lo=tests[hi-1];
    k=rate(lo)+(k-rate(lo))*(speed-lo[0])/(tests[hi][0]-lo[0]);
  }
  const dose=k/speed*passes*clamp(power/100,0,1)*(air?1:.68)/(1+(lift/2.6)**2);
  return Math.min(limit,falloff*Math.log1p(dose));
}

// The 40 W manual illustrates scale 3 at 15 mm. This is a proxy for
// deeper focusing in thick stock. Reference depths assume suitable focus.
export function cutPlane(height) {
  return height<=10?0:Math.min(4,Math.round(height/5));
}
export function focusError(s,op) {
  const target=op==='cut'?(s.cutPlane??0):0;
  return s.lift-(s.plate??0)+target;
}

// Relative surface heat against the simulation preset. Less airflow can
// scorch the surface even while the material below cuts less efficiently.
export function heatLoad(material,settings,op,pass=settings[op].passes) {
  const [power,feed,count=1]=media[material][op];
  const layer=settings[op];
  const energy=(layer.power/power)*(feed/layer.speed);
  const retained=1+.16*Math.max(0,pass-count);
  const focus=1/(1+(focusError(settings,'mark')/2.6)**2);
  return energy*retained*focus*(settings.air?1:1.27);
}

export function scorching(heat) {
  return 1-Math.exp(-Math.max(0,heat-1)*.72);
}

export function recipe(id,height=media[id].heights[0]) {
  const {mark,cut,tests}=media[id];
  const layer={power:cut[0],speed:cut[1],passes:1};
  // Keep the reference feed for thin stock. For deeper cuts use the
  // slowest calibrated feed and solve for whole passes in the simulator.
  if(penetration(id,layer,cut[2])<height) layer.speed=Math.min(layer.speed,tests[0][0]);
  while(layer.passes<20 && penetration(id,layer,layer.passes)<height) layer.passes++;
  return {mark:{power:mark[0],speed:mark[1],passes:1},cut:layer};
}

function presetPlate(mode,plane) {
  return mode==='Engrave'?0:plane;
}

function followsPreset(sheet,cut) {
  const ref=recipe(sheet.material,sheet.height).cut;
  return cut.speed===ref.speed && cut.power===ref.power && cut.passes===ref.passes;
}

export function machineStatus(model) {
  if (!model.powered) return { state:'off', message:'Switch on the laser' };
  if (model.reading) return { state:'loading', message:'Reading laser file…' };
  if (model.settings.gcode && !model.cardReady) return { state:'blocked', message:model.cardInserted?'Inserting card':'Insert microSD card' };
  if (model.running || model.jogging) return { state:'running', message:model.status };
  if (model.focusLoose) return { state:'blocked', message:'Tighten the head clamp' };
  if (model.focus) return { state:'blocked', message:'Fold the focus arm' };
  if (model.arm) return { state:'blocked', message:'Folding the focus arm' };
  if (model.taken) return { state:'blocked', message:'Load a new blank' };
  if (model.locked) return { state:'paused', message:'Resume or stop the job' };
  if (model.done) {
    const last = model.sheet.history.at(-1);
    if(last.released?.length) {
      const free=model.parts.items.some(p=>last.released.includes(p.id));
      return {state:'complete',message:free?'Cut through · Drag part':'Cut through'};
    }
    if (last.elapsed >= historyPlan(last).duration) {
      if(last.cut) return {state:'complete',message:'No part released · Check cut'};
      return { state:'complete', message:model.canTake ? 'Piece ready to take' : 'Job complete' };
    }
    return { state:'ready', message:'Partial job saved' };
  }
  return { state:'ready', message:model.status };
}

class Sheet {
  constructor(material,height,spot,position=[0,0]) {
    Object.assign(this,{material,height,spot,position,history:[],removed:[],contours:[]});
  }
  get blank() { return media[this.material]; }
  snapshot() {
    const {material,height,spot,position,history,removed,run}=this;
    return {material,height,spot,position,history,removed,run};
  }
  fits([x,y],size=0) {
    const {round,length,width}=this.blank;
    return round ? Math.hypot(x,y)+size/2<=length/2 :
      Math.abs(x)+size/2<=length/2 && Math.abs(y)+size/2<=width/2;
  }
  covers([x,y]) {
    const [a,b]=this.position;
    return this.fits([x-a,y-b]) && !this.contours.some(c=>c.removed && insideCut(c,x-a,y-b));
  }
}

export class Laser {
  constructor(spec) {
    this.spec=spec;
    this.axes=Object.fromEntries(spec.axes.map(axis=>[axis.id,new Axis(axis)]));
    this.steppers=Object.fromEntries(spec.axes.map(axis=>[axis.id,new Stepper(this.axes[axis.id],axis.divisions)]));
    this.jogSpeed=100;
    this.centre=spec.axes.map(axis=>axis.limits[1]/2);
    this.park=spec.axes.map((axis,i)=>axis.initial-this.centre[i]);
    this.parts=new LooseParts([
      {boxes:[[0,-8,0,4000,16,4000]]},
      {replaceMesh:true,boxes:[[0,panel.top/2,panel.z,panel.side,panel.top,panel.side]]},
    ]);
    this.files=[];
    this.cardInserted=true;
    this.cardPosition=1;
    this.jogSize=10;
    this.timeScale=1;
    this.clock=this.smoke=0;
    this.powered=true;
    this.settings={design:'Rosette',mode:'Engrave',size:146,offset:[0,0],air:true,lift:0,plate:0,frameSpeed:120};
    this.anchor='Centre';
    this.alignment=true;
    this.spot=false;
    this.spotPower=1;
    this.sheets=[];
    this.undoStack=[];
    this.load('cork');
  }
  // A single exposure can cross several moving blanks. Keep completed
  // records by reference, never the live stroke, toolpath or GPU textures.
  checkpoint({replacement=false, exposure=false, released=[]}={}) {
    const {mode,mark,cut,lift,plate,cutPlane}=this.settings;
    this.undoStack.push({
      selected:this.sheets.indexOf(this.sheet), exposure, released,
      recipe:replacement ? structuredClone({mode,mark,cut,lift,plate,cutPlane}) : null,
      sheets:(this.taken ? [this.sheet] : this.sheets).map(sheet=>({
        material:sheet.material,height:sheet.height,spot:sheet.spot,position:[...sheet.position],
        history:sheet.history.slice(),removed:sheet.removed.slice(),
      })),
    });
    if(this.undoStack.length>8) this.undoStack.shift();
  }
  get undoReason() {
    if(this.locked) return 'Stop the job first';
    if(this.parts.grip) return 'Release the held part';
    return this.undoStack.length ? '' : 'No material change available to undo';
  }
  get canUndo() {return !this.undoReason;}
  undo() {
    if(!this.canUndo) return false;
    const {selected,exposure,released,recipe,sheets}=this.undoStack.pop();
    this.haltFeed();
    this.spot=false;
    this.smoke=0;
    // New sheet identities force the renderer to rebuild the burn maps.
    // A single exposure can cut several parts out of several sheets.
    for(const part of this.parts.items.slice()) if(released.includes(part.id)) this.parts.remove(part);
    if(recipe) Object.assign(this.settings,recipe);
    const restored=sheets.map((sheet,i)=>{
      // Undo a burn where the user has put the sheet since that exposure.
      if(exposure) sheet.position=this.sheets[i].position;
      return this.restoreSheet(sheet);
    });
    this.sheets=selected<0?[]:restored;
    this.sheet=restored[Math.max(0,selected)];
    return true;
  }
  resetMaterial() {
    if(!this.locked) this.load(this.sheet.material,this.sheet.height);
  }
  replacement(material) {
    const others=this.sheets.filter(s=>s!==this.sheet);
    if(!others.length) return [0,0];
    const centreZ=this.spec.laser.centreZ;
    return place(this.sheet.position,media[material],others,centreZ) ?? vacant(media[material],others,centreZ);
  }
  load(material=this.sheet.material,height=media[material].heights[0]) {
    if(this.running || !media[material]?.heights.includes(height)) return;
    const position=this.replacement(material);
    if(!position) return;
    const index=this.sheets.indexOf(this.sheet);
    this.endJob();
    if(this.sheet) this.checkpoint({replacement:true});
    const s=this.settings;
    if(this.sheet?.material!==material) Object.assign(s,recipe(material,height));
    else if(this.sheet.height!==height && followsPreset(this.sheet,s.cut)) {
      s.cut=recipe(material,height).cut;
    }
    this.sheet=new Sheet(material,height,this.spec.laser.spot,position);
    if(index<0) this.sheets.push(this.sheet);
    else this.sheets[index]=this.sheet;
    s.lift=0;
    s.cutPlane=cutPlane(height);
    s.plate=presetPlate(s.mode,s.cutPlane);
    this.smoke=0;
    this.reset();
  }
  setMode(mode) {
    if(this.locked || !['Engrave','Cut','Both'].includes(mode)) return;
    const s=this.settings;
    // Only follow the mode while the operator has left focus at its preset.
    if(s.lift===0 && s.plate===presetPlate(s.mode,s.cutPlane)) {
      s.cutPlane=cutPlane(this.sheet.height);
      s.plate=presetPlate(mode,s.cutPlane);
    }
    s.mode=mode;
  }
  applyPreset() {
    if(this.locked) return;
    const s=this.settings, {material,height}=this.sheet;
    const {mark,cut}=recipe(material,height);
    if(s.mode!=='Cut') s.mark=mark;
    if(s.mode!=='Engrave') s.cut=cut;
    s.air=true;
    s.lift=0;
    s.cutPlane=cutPlane(height);
    s.plate=presetPlate(s.mode,s.cutPlane);
  }
  get cardReady() {return this.cardInserted && this.cardPosition===1;}
  toggleCard() {
    if(this.locked || this.reading) return;
    this.cardInserted=!this.cardInserted;
  }
  selectDesign(name) {
    if(this.locked) return;
    const s=this.settings, file=this.files.find(f=>f.name===name);
    if(!s.file) this.sampleSize=s.size;
    s.custom=file?.paths;
    s.gcode=file?.strokes?file:undefined;
    s.file=file?.name;
    s.size=file?.size??this.sampleSize??146;
    if(!file) s.design=name;
    if(s.gcode) this.setMode('Cut');
  }
  addDesign(file) {
    if(this.locked) return;
    // The card holds one machine job. Vector designs remain selectable.
    this.files=this.files.filter(f=>f.name!==file.name && !(file.strokes && f.strokes));
    this.files.push(file);
    this.selectDesign(file.name);
  }
  get blank() {return this.sheet.blank;}
  get contours() {return this.sheet.contours;}
  get taken() {return !this.sheets.length;}
  get newPosition() {
    if(this.taken || this.sheets.some(s=>s.fits(s.position))) return;
    return vacant(this.blank,this.sheets,this.spec.laser.centreZ);
  }
  addSheet() {
    const position=this.newPosition;
    if(!position) return;
    this.checkpoint();
    const {material,height,spot}=this.sheet;
    this.sheet=new Sheet(material,height,spot,position);
    this.sheets.push(this.sheet);
    if(this.program && !this.program.frame) this.beginRecord(this.sheet);
    return this.sheet;
  }
  moveSheet(sheet, x, y) {
    if(!this.sheets.includes(sheet) || !Number.isFinite(x) || !Number.isFinite(y)) return;
    this.sheet=sheet;
    const others=this.sheets.filter(s=>s!==sheet);
    const [u,v]=sheet.position;
    // Resolve small steps against neighbours so a rapid pointer jump
    // cannot swap two pieces by passing right through the other one.
    const steps=others.length?Math.ceil(Math.min(100,Math.hypot(x-u,y-v)/10)):1;
    for(let i=1;i<=steps;i++) {
      const [a,b]=sheet.position;
      const p=place([a+(x-u)/steps,b+(y-v)/steps],sheet.blank,others,this.spec.laser.centreZ);
      if(!p) break;
      sheet.position=p;
    }
    if(!this.running && sheet.run) trackSheet(sheet.run,sheet.position,this.elapsed);
  }
  get onBed() {
    if(this.taken) return null;
    const {name:material,length,width}=this.blank;
    const label=this.sheet.removed.length?'Offcut':'Workpiece';
    return {live:true,sheet:this.sheet,stock:{spec:{material,length,width,height:this.sheet.height,label}}};
  }
  get surface() {return this.spec.laser.bed+this.sheet.height;}
  // A single head clears the tallest workpiece. Selecting a neighbour
  // never teleports the head or changes focus during an exposure.
  get focusHeight() {return Math.max(this.sheet.height,...this.sheets.map(s=>s.height));}
  get foot() {return this.spec.laser.bed+this.focusHeight+5+focusError(this.settings,'mark');}
  settingsFor(sheet) {
    return {...this.settings,lift:this.settings.lift+this.focusHeight-sheet.height,cutPlane:cutPlane(sheet.height)};
  }
  get locked() {return !!this.program;}
  get done() {return !this.locked && this.sheet.history.length>0;}
  get jogging() {return this.steppers.X.moving || this.steppers.Y.moving;}
  get busy() {return this.cardPosition!==Number(this.cardInserted) || this.running || this.jogging || this.parts.active || this.smoke>0 || this.arm!==+this.focus;}
  get progress() {return this.program?this.elapsed/this.program.duration:0;}
  get current() {return this.program?.segments[this.index];}
  get firing() {return this.running && ['mark','cut'].includes(this.current?.op) && this.onMaterial(this.position);}
  get adjustable() {return !this.locked && !this.focus && !this.arm && !this.focusLoose;}
  get ready() {return !this.reading && (!this.settings.gcode || this.cardReady) && !this.jogging && this.powered && !this.taken && !this.focus && !this.arm && !this.focusLoose;}
  get status() {
    if(!this.powered) return 'Power off';
    if(this.jogging) return this.parking?'Clearing head':'Jogging';
    if(this.focusLoose) return 'Lock head';
    if(this.focus) return 'Fold focus arm';
    if(this.taken) return 'On bench';
    if(!this.running) {
      if(this.program) return 'Paused';
      if(this.through) return 'Cut through';
      return this.done?'Ready · '+this.sheet.history.length+' saved':'Ready';
    }
    const {op,pass}=this.current;
    if(this.program.frame) return 'Framing';
    if(op==='travel') return 'Travelling';
    if(op==='park') return 'Returning';
    if(this.settings.gcode) return op==='mark'?'Scoring':'Cutting';
    return (op==='mark'?'Engraving ':'Cutting ')+pass+'/'+this.settings[op].passes;
  }
  estimate(op,n=this.settings[op].passes) {
    const s=this.settingsFor(this.sheet);
    return Math.min(this.sheet.height,penetration(this.sheet.material,s[op],n,s.air,focusError(s,op)));
  }
  get disc() {return this.contours.find(c=>c.complete&&!c.removed)??this.contours[this.sheet.removed.at(-1)];}
  get through() {return !!this.disc;}
  get canTake() {return !this.taken && this.done && !this.sheet.removed.length;}
  get position() {return [this.axes.X.position-this.centre[0],this.axes.Y.position-this.centre[1]];}
  get crossY() {return this.alignment?this.spec.laser.crossY:0;}
  get pointer() {
    const [x,y]=this.position;
    return [x,y+this.crossY];
  }
  get origin() {
    const [x,y]=this.pointer,[a,b]=anchorPoint(this.settings,this.anchor);
    return [x-a,y-b];
  }
  fits([x,y],size=this.settings.size) {
    const [a,b]=this.sheet.position;
    return this.sheet.fits([x-a,y-b],size);
  }
  sheetAt(point) {return this.sheets.find(s=>s.covers(point));}
  onMaterial(point) {return !!this.sheetAt(point);}
  positionAt([x,y]) {
    this.axes.X.moveTo(this.centre[0]+x);
    this.axes.Y.moveTo(this.centre[1]+y);
  }
  aim([x,y]) {
    if(!this.adjustable) return;
    this.haltFeed();
    this.positionAt([x,y-this.crossY]);
  }
  centreDesign() {
    this.aim(anchorPoint(this.settings,this.anchor).map((n,i)=>n+this.sheet.position[i]));
  }
  move(id,value) {
    if(!this.adjustable) return;
    this.haltFeed();
    this.axes[id].moveTo(value);
  }
  haltFeed() {
    this.parking=false;
    for(const stepper of Object.values(this.steppers)) stepper.stop();
  }
  command(id,value,dir=0) {
    if(this.powered && this.adjustable) this.steppers[id].command(value,dir);
  }
  jog(id,dir,repeat=false) {
    const motor=this.steppers[id],axis=this.axes[id];
    const from=!repeat && motor.moving && motor.jogDirection===dir?motor.target*axis.quantum:axis.position;
    this.command(id,from+dir*this.jogSize,dir);
  }
  toggleFocus() {
    if(this.locked) return;
    this.haltFeed();
    this.focus=!this.focus;
  }
  toggleClamp() {
    if(this.locked) return;
    this.haltFeed();
    this.focusLoose=!this.focusLoose;
  }
  setPlate(value) {
    if(!this.locked && this.focusLoose) this.settings.plate=clamp(Math.round(value),0,4);
  }
  setLift(value) {
    if(!this.locked && this.focusLoose) this.settings.lift=clamp(Math.round(value*10)/10,0,12);
  }
  switchPower() {
    this.haltFeed();
    this.endJob();
    this.spot=false;
    this.powered=!this.powered;
  }
  toggle(frame=false) {
    if(this.running) return this.stop();
    if(!this.ready || (frame && this.settings.gcode)) return;
    if(!this.program) {
      this.settings.offset=this.origin;
      this.settings.crossY=this.crossY;
      this.settings.limits=this.centre;
      const start=this.position;
      const program=plan(this.settings,start,start,this.spec.laser.rapid,frame);
      if(!program.duration) return;
      if(!frame) this.spot=false;
      this.program=program;
      this.index=this.elapsed=0;
      if(!frame) for(const sheet of this.sheets) this.beginRecord(sheet);
    }
    this.running=true;
  }
  // A physical pause preserves the job, except for framing.
  stop() {
    this.haltFeed();
    this.spot=false;
    this.running=false;
    if(this.program?.frame) this.endJob();
  }
  beginRecord(sheet) {
    const {start,park,rapid}=this.program;
    const settings=structuredClone(this.settingsFor(sheet));
    sheet.run={start,park,rapid,settings,elapsed:this.elapsed,motion:[[this.elapsed,...sheet.position]]};
    historyPlan(sheet.run,this.program);
  }
  endJob(finished=false) {
    if(!this.program) return;
    const released=[];
    if(this.sheets.some(sheet=>sheet.run?.touched)) this.checkpoint({exposure:true,released});
    for(const sheet of this.sheets) {
      const record=sheet.run;
      delete sheet.run;
      if(!record?.touched) continue;
      sheet.history.push(record);
      record.released=this.releaseCuts(sheet);
      released.push(...record.released);
    }
    this.program=null;
    this.running=false;
    this.index=this.elapsed=0;
    // Clearing the shield is essential for lifting a cutout. Leave the
    // origin alone for partial passes, framing and interrupted jobs.
    if(finished && released.length) {
      this.parking=true;
      this.steppers.X.command(this.position[0]>0?0:this.centre[0]*2);
      this.steppers.Y.command(0);
    }
  }
  reset() {
    this.stop();
    this.focus=false;
    this.focusLoose=false;
    this.spot=false;
    this.arm=0;
    if(!this.program) {
      this.index=this.elapsed=0;
      this.centreDesign();
    }
  }

  // Keep depth per edge, including on repeated passes over an old groove.
  // A contour is recorded in sheet coordinates, independent of head motion.
  cutSegment(sheet,settings,segment) {
    const {size,air}=settings, {shape}=segment;
    const offset=[settings.offset[0]-segment.a+(shape?.offset[0]??0),
                  settings.offset[1]-segment.b+(shape?.offset[1]??0)];
    const path=shape?{...shape,offset}:{size,offset};
    let c=sheet.contours.find(c=>sameCut(c,path));
    if(!c) {
      const fits=shape?shape.points.every(([x,y])=>sheet.fits([x+offset[0],y+offset[1]],.5))
        :sheet.fits(offset,size+.5);
      if(!fits || sheet.contours.some(c=>overlaps(c,path))) return;
      const count=shape?shape.points.length-1:sectors;
      c={...path,depth:new Float32Array(count),version:0,remaining:count};
      sheet.contours.push(c);
    }
    const cut=segment.profile??settings.cut;
    const {material,height}=sheet, k=segment.sector;
    if(c.depth[k]>=height || c.removed) return;
    const d=penetration(material,cut,1,air,focusError(settings,'cut')),f=media[material].falloff;
    const depth=f*Math.log1p(Math.expm1(c.depth[k]/f)+Math.expm1(d/f));
    if(depth>=height-.00001) {
      c.depth[k]=height;
      c.complete=!--c.remaining;
    } else c.depth[k]=depth;
    c.version++;
  }
  expose(sheet,record,from=0) {
    traceRecord(record,from,seg=>{
      if(!touches(seg,sheet.blank)) return;
      record.touched=true;
      if(seg.op==='cut') record.cut=true;
      if(seg.sector!==undefined) this.cutSegment(sheet,record.settings,seg);
    });
  }
  seek(time) {
    const from=this.elapsed;
    this.elapsed=Math.min(time,this.program.duration);
    for(const sheet of this.sheets) {
      if(!sheet.run) continue;
      trackSheet(sheet.run,sheet.position,this.elapsed);
      this.expose(sheet,sheet.run,from);
    }
    while(this.current && this.current.until<=this.elapsed) this.index++;
  }
  advance(dt) {
    this.clock+=dt;
    this.cardPosition+=clamp(Number(this.cardInserted)-this.cardPosition,-dt*2,dt*2);
    for(const stepper of Object.values(this.steppers)) {
      stepper.advance(dt,(this.parking?this.spec.laser.rapid:this.jogSpeed)*60,p=>stepper.axis.moveTo(p));
    }
    if(!this.jogging) this.parking=false;
    this.arm+=clamp(+this.focus-this.arm,-dt*4,dt*4);
    this.smoke=Math.max(0,this.smoke-dt);
    if(this.running) {
      this.seek(this.elapsed+dt*this.timeScale);
      if(!this.current) {
        this.positionAt(this.program.park);
        this.endJob(true);
      } else {
        const {x,y,u,v,time,until}=this.current, t=(this.elapsed-time)/(until-time);
        this.positionAt([x+(u-x)*t,y+(v-y)*t]);
        if(this.firing) this.smoke=2;
      }
    }
    this.parts.advance(this,dt);
  }
  releaseCuts(sheet) {
    const released=[];
    for(const [i,cut] of sheet.contours.entries()) {
      if(!cut.complete || cut.removed) continue;
      const {size,offset,points}=cut, {height}=sheet;
      const spec={material:sheet.blank.name, length:(cut.length??size)-.25, width:(cut.width??size)-.25,
        height, label:points?'Cutout':'Disc'};
      // Share immutable completed strokes, never append future burns to a part.
      const laser={material:sheet.material,height,spot:sheet.spot,history:sheet.history.slice(),
        settings:{size,offset,points},disc:true};
      const stock={spec,laser};
      if(!points) stock.bands=[spec.length/2];
      const {bed,centreZ}=this.spec.laser;
      const position=[sheet.position[0]+offset[0],bed+.04,centreZ+sheet.position[1]+offset[1]];
      released.push(this.parts.create(stock,position,{x:0,y:0,z:0,w:1}));
      cut.removed=true;
      sheet.removed.push(i);
    }
    return released;
  }
  take() {
    // An engraved whole sheet still has a bench transfer. Through-cuts
    // already belong to the physics world and never need that command.
    if(!this.canTake) return;
    const {name,length,width,round}=this.blank;
    const spec={material:name,length,width,height:this.sheet.height,label:'Blank'};
    const settings=this.sheet.history.at(-1).settings;
    const stock={spec,laser:structuredClone({...this.sheet.snapshot(),settings,disc:false})};
    if(round) stock.bands=[length/2];
    const y=this.parts.items.reduce((max,p)=>Math.max(max,p.position[1]+p.stock.spec.height),0);
    const released=this.parts.create(stock,[0,y+4,440],{x:0,y:0,z:0,w:1});
    this.checkpoint({released:[released]});
    this.detachSheet();
    return this.parts.items.at(-1);
  }
  removeSheet() {
    if(this.locked || this.taken) return;
    this.checkpoint();
    this.detachSheet();
  }
  detachSheet() {
    this.sheets.splice(this.sheets.indexOf(this.sheet),1);
    this.sheet=this.sheets.at(-1)??this.sheet;
  }
  snapshot() {
    const {settings,powered,position,timeScale,elapsed,taken,jogSize,alignment,anchor}=this;
    return packJob({settings,powered,position,timeScale,taken,jogSize,alignment,anchor,cardInserted:this.cardInserted,
      sheets:this.sheets.map(s=>s.snapshot()),selected:this.sheets.indexOf(this.sheet),
      sheet:taken?this.sheet.snapshot():undefined,
      focus:this.focus,focusLoose:this.focusLoose,spotPower:this.spotPower,jogSpeed:this.jogSpeed,
      run:this.program&&!this.program.frame?{start:this.program.start,park:this.program.park,elapsed}:null,
      nextId:this.parts.nextId,parts:this.parts.items.map(({id,stock,position,rotation,velocity,spin})=>
        ({id,stock,position,rotation,velocity,spin}))});
  }
  restoreSheet(s) {
    const sheet=new Sheet(s.material,s.height,s.spot,s.position);
    sheet.history=s.history??[];
    sheet.removed=s.removed??[];
    for(const record of sheet.history) this.expose(sheet,record);
    for(const i of sheet.removed) sheet.contours[i].removed=true;
    sheet.run=s.run;
    return sheet;
  }
  restore(snapshot) {
    const data=unpackJob(snapshot);
    if(!data) return;
    this.undoStack=[];
    const {settings,powered,position,timeScale,jogSize,run,parts}=data;
    let {taken}=data;
    this.cardInserted=data.cardInserted??true;
    this.cardPosition=Number(this.cardInserted);
    this.files=[];
    if(settings.file) this.files.push(settings.gcode??{name:settings.file,paths:settings.custom,size:settings.size});
    this.jogSpeed=data.jogSpeed??100;
    this.settings={plate:0,cutPlane:0,frameSpeed:120,...settings};
    Object.assign(this,{powered,timeScale,jogSize,anchor:data.anchor??'Centre',
      alignment:data.alignment??true,focus:!!data.focus,focusLoose:!!data.focusLoose,spotPower:data.spotPower??1});
    this.sheets=(data.sheets??[data.sheet]).map(sheet=>this.restoreSheet(sheet));
    this.sheet=this.sheets[data.selected??0]??this.restoreSheet(data.sheet);
    this.running=false;
    this.program=null;
    if(run) {
      this.program=plan(settings,run.start,run.park??this.park,this.spec.laser.rapid);
      this.index=this.elapsed=0;
      for(const sheet of this.sheets) {
        if(!sheet.run) this.beginRecord(sheet);
        else historyPlan(sheet.run,this.program);
      }
      this.seek(run.elapsed);
      if(!this.current) this.endJob();
      if(taken && this.disc && !data.sheet?.history) {
        this.disc.removed=true;
        this.sheet.removed.push(0);
        taken=false;
      }
    }
    if(taken) this.sheets=[];
    this.positionAt(position);
    this.parts.nextId=data.nextId;
    for(const part of parts) this.parts.add(part);
    // Sessions saved before automatic release can contain finished discs
    // still in the sheet. Convert each just once, leaving old holes alone.
    if(!this.program) for(const sheet of this.sheets) {
      const ids=this.releaseCuts(sheet);
      if(ids.length) sheet.history.at(-1).released=ids;
    }
  }
}
