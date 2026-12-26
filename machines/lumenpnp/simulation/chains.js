// Both cable carriers run out along a straight channel, turn through a
// semicircle and return to the moving mount. Keep the link pitch constant.
export const carriers = [
  { axis: 'X', count: 22, radius: 23 },
  { axis: 'Y', count: 26, radius: 36 },
];

export function poseChain(links, radius, end) {
  const pitch = 16, length = pitch * links.length;
  const turn = (length - Math.PI * radius + end) / 2;
  links.forEach((link, i) => {
    const distance = (i + .5) * pitch;
    const a = Math.max(0, Math.min(Math.PI, (distance - turn) / radius));
    const x = a === 0 ? distance : a === Math.PI ? end + length - distance : turn + radius * Math.sin(a);
    link.position.set(.001 * x, .001 * radius * (1 - Math.cos(a)), 0);
    link.rotation.z = a;
  });
}
