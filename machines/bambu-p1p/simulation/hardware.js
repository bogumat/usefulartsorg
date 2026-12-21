import { BoxGeometry, CatmullRomCurve3, Float32BufferAttribute, MeshStandardMaterial, PerspectiveCamera, SpotLight, TubeGeometry, Vector3 } from '../../../engine/rendering/three.js';
import { box, group, mesh, mount } from '../../../engine/rendering/tooling.js';
import { sheetOrigin, bedOrigin } from './supports.js';
import { sheetThickness } from './dimensions.js';
import { plateRise } from './mechanics.js';
import { clamp, mm, tau } from '../../../engine/mechanics/mechanics.js';
import { bend } from '../../../engine/rendering/wiring.js';

function finish(node, name) {
  let mat;
  node.traverse(o => { if (o.material?.name === name) mat = o.material; });
  return mat;
}

const ease = t => (t=clamp(t,0,1), t*t*(3-2*t));

// Use a fixed grain in the sheet's own frame. Fade it below one pixel
// instead of shimmering when zoomed out to the whole machine.
function texturePEI(material) {
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec2 coating;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n coating = position.xz * 2.5;');
    shader.fragmentShader = 'varying vec2 coating;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec3 cell = fract(floor(coating).xyx * vec3(.1031,.1030,.0973));
      cell += dot(cell,cell.yzx + 33.33);
      float grit = fract((cell.x+cell.y)*cell.z) - .5;
      diffuseColor.rgb *= 1.0 + grit * .61 * (1.0-smoothstep(.7,3.8,length(fwidth(coating))));
    `);
  };
}

// Decode the packed vertices once into the build sheet frame. This lets
// both the ink and the real slotted outline bend without touching the bed.
export function bindPlate(node, printer, control) {
  const sheet = node('SteelSheet');
  sheet.updateWorldMatrix(true,true);
  const inverse = sheet.matrixWorld.clone().invert(), v = new Vector3();
  const bends = [], pieces = [];
  const core = node('SheetCore');
  sheet.traverse(o=>{ if (o.isMesh) pieces.push(o); });
  const surface = mount(sheet,'Coating');
  const material = finish(sheet,'Textured PEI');
  texturePEI(material);
  for (const part of pieces) {
    const matrix = inverse.clone().multiply(part.matrixWorld);
    const geo = part.geometry.clone(), source = geo.attributes.position;
    const positions = new Float32BufferAttribute(new Float32Array(source.count*3),3);
    const heights = new Float32Array(source.count);
    for (let i=0; i<source.count; i++) {
      v.fromBufferAttribute(source,i).applyMatrix4(matrix).multiplyScalar(1/mm);
      positions.setXYZ(i,v.x,v.y,v.z);
      heights[i] = v.y;
    }
    geo.setAttribute('position',positions);
    geo.deleteAttribute('normal');
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    const piece = mesh(surface,part.material,geo,0,0,0);
    if (core.getObjectById(part.id)) {
      // Subdivide only while bowed. A flat sheet with internal seams
      // catches the edges of narrow tree supports in the contact solver.
      const bowed = new BoxGeometry(258,sheetThickness,243,1,1,54).translate(0,-sheetThickness/2,0);
      const a = bowed.attributes.position, flat = a.array.slice();
      bends.push(lift => {
        piece.geometry = lift ? bowed : geo;
        if (!lift) return;
        for (let i=0; i<a.count; i++) a.setY(i,flat[3*i+1]+plateRise(lift,a.getZ(i)));
        a.needsUpdate = true;
        bowed.computeVertexNormals();
        bowed.computeBoundingSphere();
      });
      part.removeFromParent();
      continue;
    }
    part.removeFromParent();
    bends.push(lift => {
      for (let i=0; i<source.count; i++)
        positions.setY(i,heights[i]+plateRise(lift,positions.getZ(i)));
      positions.needsUpdate = true;
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
    });
  }
  const grip = mount(sheet,'Spring plate');
  const edge = box(grip,material,0,0,128,254,11,23);
  edge.layers.set(1);
  control(edge,'plate',printer);
  const tab = box(surface,material,38,0,134,178,5,11);
  tab.layers.set(1);
  control(tab,'sheet',printer);
  control(surface,'sheet',printer);
  let previous = 0;
  return () => {
    const lift = printer.plateLift;
    const [,y,z] = sheetOrigin(printer), [,bed,front] = bedOrigin(printer);
    sheet.position.set(0,(y-bed)*mm,(z-front)*mm);
    grip.visible = printer.canFlex || lift > 0;
    tab.visible = !grip.visible;
    if (lift === previous) return;
    previous = lift;
    edge.position.y = plateRise(lift,128);
    for (const bend of bends) bend(lift);
  };
}

function coverMotion(node, printer, control) {
  const cover = node('FrontCover');
  control(cover,'cover',printer);
  const head = node('Toolhead');
  const focus = group(head,'ServiceFocus',0,.052,.019);
  const loom = mount(head,'Fan lead');
  const lead = new CatmullRomCurve3([new Vector3(),new Vector3(0,1,1)]);
  const tube = new TubeGeometry(lead,45,1.04,8);
  mesh(loom,new MeshStandardMaterial({color:0x393a3b}),tube,0,0,0);
  let previous;
  return () => {
    const t = printer.coverTravel;
    if (previous === t) return;
    previous = t;
    // Pull straight off the locating magnets, then turn the blower
    // towards the operator on the side with more clearance.
    const side = printer.axes.X.position > 128 ? -1 : 1;
    const turn = ease((t-.26)/.74), pull = ease(t/.38);
    const x = side*72*turn, z = 24+35*pull+14*Math.sin(turn*Math.PI);
    cover.position.set(x*mm,0,z*mm);
    focus.position.x = cover.position.x/2;
    cover.rotation.y = -side*turn*2.88;
    const plug = new Vector3(7,80,-8).applyQuaternion(cover.quaternion);
    plug.add(new Vector3(x,0,z));
    const slack = 1-turn;
    const mid = plug.clone().lerp(new Vector3(17,83,14),.5);
    mid.y -= 17+slack*3;
    mid.x += 10*slack;
    mid.z += 40*pull;
    lead.points = [new Vector3(17,83,13),new Vector3(18,79,14+8*pull),mid,
      plug.clone().add(new Vector3(-2,-6,19*turn)),plug];
    lead.updateArcLengths();
    bend(tube,lead);
  };
}

export function bindHardware(node,printer,control) {
  const rocker = node('PowerRocker'), strip = node('ChamberLight');
  const red = finish(rocker,'Power switch'), diffuser = finish(strip,'Diffuser');
  const indicators = finish(node('AMS'),'Display ink');
  const fan = node('Blower'), hotFan = node('HotendFan'), gear = node('ExtruderGear');
  const screws = [-151,151,0].map(x=>node('LeadScrew'+x));
  const updateCover = coverMotion(node,printer,control);
  const light = new SpotLight(0xf0faff,.063,.53,1.27,.85);
  light.position.set(-.012,.399,.159);
  light.target.position.set(0,.26,.054);
  node('P1P').add(light.target);
  control(node('ChamberCamera'),'camera',printer);
  node('P1P').add(light);
  control(rocker,'mains',printer);
  control(strip,'lamp',printer);
  // The switch recess gives the tiny rocker a usable touch target at 1x.
  const button = box(mount(rocker,'Switch recess'),red,0,0,0,26,20,7);
  button.layers.set(1);
  return () => {
    const on = printer.powered;
    rocker.rotation.y = on ? -.205 : .205;
    red.emissiveIntensity = on ? 2.5 : 0;
    red.color.setHex(on ? 0xc52a15 : 0x66130e);
    indicators.emissiveIntensity = on ? 1 : 0;
    indicators.color.setHex(on ? 0x91eaff : 0x292c31);
    light.visible = printer.lamp && on;
    diffuser.emissive.setHex(light.visible ? 0xe1f5ff : 0);
    fan.rotation.z = printer.fanAngle;
    hotFan.rotation.x = printer.hotFanAngle;
    gear.rotation.z = -printer.reelTravel.reduce((sum,l)=>sum+l,0)/8.5;
    for (const screw of screws) screw.rotation.y = printer.axes.Z.position*tau/4;
    updateCover();
  };
}

// P1P chamber monitoring samples the scene every two printer seconds.
// Use the physical lens transform and keep a 16:9 field of view at any size.
export function chamberMonitor(housing,printer,update) {
  const camera = new PerspectiveCamera(76,16/9,.001,3);
  camera.position.copy(housing.localToWorld(new Vector3(0,0,.014)));
  camera.lookAt(housing.localToWorld(new Vector3(0,0,.2)));
  let next = 0, lamp, speed;
  return (renderer,scene,width,height,resize) => {
    if (resize) renderer.setSize(width,height,false);
    if (!printer.powered) {
      renderer.clear();
      next = 0;
      return;
    }
    const now = performance.now();
    if (!resize && printer.busy && now < next && lamp === printer.lamp && speed === printer.timeScale) return;
    lamp = printer.lamp;
    speed = printer.timeScale;
    next = now+2000/speed;
    update();
    const w = Math.min(width,height*camera.aspect), h = w/camera.aspect;
    renderer.setViewport((width-w)/2,(height-h)/2,w,h);
    renderer.render(scene,camera);
    renderer.setViewport(0,0,width,height);
  };
}
