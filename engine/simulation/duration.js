export function duration(t) {
  const sec = Math.ceil(Math.max(0, t));
  return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
}
