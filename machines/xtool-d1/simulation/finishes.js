// Extra surface detail for the close-up camera. Work in millimetres to
// keep the grain on the moving extrusion and the shadow under the head.
import { Vector3 } from '../../../engine/rendering/three.js';
import { railOffset } from './routes.js';

function finish(material,key,fragment,uniforms={}) {
  const prepare=material.onBeforeCompile;
  material.customProgramCacheKey=()=>key;
  material.onBeforeCompile=shader=>{
    prepare.call(material,shader);
    Object.assign(shader.uniforms,uniforms);
    shader.vertexShader='varying vec3 machinePoint;\n'+shader.vertexShader.replace(
      '#include <project_vertex>', `#include <project_vertex>
      machinePoint = (modelMatrix * vec4(transformed, 1.)).xyz * 1000.;`);
    shader.fragmentShader='varying vec3 machinePoint; uniform vec3 head; uniform vec4 footprints[8];\n'+
      shader.fragmentShader.replace('#include <aomap_fragment>', '#include <aomap_fragment>\n'+fragment);
  };
}

// Local ambient occlusion from the housing, bridge, frame and workpiece.
// Only attenuate indirect lighting. The projector and cutting light still
// illuminate each face independently, including the bottom of a kerf.
const occlusion=`
  vec2 toHead=abs(machinePoint.xz-head.xz);
  float clearance=max(0., head.y-machinePoint.y);
  float height=clearance+30.;
  float ao=1.-.74*(1.-smoothstep(2.,42.+height*.45,max(toHead.x,toHead.y)))*
    (1.-smoothstep(12.,92.,clearance));
  ao*=1.-.42*(1.-smoothstep(0.,84.,abs(machinePoint.z-head.z+${railOffset}.)));
  ao*=.65+.35*smoothstep(0.,60., min(281.-abs(machinePoint.x),242.-machinePoint.z));
  if(machinePoint.y < 22.9) {
    for(int i=0;i<8;i++) {
      vec4 stock=footprints[i];
      if(stock.z<=0.) break;
      vec2 uv=abs(machinePoint.xz-stock.xy);
      float gap=stock.w==0.?length(uv)-stock.z:length(max(uv-stock.zw,vec2(0.)));
      ao*=.19+.81*smoothstep(-2.,13.,gap);
    }
  }
  reflectedLight.indirectDiffuse*=ao;
  reflectedLight.indirectSpecular*=ao;
`;

// A strip softbox produces a moving reflection across broad, flat faces.
// Filter the fine bead-blasted texture out at overview scale.
function anodised(origin) {
  return `
    vec3 local=machinePoint-${origin};
    vec3 grain=floor(local*7.);
    grain=fract(grain*vec3(.1031,.103,.0973));
    grain+=dot(grain,grain.yxz+33.33);
    float noise=fract((grain.x+grain.y)*grain.z)-.5;
    float amount=1.-smoothstep(.17,1.1,length(fwidth(machinePoint)));
    float textureGain=1.+.215*noise*amount;
    vec3 reflection=inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix);
    vec3 at=machinePoint+reflection*460.;
    float strip=abs(at.x+.44*at.z+110.)/285.;
    float studio=.68+.68*exp(-strip*strip)+.12*reflection.y;
    reflectedLight.indirectSpecular*=studio*textureGain;
    reflectedLight.indirectDiffuse*=textureGain;
    reflectedLight.directSpecular*=textureGain;
  `;
}

export function laserFinishes(base,machine,sleeve) {
  const head={value:new Vector3()},footprints={value:new Float32Array(8*4)};
  const uniforms={head,footprints};
  const origins={'Slate':'vec3(0.)','Champagne':'vec3(0.,0.,head.z)','Carmine':'head'};
  const seen=new WeakSet();
  base.traverse(o=>{
    const m=o.material;
    if(!m || seen.has(m))return;
    seen.add(m);
    if(m.name.endsWith('anodised aluminium')) {
      const alloy=m.name.split(' ')[0];
      finish(m,'satin-'+alloy,anodised(origins[alloy]),uniforms);
    }
    if(['Honeycomb walls','Sheared foil'].includes(m.name)) finish(m,'foil',occlusion,uniforms);
  });
  // The two opposing helices follow the changing cable UVs.
  sleeve.defines={USE_UV:''};
  finish(sleeve,'braid',`
    vec2 braid=vec2(345.*vUv.x,9.*vUv.y);
    float envelope=1.-smoothstep(.4,1.55,length(fwidth(braid)));
    float weave=sin(6.28318*braid.x)*sin(6.28318*braid.y);
    reflectedLight.indirectSpecular*=1.+.74*envelope*weave;
    reflectedLight.indirectDiffuse*=1.+.53*envelope*weave;
  `);
  return (x,z,work)=>{
    head.value.set(x,machine.foot,z);
    footprints.value.fill(0);
    machine.sheets.forEach(({blank:{length,width,round},position:[a,b]},i)=>{
      footprints.value.set([a,b+machine.spec.laser.centreZ,length/2,round?0:width/2],i*4);
    });
    work.traverse(o=>{
      if(!Array.isArray(o.material))return;
      for(const m of o.material) if(!seen.has(m)) {
        finish(m,'timber',occlusion,uniforms);
        seen.add(m);
      }
    });
  };
}
