// Gold P1/X1 sheet, including textured PEI on both faces (mm).
export const sheetThickness = .5 + 2*.075;

// Fit the housing between the nozzle at Y 316 and the front beam at
// Y 404.1. Keep the loom ends on their sockets in both GLB and live rig.
export const headScale = .86;
export const ptfeHeight = 316 + 111*headScale;
export const cableSocket = [-13*headScale, 316+107*headScale, -23*headScale];
