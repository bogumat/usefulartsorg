// The contact solids follow the same bed, saddle and slide dimensions as
// the swarf supports. Each moving group is a kinematic rigid body.
export function latheSupports() {
  return [
    { boxes: [
      [0, -8, 0, 4000, 16, 4000],
      [0, 20, -139, 450, 42, 4], [0, 20, 145, 450, 42, 4],
      [-224, 20, 3, 4, 42, 284], [224, 20, 3, 4, 42, 284],
      [4.5, 27.5, 4, 349, 27, 12.6], [4.5, 27.5, 56, 349, 27, 12.6],
      ...[-164,-105,-50,14,76,130,173].map(x => [x,20,30,11,10,43]),
      [-142, 74.75, 30, 56, 67.5, 62], [-97, 87, 30, 31, 57, 57],
    ] },
    { at: m => [-22+m.axes.Z.position,0,0], boxes: [
      [0,50.5,37,43,19,138], [0,45.46,30,69,8.92,69], [0,28,75,43,17,13],
    ] },
    { at: m => [-22+m.axes.Z.position,0,30+m.axes.X.position], boxes: [
      [0,65.8,15.5,48,11.6,65], [-11.5,85.08,31,19.7,26.96,26.8],
    ] },
    { at: m => [m.slides.tailstock.offset,0,0], boxes: [
      [154,48.5,30,44,15,61], [154,65,19,44,18,17], [154,87,28.5,61,28,34],
    ] },
  ];
}
