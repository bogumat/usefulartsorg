import { Box3, DoubleSide, Matrix4, Mesh, Ray, Triangle, Vector3 } from '../three.js';

// Each tile owns a disjoint subset of the render triangles. Bound the entire
// original blank so cutting, undo and flipping cannot invalidate the boxes.
// The small padding covers conversion from mm doubles to Float32 positions.
const span = 16;
function bounds(x0,y0,z0,x1,y1,z1) {
  return new Box3(new Vector3(x0,y0,z0), new Vector3(x1,y1,z1)).expandByScalar(.0001);
}

function visitRange(index, start, end, visit) {
  for (let i = start; i < end; i += 3) visit(index[i], index[i+1], index[i+2], i/3);
}

export function blockTiles(geometry, stock, slots, wallStart) {
  const { nx, nz, dx, dz, spec } = stock;
  const ox = -spec.length/2, oz = -spec.width/2;
  const index = geometry.index.array;
  const tiles = [];
  for (let z0 = 0; z0 < nz; z0 += span) for (let x0 = 0; x0 < nx; x0 += span) {
    const x1 = Math.min(x0+span, nx), z1 = Math.min(z0+span, nz);
    tiles.push({
      x0, x1, z0, z1, version: 0,
      bounds: bounds(ox+x0*dx, 0, oz+z0*dz, ox+x1*dx, spec.height, oz+z1*dz),
      forEachTriangle(visit) {
        // Four perimeter runs are stored in clockwise order, starting at -X.
        const wall = (first, last) => visitRange(index, wallStart+6*first, wallStart+6*last, visit);
        if (!x0) wall(z0, z1);
        if (z1 === nz) wall(nz+x0, nz+x1);
        if (x1 === nx) wall(2*nz+nx-z1, 2*nz+nx-z0);
        if (!z0) wall(2*(nz+nx)-x1, 2*(nz+nx)-x0);
        for (let z = z0; z < z1; z++) {
          const end = 2*(z*nx+x1);
          for (let f = 2*(z*nx+x0); f < end; f++) {
            if (slots[f] < 0) continue;
            const i = 6*slots[f];
            visit(index[i], index[i+1], index[i+2], i/3);
            visit(index[i+3], index[i+4], index[i+5], i/3+1);
          }
        }
      },
    });
  }
  bindTiles(geometry, tiles);
}

export function barTiles(geometry, stock, sides) {
  const { nx, dx, spec } = stock;
  const index = geometry.index.array, ring = sides * 6;
  const r = spec.diameter / 2, tiles = [];
  for (let x0 = 0; x0 < nx; x0 += span) {
    const x1 = Math.min(x0+span, nx);
    tiles.push({
      x0, x1, version: 0,
      bounds: bounds(x0*dx, -r, -r, x1*dx, r, r),
      forEachTriangle(visit) {
        // Don't send collapsed rings past a parting cut to Rapier.
        visitRange(index, x0*ring, Math.min(x1, this.end)*ring, visit);
      },
    });
  }
  // The caps and the bore can move axially when the free end is parted.
  tiles.push({
    version: 0, bounds: bounds(0, -r, -r, spec.length, r, r),
    forEachTriangle(visit) { visitRange(index, nx*ring, geometry.drawRange.count, visit); },
  });
  bindTiles(geometry, tiles);
}

function bindTiles(geometry, tiles) {
  geometry.stockTiles = tiles;
  geometry.boundingBox = new Box3();
  for (const tile of tiles) geometry.boundingBox.union(tile.bounds);
}

// Use the same triangle test and intersection data as Three's indexed mesh.
// Tile boundaries never change the draw mesh or turn a hole into a pick hit.
const inverse = new Matrix4(), ray = new Ray(), hit = new Vector3();
const a = new Vector3(), b = new Vector3(), c = new Vector3();
export function stockRaycast(raycaster, hits) {
  const { geometry, material } = this;
  if (!geometry.stockTiles || material?.side !== DoubleSide) return Mesh.prototype.raycast.call(this, raycaster, hits);
  ray.copy(raycaster.ray).applyMatrix4(inverse.copy(this.matrixWorld).invert());
  if (!ray.intersectsBox(geometry.boundingBox)) return;
  const { position, normal } = geometry.attributes;
  const found = [];
  const visit = (i, j, k, faceIndex) => {
    a.fromBufferAttribute(position,i);
    b.fromBufferAttribute(position,j);
    c.fromBufferAttribute(position,k);
    if (!ray.intersectTriangle(a,b,c,false,hit)) return;
    const point = hit.clone().applyMatrix4(this.matrixWorld);
    const distance = raycaster.ray.origin.distanceTo(point);
    if (distance < raycaster.near || distance > raycaster.far) return;
    const barycoord = new Vector3();
    Triangle.getBarycoord(hit,a,b,c,barycoord);
    const shading = Triangle.getInterpolatedAttribute(normal,i,j,k,barycoord,new Vector3());
    if (shading.dot(ray.direction) > 0) shading.negate();
    const face = { a:i, b:j, c:k, normal:Triangle.getNormal(a,b,c,new Vector3()), materialIndex:0 };
    found.push({ object:this, distance, point, normal:shading, face, faceIndex, barycoord });
  };
  for (const tile of geometry.stockTiles) if (ray.intersectsBox(tile.bounds)) tile.forEachTriangle(visit);
  // Three resolves coincident hits in buffer order, including rim seams.
  if (found.length > 1) found.sort((a,b) => a.faceIndex-b.faceIndex);
  for (const intersection of found) hits.push(intersection);
}
