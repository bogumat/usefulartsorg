// D1 coordinates, in millimetres. +Z is towards the control panel.
// The honeycomb is centred in the opening, the beam travels ahead of the rail.
export const panel = { side:500, top:22, z:-10 };
export const railOffset = 74;
export const serviceRadii = [3.6, 2.5, 3.5];
export const riserHeight = 45;

// The two cable folds take up travel independently. The fixed length of
// each straight return is shared between the moving and stationary ends.
// The hose feeds from outside the machine and plugs into the white collet.
export function services(x, z, foot, rise=0) {
  const rail = z-railOffset, top = foot+150, back = rail-26;
  const tail = Math.max(-254,(back-276)/2);
  const high = Math.max(top+30, rise+211);
  const loop = fold=>[[248,97+rise,back],[154,97+rise,back],[50,97+rise,back],
      [(50+fold)/2,102+rise,back-3],[fold,120+rise,back-2],
      [fold-13,(high+120+rise)/2,rail-12],[fold+4,high-11,rail+7],
      [(fold+x+4)/2,high,rail+22],[x,top+21,z-34],[x,top-5,z-36]];

  // The tip of the fold travels about half as far as the head. Solve
  // for its position at a fixed chord length, including changes in Z.
  let left=-259, right=Math.min(x,39);
  for(let i=0;i<13;i++) {
    const mid=(left+right)/2;
    const path=loop(mid);
    let length=0;
    for(let j=1;j<path.length;j++) {
      const [a,b,c]=path[j], [d,e,f]=path[j-1];
      length+=Math.hypot(a-d,b-e,c-f);
    }
    if(length>660) left=mid;
    else right=mid;
  }
  const arch=Math.min((x-275)/2,x-66);
  return [
    loop((left+right)/2),
    [[-327,3,174],[-330,60+rise,137],[-312,119+rise,z*.34+70],
      [Math.min(-264,x-97),top+22,z+19],[arch,top+59,z+15],
      [x-42,top+51,z+11],[x-15,top+27,z+11],[x-11,top+2,z+11]],
    [[265,19+rise,131],[263,13+rise,89],[261,9+rise,tail+18],
      [261,10+rise,tail],[261,20+rise,tail-10],[261,29+rise,tail-4],
      [260,31+rise,Math.max(back-17,tail+3)],[257,48+rise,back-8],
      [253,83+rise,back-5],[248,97+rise,back]],
  ];
}
