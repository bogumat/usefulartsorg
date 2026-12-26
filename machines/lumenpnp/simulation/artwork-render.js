import { mm, tau } from '../../../engine/mechanics/mechanics.js';
import { ExtrudeGeometry, Path, Shape, Vector2 } from '../../../engine/rendering/three.js';
import { artworkPlots } from './artwork.js';
import { pulseBoard } from './pulse.js';

function layer(canvas, art, commands, color) {
  const ctx = canvas.getContext('2d');
  const sx = canvas.width / art.width, sy = canvas.height / art.height;
  ctx.save();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.scale(sx, -sy);
  ctx.translate(art.offsetX - pulseBoard.x, art.offsetY - pulseBoard.y);
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.fillStyle = ctx.strokeStyle = color;
  for (const { paths, stroke, fill, clear } of commands) {
    ctx.globalCompositeOperation = clear ? 'destination-out' : 'source-over';
    ctx.beginPath();
    for (const path of paths) {
      ctx.moveTo(path[0].x, path[0].y);
      for (let i = 1; i < path.length; i++) ctx.lineTo(path[i].x, path[i].y);
      if (fill) ctx.closePath();
    }
    if (fill) ctx.fill('evenodd');
    if (stroke) {
      ctx.lineWidth = stroke;
      ctx.stroke();
    }
  }
  ctx.restore();
}

// Same rendering for the placement preview and the 3D board. A solder
// mask opening exposes gold only where it actually intersects copper.
export function drawArtwork(art, canvas) {
  const { width, height } = canvas;
  const { copper, mask, silk } = artworkPlots(art);
  const ctx = canvas.getContext('2d');
  const foil = canvas.cloneNode(false), stencil = canvas.cloneNode(false);
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.scale(width / art.width, -height / art.height);
  ctx.translate(-pulseBoard.x, -pulseBoard.y);
  ctx.beginPath();
  for (const loop of art.contours) {
    ctx.moveTo(loop[0].x, loop[0].y);
    for (const p of loop.slice(1)) ctx.lineTo(p.x, p.y);
    ctx.closePath();
  }
  for (const { x, y, radius } of art.holes) {
    ctx.moveTo(x + radius, y);
    ctx.arc(x, y, radius, 0, tau);
  }
  ctx.clip('evenodd');
  ctx.resetTransform();
  ctx.fillStyle = '#085443';
  ctx.fillRect(0, 0, width, height);
  layer(foil, art, copper, '#258d6f');
  ctx.drawImage(foil, 0, 0);
  // When the optional mask is absent, expose just flashed pads.
  const openings = art.sources.mask ? mask : copper.filter(p => p.at);
  layer(stencil, art, openings, '#362d29');
  ctx.drawImage(stencil, 0, 0);
  const exposure = stencil.getContext('2d');
  exposure.save();
  exposure.globalCompositeOperation = 'source-in';
  exposure.drawImage(foil, 0, 0);
  exposure.fillStyle = '#ffc34e';
  exposure.fillRect(0, 0, width, height);
  exposure.restore();
  ctx.drawImage(stencil, 0, 0);
  layer(stencil, art, silk, '#fff9e7');
  ctx.drawImage(stencil, 0, 0);
  ctx.restore();
}

// Extrude the physical outline, including routed cutouts and drill bores.
// The cap uses the same origin and bounds as the unscaled Gerber artwork.
export function artworkGeometry(art) {
  const points = loop => loop.map(p => new Vector2(p.x - pulseBoard.x, p.y - pulseBoard.y));
  const profile = new Shape(points(art.contours[0]));
  for (const loop of art.contours.slice(1)) profile.holes.push(new Path(points(loop)));
  for (const { x, y, radius } of art.holes) {
    const hole = new Path();
    hole.absarc(x - pulseBoard.x, y - pulseBoard.y, radius, 0, tau, true);
    profile.holes.push(hole);
  }
  const geometry = new ExtrudeGeometry(profile, { depth: 1.6, bevelEnabled: false, curveSegments: 8 });
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, .5 + position.getX(i) / art.width, .5 + position.getY(i) / art.height);
  }
  // ExtrudeGeometry emits bottom and top triangles, then vertical walls.
  // The underside and walls share the bare laminate material.
  const [caps, sides] = geometry.groups;
  geometry.clearGroups();
  geometry.addGroup(0, caps.count / 2, 1);
  geometry.addGroup(caps.count / 2, caps.count / 2, 0);
  geometry.addGroup(sides.start, sides.count, 1);
  return geometry.translate(0, 0, -1.6).rotateX(-Math.PI / 2).scale(mm, mm, mm);
}
