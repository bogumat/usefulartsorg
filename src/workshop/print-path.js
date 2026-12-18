// One row per move endpoint, preceded by the initial XYZ. Time is a
// duration, not an ever-growing float timestamp (sub-ms moves matter).
export const stride = 9;
export const E = 3, WIDTH = 4, HEIGHT = 5, TIME = 6, LAYER = 7, TOOL = 8;

export function printPiece(moves,key,ends,support = false) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, top = 0, bottom = Infinity;
  for (const end of ends) {
    const i = end*stride, j = i-stride, r = moves[i+WIDTH]/2;
    minX = Math.min(minX,moves[j]-r,moves[i]-r);
    maxX = Math.max(maxX,moves[j]+r,moves[i]+r);
    minY = Math.min(minY,moves[j+1]-r,moves[i+1]-r);
    maxY = Math.max(maxY,moves[j+1]+r,moves[i+1]+r);
    top = Math.max(top,moves[i+2],moves[i+HEIGHT]);
    bottom = Math.min(bottom,moves[i+2]-moves[i+HEIGHT]);
  }
  return { key, support, ends:ends instanceof Uint32Array ? ends : Uint32Array.from(ends), minX, minY, maxX, maxY, top, bottom:Math.max(0,bottom) };
}
