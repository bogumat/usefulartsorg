import { sheetThickness } from './dimensions.js';

export const bedOrigin = m => [0,316-m.axes.Z.position,15];
// Pull the sheet clear of the registration stops before lowering it onto
// the bench. The collision surface and anything still bonded use this pose.
export function sheetOrigin(m) {
  const [,bed,z] = bedOrigin(m);
  const u = m.sheetTravel;
  const ease = t => t <= 0 ? 0 : t >= 1 ? 1 : t*t*(3-2*t);
  const raised = bed+6*ease(u/.14);
  return [0,raised+(sheetThickness-raised)*ease((u-.68)/.32),z+365*ease((u-.14)/.54)];
}
export const plateBoxes = [[0,0,258,258], [39,134,178,10], [0,-133,54,8]]
  .map(([x,z,w,d])=>[x,-sheetThickness/2,z,w,sheetThickness,d]);
export function printerSupports() {
  return [
    { boxes: [
      [0,-8,0,4000,16,4000], [0,18,0,382,36,382], [0,229,-176,382,390,36],
      [0,428,0,386,56,390],
      ...[-1,1].flatMap(s => [[s*175,217,174,34,370,39], [s*151,171,149,15,283,15]]),
    ] },
    { at: bedOrigin, bed:true, axis:'Z', boxes: [[0,-10-sheetThickness/2,0,261,20-sheetThickness,261]] },
    { at: sheetOrigin, bed:true, axis:'Z', boxes: plateBoxes },
    { at: m => [m.axes.X.position-128,316,143-m.axes.Y.position-m.overtravel], axis:'X',
      boxes: [[0,48,0,75,89,73]] },
  ];
}
