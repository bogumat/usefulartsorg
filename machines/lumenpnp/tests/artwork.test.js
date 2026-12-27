import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Mesh, MeshBasicMaterial, Raycaster, Vector3 } from '../../../engine/rendering/three.js';
import { artworkContains, artworkPlots, parseArtwork, validateArtwork } from '../simulation/artwork.js';
import { artworkGeometry } from '../simulation/artwork-render.js';
import { importJob, parsePlacements } from '../simulation/import.js';
import { pulseBoard, pulseFiducials } from '../simulation/pulse.js';

const gerber = data => Buffer.from('%FSLAX43Y43*%%MOMM*%%ADD10C,0.2*%D10*' + data + 'M02*');
const copper = gerber('X4000Y-3000D03*');
const outline = 'X0Y0D02*X20000Y0D01*X20000Y-10000D01*X0Y-10000D01*X0Y0D01*';
const board = { 'edge.gm1': gerber(outline), 'top.gtl': copper };

test('Pulse 12 plots put the two rounded copper pads under C1 and use the three real registration marks', async () => {
  const read = name => readFile(new URL('../hardware/pulse-12/pulse-12' + name, import.meta.url));
  const files = {};
  for (const suffix of ['-F_Cu.gtl', '-Edge_Cuts.gm1', '-F_Mask.gts', '-F_Silkscreen.gto', '.drl']) {
    files['fab/pulse' + suffix] = await read(suffix);
  }
  const rows = parsePlacements((await read('-top.csv')).toString());
  const art = parseArtwork(files, rows);
  assert.deepEqual([art.width, art.height, art.holes.length], [90, 74, 26]);
  assert.deepEqual(art.fiducials, pulseFiducials);
  assert.equal(art.fallback, false);
  assert.equal(art.contours[0].length, 8, 'four chamfered corners');
  const { copper, mask, silk } = artworkPlots(art);
  const [c1] = importJob(rows, {}, 'pulse.zip', art).placements;
  assert.equal(c1.ref, 'C1');
  for (const dy of [-.95, .95]) {
    const matches = p => p.at && Math.hypot(p.at.x + art.offsetX - c1.x, p.at.y + art.offsetY - c1.y - dy) < .0001;
    assert.ok(copper.some(p => matches(p) && p.fill && p.stroke > 0));
    assert.ok(mask.some(matches));
  }
  assert.ok(silk.some(p => p.fill) && silk.some(p => p.stroke > 0));
  const saved = JSON.parse(JSON.stringify(art));
  saved.offsetX = 0;
  assert.deepEqual(validateArtwork(saved), art, 'restore derives dimensions from plots');
});

test('The extruded board has a true routed cutout and drill bore with no triangles across the openings', () => {
  const routed = gerber(outline + 'G75*X12000Y-5000D02*G03*X12000Y-5000I-2000J0D01*');
  const art = parseArtwork({ ...board, 'edge.gm1': routed, 'holes.drl': Buffer.from('M48\nMETRIC\nT1C1.2\n%\nT1\nX6.0Y-5.0\nM30') }, []);
  assert.equal(art.fallback, true);
  assert.equal(artworkContains(art, pulseBoard), false);
  const mesh = new Mesh(artworkGeometry(art), new MeshBasicMaterial());
  const ray = x => new Raycaster(new Vector3(.001 * x, .01, 0), new Vector3(0, -1, 0)).intersectObject(mesh);
  assert.equal(ray(0).length, 0, 'routed circle');
  assert.equal(ray(-4).length, 0, 'drill hole');
  const [face] = ray(7);
  assert.ok(Math.abs(face.uv.x - .85) < .00001 && Math.abs(face.uv.y - .5) < .00001);
  mesh.geometry.dispose();
  mesh.material.dispose();
});

test('Artwork import rejects ambiguous layers, mixed origins, malformed outlines and unsupported drawing commands', () => {
  assert.throws(() => parseArtwork({ 'top.gtl': copper }, []), /Edge.Cuts/);
  assert.throws(() => parseArtwork({ ...board, 'duplicate-F_Cu.gbr': copper }, []), /one F.Cu/);
  assert.throws(() => parseArtwork(board, [{ x: 120, y: 100 }]), /same origin/);
  assert.throws(() => parseArtwork({ ...board, 'edge.gm1': gerber('X0Y0D02*X0Y5000D01*') }, []), /closed/);
  assert.throws(() => parseArtwork({ ...board, 'top.gtl': gerber('G91*') }, []), /Unsupported/);
  assert.throws(() => parseArtwork({ ...board, 'holes.drl': Buffer.from('M48\nMETRIC\nT1C1.0\n%\nT1\nX1000Y2000') }, []), /decimal/);
  const saved = structuredClone(parseArtwork(board, []));
  saved.sources.silk = 'X'.repeat(1024 * 1024);
  assert.throws(() => validateArtwork(saved), /1 MiB/);
});
