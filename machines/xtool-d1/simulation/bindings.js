import { ControlTargets } from '../../../engine/interactions/interactions.js';
import { AdditiveBlending, CanvasTexture, CatmullRomCurve3, PointLight, SpotLight, MeshStandardMaterial, Sprite,
  SpriteMaterial, TubeGeometry, Vector3 } from '../../../engine/rendering/three.js';
import { mm, tau } from '../../../engine/mechanics/mechanics.js';
import { heatLoad, scorching } from './mechanics.js';
import { batch, cylinder, mesh, mount, group } from '../../../engine/rendering/tooling.js';
import { laserFinishes } from './finishes.js';
import { bend } from '../../../engine/rendering/wiring.js';
import { bindParts } from '../../../engine/rendering/part-mesh.js';
import { services, serviceRadii, riserHeight } from './routes.js';
import { bindSheet, looseLaserPart, receiveProjection } from './stock.js';
import { bindCard } from './card.js';

function plumeMap(smoke) {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=128;
  const c=canvas.getContext('2d'), pixels=c.createImageData(128,128);
  for(let i=0;i<128*128;i++) {
    const x=((i%128)-64)/64,y=((i>>7)-64)/64,r=Math.hypot(x,y);
    const clouds=.56+.19*Math.sin(8*x+2*Math.cos(7*y))+.14*Math.cos(11*y+4*x)+.1*Math.sin(19*x-21*y);
    pixels.data.set([255,255,255,255*(smoke?clouds*Math.max(0,1-r*r)**2:Math.exp(-5*r)+.7*Math.exp(-24*r))],4*i);
  }
  c.putImageData(pixels,0,0);
  return new CanvasTexture(canvas);
}

// Intensity profile of two line generators. The texture is a light mask,
// never drawn on a quad. Its black pixels contribute zero incident light.
function beamMask(cross) {
  const c=document.createElement('canvas');
  const n=c.width=c.height=512;
  const g=c.getContext('2d'), img=g.createImageData(n,n);
  for(let i=0;i<n*n;i++) {
    const x=(i%n+.5)*2/n-1, y=(Math.floor(i/n)+.5)*2/n-1;
    const r2=x*x+y*y;
    const d2=cross?Math.min(x*x,y*y):r2;
    const core=Math.exp(-d2/(cross ? .000088 : .00065));
    const scatter=.064*Math.exp(-d2/.0016)+.016*Math.exp(-d2/.021);
    const fade=Math.exp(-.85*r2-1.55*r2*r2);
    const value=Math.round(255*fade*(core*.8+scatter+.024*Math.exp(-r2/.021)));
    img.data.set([value,value,value,255],i*4);
  }
  g.putImageData(img,0,0);
  const mask=new CanvasTexture(c);
  mask.anisotropy=4;
  return mask;
}

// Project from the actual outlets. Light falls on the wood grain, broken
// kerf, open honeycomb and backing sheet at their own depths. A small shadow
// map keeps parts between the emitter and the bed from being lit through.
function alignmentLight(parent,machine) {
  const cross=beamMask(true), spot=beamMask(false);
  const light=new SpotLight(0xff0000,0,.14,.76,.33,1);
  light.map=cross;
  light.castShadow=true;
  light.shadow.mapSize.set(512,512);
  light.shadow.camera.near=.0005;
  light.shadow.camera.up.set(0,0,-1);
  light.shadow.bias=-.00004;
  light.shadow.normalBias=.00006;
  parent.add(light,light.target);
  return (x,z)=>{
    const {alignment,foot,crossY,powered,locked,program,running}=machine;
    const framing=running && program.frame;
    const active=powered && (!locked || framing) && (alignment || machine.spot || framing);
    light.map=alignment?cross:spot;
    light.color.setHex(alignment?0xff0000:0x303aff);
    light.position.set(x,foot+(alignment?21.7:7.2),z+crossY);
    light.target.position.set(x,0,z+crossY);
    // A fan spreads along one dimension. Each fragment gets its own
    // distance falloff, including across a step down to the backing sheet.
    light.intensity=active?(alignment ? 6.2 : .72*machine.spotPower):0;
    light.shadow.autoUpdate=active;
    light.shadow.needsUpdate=active;
  };
}

