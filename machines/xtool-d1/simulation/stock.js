import { BufferGeometry, CanvasTexture, DoubleSide, ExtrudeGeometry, Float32BufferAttribute,
  Group, Mesh, MeshStandardMaterial, Path, Shape, SRGBColorSpace } from '../../../engine/rendering/three.js';
import { focusError, heatLoad, media, penetration, scorching } from './mechanics.js';
import { touches } from './placement.js';
import { plan, sectors, traceRecord } from '../../../engine/processes/laser/laser-paths.js';
import { halfKerf, insetPolygon, winding } from '../../../engine/processes/laser/kerf.js';
import { tau } from '../../../engine/mechanics/mechanics.js';
import { canvasUpdates } from '../../../engine/rendering/canvas-updates.js';

function noise(seed=5263) {
  return () => ((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
}

// The grain lives in stock coordinates so the cut-out and its surround
// always match, even after a part has been moved or restored from storage.
function grain(ctx,kind,w,h,grains) {
  // Keep the pristine pixels for this viewer. Each sheet and loose part
  // paints its own burn history on a separate canvas.
  const cached=grains.get(kind);
  if(cached) {
    if(kind==='cork') ctx.drawImage(cached,0,0,w,h);
    else ctx.putImageData(cached,0,0);
    return;
  }
  const rand=noise();
  if(kind==='cork') {
    ctx.fillStyle='#c48a52';
    ctx.fillRect(0,0,w,h);
    const tones=['#e8b779','#bc8043','#d9a165','#a76934','#d59b61','#f5c88d','#7d4b26','#ad703a'];
    for(let i=0;i<61000;i++) {
      const x=rand()*w,y=rand()*h,r=.1+rand()**3*1.7;
      ctx.fillStyle=tones[Math.floor(rand()*tones.length)];
      ctx.globalAlpha=.2+.65*rand();
      ctx.beginPath();
      for(let j=0;j<6;j++) {
        const a=tau*j/6, d=r*(.6+rand()*.65);
        ctx.lineTo(x+d*Math.sin(a),y+d*Math.cos(a));
      }
      ctx.fill();
    }
    ctx.globalAlpha=1;
    // Cork is painted with canvas paths. Keep a copy on the canvas
    // instead of forcing a synchronous readback of all 61,000 flecks.
    const copy=document.createElement('canvas');
    copy.width=ctx.canvas.width; copy.height=ctx.canvas.height;
    copy.getContext('2d').drawImage(ctx.canvas,0,0);
    grains.set(kind,copy);
  } else {
    const pine=kind==='pine', img=ctx.createImageData(ctx.canvas.width,ctx.canvas.height);
    for(let i=0;i<img.width;i++) {
      const x=i/5, sway=Math.sin(x*.04)*1.3, long=Math.sin(x*.013);
      for(let j=0;j<img.height;j++) {
        const y=j/5, knot=Math.hypot((x-w*.78)*.51,y-h*.68);
        const warp=y+(pine?1:.45)*(sway+long*4*Math.cos(y*.1)+7*Math.exp(-knot/18)*Math.sin((y-h*.68)*.12));
        const phase=warp*1.45+3*Math.sin(.19*warp)+.27*Math.sin(.05*x+.23*y);
        const late=Math.max(0,Math.cos(phase))**7;
        let value=10*Math.sin(.172*warp)+6*Math.sin(phase*.56)-late*(pine?33:16)
          +3*Math.cos(warp*17)+rand()*14-7;
        if(pine) value-=Math.exp(-knot/8)*(110+36*Math.cos(knot*2));
        const p=4*(j*img.width+i);
        img.data[p]=(pine?231:225)+value;
        img.data[p+1]=(pine?183:190)+value;
        img.data[p+2]=(pine?116:141)+value;
        img.data[p+3]=255;
      }
    }
    grains.set(kind,img);
    ctx.putImageData(img,0,0);
  }
}

// ACES turns a bright single-wavelength red into white on pale wood.
// Keep the hue of the light while preserving highlights and grain. The
// projector's actual reflected radiance includes occlusion and incidence.
export function receiveProjection(material) {
  material.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <tonemapping_fragment>',`
      #include <tonemapping_fragment>
      #if NUM_SPOT_LIGHT_MAPS == 1
        if (inSpotLightMap && spotLight.color.r > spotLight.color.b && spotColor.r > 0.) {
          float red = max(0., outgoingLight.r - 2.15 * outgoingLight.g - .19);
          float glow = 1. - exp(-.85 * red);
          float core = .44 * smoothstep(4., 15., red);
          gl_FragColor.gb *= 1. - (.88 - core) * glow;
        }
      #endif
    `);
  };
}

function surface(sheet,grains) {
  const {length,width}=media[sheet.material];
  const canvas=document.createElement('canvas');
  canvas.width=length*5; canvas.height=width*5;
  const ctx=canvas.getContext('2d'), map=new CanvasTexture(canvas);
  ctx.scale(5,5);
  grain(ctx,sheet.material,length,width,grains);
  ctx.translate(length/2,width/2);
  ctx.lineCap=ctx.lineJoin='round';
  map.colorSpace=SRGBColorSpace;
  map.anisotropy=4;
  const face=new MeshStandardMaterial({map,roughness:.89,color:0xaca8a5,bumpMap:map,bumpScale:.039});
  const updates=canvasUpdates(map);
  face.onBeforeRender=updates.flush;
  face.addEventListener('dispose',()=>map.dispose());
  // Keep an unmarked sample for the back and wrap its grain around the
  // edge. On ply, alternate light and dark veneer layers across the edge.
  function sample(edge) {
    const image=document.createElement('canvas');
    image.width=768;
    image.height=edge?128:Math.round(768*width/length);
    const c=image.getContext('2d');
    c.drawImage(canvas,0,0,canvas.width,edge?sheet.height*5:canvas.height,0,0,image.width,image.height);
    if(edge && sheet.material==='ply') {
      const layers=Math.max(3,2*Math.floor(sheet.height/3)+1);
      for(let i=1;i<layers;i++) {
        const y=i*image.height/layers;
        c.fillStyle='#552d1aae';
        c.fillRect(0,y,image.width,1.8);
        if(i%2) {
          c.fillStyle='#713b212e';
          c.fillRect(0,y,image.width,image.height/layers);
        }
      }
    }
    const texture=new CanvasTexture(image);
    texture.colorSpace=SRGBColorSpace;
    const material=new MeshStandardMaterial({map:texture,color:edge?0x968779:0xaaa09a,roughness:1});
    material.addEventListener('dispose',()=>texture.dispose());
    return material;
  }
  const edge=sample(true), back=sample(false);
  const char=new MeshStandardMaterial({map:edge.map,color:0x412822,roughness:1});
  for(const m of [face,edge,char]) receiveProjection(m);
  // An irregular border of scorched fibres surrounds the blackened core.
  // Place these in arc length along each segment, never once per frame.
  const soot=document.createElement('canvas');
  soot.width=soot.height=64;
  const sc=soot.getContext('2d'), fade=sc.createRadialGradient(32,32,0,32,32,32);
  fade.addColorStop(0,'#110a06e8');
  fade.addColorStop(.22,'#291004a0');
  fade.addColorStop(.5,'#68250453');
  fade.addColorStop(.76,'#9e480f1f');
  fade.addColorStop(1,'#ac531000');
  sc.fillStyle=fade;
  sc.fillRect(0,0,64,64);
  function scorch(seg,amount) {
    if(amount<.012) return;
    const {x,y,u,v}=seg;
    const steps=Math.max(1,Math.ceil(Math.hypot(u-x,v-y)/.32));
    ctx.globalAlpha=amount;
    for(let i=0;i<steps;i++) {
      const t=i/steps, a=x+(u-x)*t,b=y+(v-y)*t;
      const variation=Math.sin(a*13.41+b*4.78)*Math.cos(b*9.8-a*3.62);
      const r=(.38+amount*2.38)*(1+variation*.37);
      ctx.drawImage(soot,a-r,b-r,2*r,2*r);
    }
    ctx.globalAlpha=1;
  }
  let last=0,previous;
  // Advance only the part of each stroke actually traversed, including
  // fractional end segments. Group consecutive strokes to avoid dark joins.
  function burn(record) {
    if(!record) return;
    if(record!==previous) {last=0;previous=record;}
    const {elapsed,settings:s}=record;
    if(elapsed===last) return;
    let active,amount=0,tail,minX,minY,maxX,maxY;
    function stroke() {
      if(!active) return;
      const {op,pass}=active, profile=active.profile??s[op];
      const depth=penetration(sheet.material,profile,pass,s.air,focusError(s,op));
      const dose=profile.power/100*60/profile.speed;
      // Project the rectangular spot perpendicular to this stroke.
      const dx=active.u-active.x, dy=active.v-active.y;
      const [a,b]=sheet.spot??[.10,.15];
      const spot=Math.hypot(dx*b,dy*a)/Math.hypot(dx,dy) || a;
      const width=spot+.12+.17*Math.log1p(25*dose)+Math.abs(focusError(s,'mark'))*.09+amount*.87;
      ctx.lineWidth=width*2.9;
      ctx.strokeStyle='rgba(87,35,9,'+Math.min(.56,(s.air?.27:.4)+dose*2)+')';
      ctx.stroke();
      ctx.lineWidth=width;
      ctx.strokeStyle=amount>.25?'#100907':'rgba(28,11,5,'+Math.min(1,Math.sqrt(depth)*5.1)+')';
      ctx.stroke();
      // Round caps and joins, the largest possible soot stamp and an
      // extra two pixels for antialiasing, all in the same stock frame.
      const pad=5*Math.max(width*1.45,(.38+amount*2.38)*1.37)+2;
      updates.mark(canvas.width/2+5*minX-pad,canvas.height/2+5*minY-pad,
        canvas.width/2+5*maxX+pad,canvas.height/2+5*maxY+pad);
      active=null;
    }
    traceRecord(record,last,seg=>{
      if(!touches(seg,media[sheet.material])) return;
      const {op,x,y,u,v}=seg;
      if(!active || active.op!==op || active.pass!==seg.pass ||
          active.profile?.power!==seg.profile?.power || active.profile?.speed!==seg.profile?.speed ||
          Math.abs(tail.u-x)>.00001 || Math.abs(tail.v-y)>.00001) {
        stroke();
        ctx.beginPath();
        ctx.moveTo(x,y);
        minX=maxX=x; minY=maxY=y;
        active=seg;
        const settings=seg.profile?{...s,[op]:seg.profile}:s;
        amount=scorching(heatLoad(sheet.material,settings,op,seg.pass));
      }
      scorch(seg,amount);
      minX=Math.min(minX,u,x); minY=Math.min(minY,v,y);
      maxX=Math.max(maxX,u,x); maxY=Math.max(maxY,v,y);
      ctx.lineTo(u,v);
      tail=seg;
    });
    stroke();
    last=elapsed;
  }
  return {materials:[face,edge,back,char],burn};
}

function polygonPath(path,contour,hole) {
  const points=insetPolygon(contour.points,hole?-halfKerf:halfKerf);
  const [cx,cy]=hole?contour.offset:[0,0];
  // Shape lives in XY until extrusion rotates it onto the bed. Invert Y
  // and orient holes oppositely to the outer ring for inward-facing walls.
  if(winding(points)!==(hole?-1:1)) points.reverse();
  path.moveTo(cx+points[0][0],-cy-points[0][1]);
  for(let i=1;i<points.length;i++) path.lineTo(cx+points[i][0],-cy-points[i][1]);
}

export function solid(sheet,s,materials,role,holes=[]) {
  const {round,length,width}=media[sheet.material], [cx,cy]=s.offset;
  const disc=role==='disc', r=s.size/2;
  const shape=new Shape();
  if(disc && s.points) polygonPath(shape,s,false);
  else if(round || disc) shape.absarc(0,0,disc?r-halfKerf:length/2,0,tau,false);
  else {
    shape.moveTo(-length/2,-width/2);
    shape.lineTo(-length/2,width/2);
    shape.lineTo(length/2,width/2);
    shape.lineTo(length/2,-width/2);
    shape.closePath();
  }
  const circles=holes.filter(c=>!c.points);
  for(const contour of holes) {
    const hole=new Path();
    if(contour.points) polygonPath(hole,contour,true);
    else hole.absarc(contour.offset[0],-contour.offset[1],contour.size/2+halfKerf,0,tau,true);
    shape.holes.push(hole);
  }
  const geo=new ExtrudeGeometry(shape,{depth:sheet.height,bevelEnabled:false,curveSegments:128});
  geo.rotateX(-Math.PI/2);
  const {position:p,normal:n,uv}=geo.attributes;
  geo.clearGroups();
  let last,start=0;
  for(let i=0;i<p.count;i+=3) {
    const x=p.getX(i),z=p.getZ(i);
    // Only the original perimeter retains its unburned edge. A radius
    // check alone cannot distinguish the walls of a concave polygon.
    const cut=disc || (round ? Math.hypot(x,z)<length/2-.0001
      : Math.abs(x)<length/2-.0001 && Math.abs(z)<width/2-.0001);
    const index=n.getY(i)>.9?0:n.getY(i)<-.9?2:cut?3:1;
    const hole=index===3 ? circles.find(h=>Math.hypot(x-h.offset[0],z-h.offset[1])<h.size/2+.31) : undefined;
    const curved=disc?!s.points:cut?!!hole:round;
    if(i && index!==last) {geo.addGroup(start,i-start,last);start=i;}
    last=index;
    for(let j=i;j<i+3;j++) {
      const a=p.getX(j),b=p.getZ(j);
      if(index===1 || index===3) {
        // A triangle wave keeps the join continuous on round edges.
        const along=curved ? Math.acos(Math.cos(3*Math.atan2(b-(hole?.offset[1]??0),a-(hole?.offset[0]??0))))/Math.PI
          : Math.abs(n.getX(i))>.5 ? .5+(b+(disc?cy:0))/width : .5+(a+(disc?cx:0))/length;
        uv.setXY(j,along,p.getY(j)/sheet.height);
      } else {
        uv.setXY(j,.5+(a+(disc?cx:0))/length,.5-(b+(disc?cy:0))/width);
      }
    }
  }
  geo.addGroup(start,p.count-start,last);
  geo.computeBoundingSphere();
  const mesh=new Mesh(geo,materials);
  mesh.receiveShadow=mesh.castShadow=true;
  return mesh;
}

// A moving kerf floor closes the gap between two solids until the beam
// reaches the underside. Each angular interval or polygon edge has its
// own pass count.
function channel(sheet,s,materials) {
  const count=s.points?s.points.length-1:sectors;
  const {length,width}=media[sheet.material];
  const geo=new BufferGeometry(), pos=[], uv=[], idx=[];
  function vertex(a,b) {
    const x=s.offset[0]+a, z=s.offset[1]+b;
    pos.push(x,sheet.height,z);
    uv.push(.5+x/length,.5-z/width);
  }
  if(s.points) {
    // Long straight cuts must not slope into the next edge. Give each
    // segment four independent vertices, sharing the exact wall outlines.
    const walls=[insetPolygon(s.points),insetPolygon(s.points,-halfKerf)];
    if(winding(s.points)<0) walls.reverse();
    for(let i=0;i<count;i++) {
      for(const j of [i,i+1]) for(const wall of walls) vertex(...wall[j]);
      const k=i*4;
      idx.push(k,k+2,k+1,k+1,k+2,k+3);
    }
  } else for(let i=0;i<=count;i++) {
    const a=tau*i/count;
    for(const sign of [-1,1]) {
      const r=s.size/2+sign*halfKerf;
      vertex(r*Math.sin(a),-r*Math.cos(a));
    }
    const k=i*2;
    if(i<count) idx.push(k,k+2,k+1,k+1,k+2,k+3);
  }
  const vertices=new Float32BufferAttribute(pos,3);
  geo.setAttribute('position',vertices);
  geo.setAttribute('uv',new Float32BufferAttribute(uv,2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const material=materials[0].clone();
  material.onBeforeRender=materials[0].onBeforeRender;
  receiveProjection(material);
  material.side=DoubleSide;
  const mesh=new Mesh(geo,material);
  const underside=geo.clone();
  underside.translate(0,-sheet.height,0);
  for(let i=0;i<idx.length;i+=3) underside.index.setXYZ(i,idx[i],idx[i+2],idx[i+1]);
  underside.computeVertexNormals();
  const floor=new Mesh(underside,materials[2]);
  mesh.add(floor);
  // The floor can descend farther than the width of a small opening.
  // Keep its full travel inside the camera and picking bounds.
  geo.computeBoundingSphere();
  geo.boundingSphere.center.y=sheet.height/2;
  geo.boundingSphere.radius=Math.hypot(geo.boundingSphere.radius,sheet.height/2);
  let version=-1;
  function advance() {
    if(version===s.version) return;
    version=s.version;
    if(s.points) {
      // Through-cuts may be disjoint. Pack the remaining quads into one
      // draw range, reversing the triangle winding for the underside.
      let end=0;
      for(let i=0;i<count;i++) {
        const y=sheet.height-s.depth[i];
        if(y<=1e-6) continue;
        for(let j=0;j<4;j++) vertices.setY(i*4+j,y);
        for(let j=0;j<6;j++) {
          geo.index.setX(end,idx[i*6+j]);
          underside.index.setX(end++,idx[i*6+5-j]);
        }
      }
      vertices.needsUpdate=geo.index.needsUpdate=underside.index.needsUpdate=true;
      geo.setDrawRange(0,end);
      underside.setDrawRange(0,end);
      mesh.visible=end>0;
      return;
    }
    let first=count,last=-1;
    for(let i=0;i<count;i++) {
      const d=s.depth[i];
      if(d<sheet.height-1e-6) {first=Math.min(first,i);last=i;}
      for(let j=0;j<2;j++) vertices.setY(i*2+j,sheet.height-d);
    }
    for(let j=0;j<2;j++) vertices.setY(count*2+j,vertices.getY(count*2-2));
    vertices.needsUpdate=true;
    geo.setDrawRange(first*6,Math.max(0,last-first+1)*6);
    underside.setDrawRange(geo.drawRange.start,geo.drawRange.count);
    mesh.visible=last!==-1;
  }
  return {mesh,advance};
}

export function looseLaserPart(stock,grains) {
  const {laser:sheet}=stock,{settings:s,disc}=sheet;
  const {materials,burn}=surface(sheet,grains);
  if(sheet.history) {
    for(const record of sheet.history) burn(record);
  } else {
    // Pre-layer workshop sessions.
    const path=plan(s,[0,0],[0,0],240);
    burn({settings:s,start:path.start,elapsed:path.duration});
  }
  return solid(sheet,s,materials,disc?'disc':'blank');
}

function sheetMesh(sheet,machine,grains) {
  const work=new Group(), skin=surface(sheet,grains);
  let painted=0,grooves=[];
  function clear() {
    work.traverse(child=>child.geometry?.dispose());
    work.clear();
    for(const g of grooves) g.mesh.material.dispose();
  }
  function update() {
    const {contours,position}=sheet;
    work.position.set(position[0],machine.spec.laser.bed,machine.spec.laser.centreZ+position[1]);
    if(!work.children.length || grooves.length!==contours.length) {
      clear();
      const outer=solid(sheet,machine.settings,skin.materials,contours.length?'surround':'blank',contours);
      work.add(outer);
      work.boundingSphere=outer.geometry.boundingSphere;
      grooves=contours.map(contour=>{
        const piece=solid(sheet,contour,skin.materials,'disc');
        piece.position.set(contour.offset[0],0,contour.offset[1]);
        const groove=channel(sheet,contour,skin.materials);
        work.add(piece,groove.mesh);
        return {...groove,piece,contour};
      });
    }
    while(painted<sheet.history.length) skin.burn(sheet.history[painted++]);
    skin.burn(sheet.run);
    for(const g of grooves) {
      g.piece.visible=!g.contour.removed;
      g.advance();
    }
  }
  function dispose() {
    clear();
    work.removeFromParent();
    skin.materials.forEach(m=>m.dispose());
  }
  return {work,update,dispose};
}

export function bindSheet(root,machine,targets,grains) {
  const work=new Group(), meshes=new Map();
  root.add(work);
  function update() {
    for(const [sheet,mesh] of meshes) {
      if(machine.sheets.includes(sheet)) continue;
      targets.delete(mesh.work);
      mesh.dispose();
      meshes.delete(sheet);
    }
    for(const sheet of machine.sheets) {
      let mesh=meshes.get(sheet);
      if(!mesh) {
        mesh=sheetMesh(sheet,machine,grains);
        meshes.set(sheet,mesh);
        work.add(mesh.work);
        targets.set(mesh.work,{object:mesh.work,kind:'workpiece',component:sheet,laser:machine});
      }
      mesh.update();
    }
  }
  return {work,update,partMesh:sheet=>meshes.get(sheet)?.work};
}
