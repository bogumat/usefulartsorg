import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Box3, CatmullRomCurve3, GLTFLoader, MeshoptDecoder, Raycaster, Vector3 } from '../../../engine/rendering/three.js';
import { definitions } from '../../../tools/build/definitions.js';
import { Laser } from '../simulation/mechanics.js';
import { panel, services, riserHeight } from '../simulation/routes.js';

const spec=definitions['xtool-d1'];
const near=(a,b,eps=.05)=>assert.ok(Math.abs(a-b)<eps,a+' vs '+b);
const file=await readFile(new URL('../assets/model.glb',import.meta.url));
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const {scene}=await loader.parseAsync(file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength),'');
const node=name=>scene.getObjectByName(name);
const bounds=name=>new Box3().setFromObject(node(name),true);

test('D1 hardware · the shaft crosses the front channel and the X motor rides on the right',()=>{
  scene.updateMatrixWorld(true);
  const shaft=bounds('CrossShaft'),motor=bounds('XDrive');
  assert.ok(shaft.min.x<-.28 && shaft.max.x>.28 && shaft.min.z>.24 && shaft.max.z<.295);
  assert.ok(motor.min.x>.22 && motor.min.y>panel.top/1000);
  for(const name of ['XBelt','XReturn','XDrive']) assert.equal(node(name).parent,node('LaserY'));
  for(const name of ['YBelt','YReturn','YDrive','Mainboard']) assert.equal(node(name).parent,node('Chassis'));
  const size=bounds('Honeycomb').getSize(new Vector3()).multiplyScalar(1000);
  near(size.x,500);near(size.z,500);near(size.y,panel.top,.5);
});

test('D1 hardware · gauge meets the surface and both emitters have unobstructed paths',()=>{
  const machine=new Laser(spec);
  const arm=node('FocusArm'),head=node('Diode40W');
  arm.rotation.x=0;
  for(const height of [10,15,25,40]) {
    machine.load('pine',height);
    const rise=machine.surface>50?riserHeight:0;
    node('LaserY').position.y=rise*.001;
    for(const depth of [0,3,4]) {
      machine.settings.plate=depth;
      node('RearPlate').position.y=depth*.001;
      head.position.y=(machine.foot-rise)*.001;
      scene.updateMatrixWorld(true);
      near(bounds('FocusArm').min.y*1000,machine.surface);
      const p=head.getWorldPosition(new Vector3());
      for(const [h,z] of [[7.2,0],[21.7,spec.laser.crossY]]) {
        const origin=p.clone().add(new Vector3(0,h*.001,z*.001));
        const ray=new Raycaster(origin,new Vector3(0,-1,0));
        assert.equal(ray.intersectObject(head,true).length,0);
      }
    }
  }
});

test('D1 hardware · both cable folds take up travel without crossing the bed or rear flange',()=>{
  for(const [foot,rise] of [[26,0],[37,0],[64,0],[67,riserHeight]]) {
    for(let x=-215;x<=215;x+=43) for(let z=-155;z<=193;z+=29) {
      const [head,hose,feed]=services(x,z,foot,rise);
      assert.deepEqual(feed.at(-1),head[0]);
      assert.deepEqual(hose.at(-1),[x-11,foot+152,z+11]);
      const curve=points=>new CatmullRomCurve3(points.map(p=>new Vector3(...p)));
      near(curve(head).getLength(),666,3);
      const tail=curve(feed);
      near(tail.getLength(),491,5);
      for(const p of tail.getPoints(100)) {
        assert.ok(p.y>panel.top+3.5 || p.x>panel.side/2+3.5);
        assert.ok(p.z>-265 || p.y-rise<20.5 || p.y-rise>29.5);
      }
    }
  }
});