function effects(parent,machine) {
  const dust=plumeMap(true), halo=plumeMap(false);
  function sprite(map,color,additive=false) {
    const material=new SpriteMaterial({map,color,transparent:true,depthWrite:false,toneMapped:false});
    if(additive) material.blending=AdditiveBlending;
    const object=new Sprite(material);
    object.raycast=()=>{};
    object.visible=false;
    object.renderOrder=additive?4:5;
    parent.add(object);
    return object;
  }
  const pool=Array.from({length:68},()=>({sprite:sprite(dust,0xe2dfd9)}));
  const glow=sprite(halo,0x413bff,true), core=sprite(halo,0xf4cdff,true);
  const aim=alignmentLight(parent,machine);
  // Three lights use metres for inverse-square attenuation even though the
  // subassembly is authored in mm. Keep the spill confined to the shield.
  const spill=new PointLight(0x4843ff,0,.083,2);
  parent.add(spill);
  const embers=Array.from({length:32},()=>({sprite:sprite(halo,0xff5311,true)}));
  let last=0, slot=0;
  return (x,z) => {
    const {clock,firing}=machine;
    const sheet=firing && machine.sheetAt(machine.position);
    const surface=machine.spec.laser.bed+(sheet?.height??0);
    aim(x,z);
    glow.visible=core.visible=firing;
    spill.position.set(x,surface+9,z);
    spill.intensity=firing?.0028:0;
    if(firing) {
      const {op,pass,profile}=machine.current, settings=sheet.run.settings;
      const s=profile?{...settings,[op]:profile}:settings;
      const intensity=s[op].power/100;
      const heat=heatLoad(sheet.material,s,op,pass);
      const char=scorching(heat);
      glow.position.set(x,surface+2,z);
      core.position.copy(glow.position);
      glow.scale.setScalar((56+intensity*62)*(1+.07*Math.sin(clock*86)));
      core.scale.setScalar(14);
      if(clock-last>=.026) {
        last=clock;
        if(heat>1.65) {
          const e=embers[slot%embers.length];
          e.birth=clock;
          e.life=.16+char*.57;
          e.size=6+char*17;
          e.sprite.visible=true;
          e.sheet=sheet;
          e.x=x-sheet.position[0]; e.z=z-sheet.position[1];
          e.sprite.position.set(x,surface+.7,z);
        }
        const p=pool[slot++%pool.length];
        Object.assign(p,{x,z,char,y:surface,birth:clock,angle:Math.random()*tau,air:s.air,
          life:1.1+Math.random()*.84,opacity:(.46+intensity*.29+char*.34)*(s.air?.9:1)});
        p.sprite.visible=true;
      }
    }
    for(const e of embers) {
      const o=e.sprite;
      if(!o.visible) continue;
      const u=(clock-e.birth)/e.life;
      if(u>=1 || !machine.sheets.includes(e.sheet)) {o.visible=false;continue;}
      o.position.x=e.x+e.sheet.position[0];
      o.position.z=e.z+e.sheet.position[1];
      o.scale.setScalar(e.size*(1-u*.45));
      o.material.opacity=(1-u)**1.5;
      o.material.color.setRGB(1,.19*(1-u),.012);
    }
    for(const p of pool) {
      const o=p.sprite;
      if(!o.visible) continue;
      const t=clock-p.birth,u=t/p.life;
      if(u>=1) {o.visible=false;continue;}
      // Air escapes the shield along the wood before rising. Puffs stay
      // in world space as the head moves on, including after a pause.
      const spread=1-Math.exp(-t*6), drift=p.air?66:28;
      o.position.set(p.x+spread*drift+Math.sin(t*5+p.angle)*13*t,
        p.y+2+Math.max(0,t-.19)*63+18*t*t,
        p.z+spread*(28+16*Math.cos(p.angle))+8*t*Math.sin(6*t+p.angle));
      o.scale.set(19+t*(54+25*p.char),12+t*(73+21*p.char),1);
      // Cooler smoke looks darker directly above pale timber and catches
      // the studio light as it clears the gantry.
      o.material.color.setHex(0xb5bdc3).multiplyScalar((.29+Math.min(1.45,t*1.3))*(1-.83*p.char));
      o.material.rotation=p.angle+t*.72;
      o.material.opacity=p.opacity*Math.min(1,t*12)*(1-u)**1.15;
    }
  };
}

// Keep the foil and cell walls for lighting, shadows and the laser spot.
// Loose pieces ride one flat support at the tops of the cells.
export function configureBed(honeycomb) {
  honeycomb.traverse(o=>{ if(o.isMesh) o.userData.noContact=true; });
}

