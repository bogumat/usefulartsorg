export const around = 192,
  layerHeight = 0.2,
  turns = 432,
  segments = turns * around;
export const timeScales = [1, 2, 5, 10, 20, 30, 60, 120, 240, 600];
export const speeds = [50, 100, 124, 166];
export function clock(t) {
  const sec = Math.ceil(Math.max(0, t));
  return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
}