export function bindLaser(model,machine) {
  const node=name=>model.getObjectByName(name);
  const base=node(machine.spec.base), targets=new ControlTargets(machine);
  configureBed(node('Honeycomb'));
  base.traverse(o=>{
    if(!o.isMesh) return;
    if(o.parent.name==='Honeycomb') receiveProjection(o.material);
    if(o.material.name==='Filter') {
      o.material.opacity=.39;
      o.material.forceSinglePass=true;
    }
    o.castShadow=!o.material.transparent;
    o.receiveShadow=true;
  });
  const root=mount(base,'Laser work');
  node('ParkedLeads').visible=false;
  const grains=new Map();
  const {partMesh,updateParts}=bindParts(base,machine.parts,targets,stock=>looseLaserPart(stock,grains));
  const stock=bindSheet(root,machine,targets,grains), plume=effects(root,machine);
  const sleeve=new MeshStandardMaterial({color:0x222328,roughness:.57,metalness:.17});
  const finishes=laserFinishes(base,machine,sleeve);
  const wire=[sleeve,new MeshStandardMaterial({color:0x006ab7,roughness:.35}),sleeve];
  // With the standard honeycomb a 40 mm board exceeds the stock 50 mm
  // clearance. Fit one set of extension columns under the four feet.
  const risers=group(root,'Riser columns');
  const aluminium=new MeshStandardMaterial({color:0x647686,roughness:.41,metalness:.72});
  for(const x of [-279,279]) for(const z of [-279,279]) {
    cylinder(risers,aluminium,x,riserHeight/2+5,z,13.65,riserHeight);
    cylinder(risers,sleeve,x,2.5,z,14,5);
  }
  batch(risers);
  // Raise the chassis and bridge together, leaving stock, bed and loose
  // pieces in bench coordinates. Keep the original control pivots.
  const chassis=node('Chassis'),gantry=node('LaserY'),power=node('PowerSwitch');
  const lock=node('FocusLock'),start=node('StartButton');
  const axle=node('CrossShaft');
  const belts=['X','Y'].map(id=>[node(id+'Belt'),node(id+'Return')]);
  const lockX=lock.position.x,powerY=power.position.y,startY=start.position.y;
  const tubes=[];
  let previous;
  function route(x,z,foot,rise) {
    const key=x+'/'+z+'/'+foot+'/'+rise;
    if(key===previous)return;
    previous=key;
    services(x,z,foot,rise).forEach((points,i)=>{
      const curve=new CatmullRomCurve3(points.map(p=>new Vector3(...p)));
      if(!tubes[i]) {
        tubes[i]=new TubeGeometry(curve,112,serviceRadii[i],10);
        const tube=mesh(root,wire[i],tubes[i],0,0,0);
        tube.raycast=()=>{};
      }
      bend(tubes[i],curve);
    });
  }
  for(const axis of Object.values(machine.axes)) {
    const object=node(axis.spec.slide.node);
    targets.set(object,{object,kind:'travel',component:axis,laser:machine});
    object.userData.axis=axis.spec.id;
  }
  function control(object,title,hint,activate,hold) {
    targets.set(object,{object,kind:'laserControl',component:{title,hint,activate,hold}});
  }
  const updateCard=bindCard(root,machine,control);
  control(node('PowerSwitch'),'Power switch',()=>machine.powered?'Switch off':'Switch on',()=>machine.switchPower());
  control(node('StartButton'),'Start / pause',()=>machine.locked?
    (machine.running?'Pause':'Resume')+' · Hold to stop':machine.status,()=>machine.toggle(),()=>machine.endJob());
  control(node('FocusArm'),'Focus arm',()=>machine.locked?'Stop to adjust':machine.focus?'Fold up':'Lower gauge',()=>machine.toggleFocus());
  control(node('RearPlate'),'Rear plate',()=>machine.focusLoose?'Click to step · '+machine.settings.plate+' mm':'Loosen screw to adjust',()=>machine.setPlate((machine.settings.plate+1)%5));
  control(node('FocusLock'),'Height screw',()=>machine.locked?'Stop to adjust':machine.focusLoose?'Tighten':'Loosen to slide head',()=>machine.toggleClamp());
  let led;
  base.traverse(o=>{if(o.material?.name==='Indicator') led=o.material;});
  function update() {
    const [x,y]=machine.position,z=y+machine.spec.laser.centreZ;
    const rise=machine.sheets.some(s=>s.height+machine.spec.laser.bed>50)?riserHeight:0;
    risers.visible=rise>0;
    chassis.position.y=gantry.position.y=rise*mm;
    updateCard(rise);
    power.position.y=powerY+rise*mm;
    gantry.position.z=z*mm;
    // Both sides share one shaft. Periodic runs only need the residual
    // travel within a 2 mm tooth, so no vertices are rebuilt during a jog.
    axle.rotation.x=(y-machine.park[1])*tau/machine.axes.Y.spec.pitch;
    for(const [i,[belt,back]] of belts.entries()) {
      const dir=i?'z':'x';
      const delta=(i?y:x)-machine.park[i];
      belt.position[dir]=(delta-2*Math.round(delta/2))*mm;
      back.position[dir]=-belt.position[dir];
    }
    node('LaserX').position.x=x*mm;
    node('Diode40W').position.y=(machine.foot-rise)*mm;
    node('RearPlate').position.y=machine.settings.plate*mm;
    node('FocusArm').rotation.x=(machine.arm-1)*tau/4;
    lock.rotation.x=machine.focusLoose?-tau*.65:0;
    lock.position.x=lockX-(machine.focusLoose?.003:0);
    power.rotation.z=machine.powered?-.24:.24;
    start.position.y=startY+(rise-(machine.running?1:0))*mm;
    if(led) {
      const lit=machine.powered && (!machine.running || machine.clock%1<.58);
      led.color.setHex(!lit?0x152331:machine.running?0x157aff:0xffffff);
      led.emissive.setHex(lit?led.color.getHex():0);
    }
    route(x,z,machine.foot,rise);
    stock.update();
    finishes(x,z,stock.work);
    plume(x,z);
    updateParts();
    model.updateMatrixWorld(true);
  }
  update();
  return {base,node,targets,partMesh:p=>p.live?stock.partMesh(p.sheet):partMesh(p),update};
}
