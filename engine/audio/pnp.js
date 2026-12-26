// LumenPnP motor pitches and pneumatic levels are illustrative. The job
// supplies motion, vacuum transfers and sprocket travel in machine time.
const drive = { attack: .008, release: .025 };
const pneumatic = { attack: .005, release: .018 };

function motor(mix, name, speed) {
  if (speed > 0) mix.tone(name, 85 + 2.3 * speed, Math.min(.27, speed * .01), drive);
}

export function pickAndPlace(p, mix) {
  const move = p.running && p.current;
  if (!move || move.end <= move.time) return;
  const { from, to, time, end } = move;
  // Differentiate the eased stroke in job seconds so time-lapse never
  // multiplies the pitch. A shared belt drives both nozzle heights.
  const t = (p.elapsed - time) / (end - time);
  const rate = 6 * t * (1 - t) / (end - time);
  motor(mix, 'stepX', Math.abs(to.x - from.x) * rate);
  motor(mix, 'stepY', Math.abs(to.y - from.y) * rate);
  motor(mix, 'stepZ', Math.abs(to.z - from.z) * rate);
  if (from.angles.some((angle, i) => angle !== to.angles[i]))
    mix.tone('rotation', 340, .15, drive);

  if (p.held.some(part => part !== null)) {
    mix.tone('pump', 105, .18);
    mix.noise('vacuum', 1100, .12);
  }
  if (from.held.some((part, i) => part !== to.held[i]))
    mix.noise('valve', 2600, .4, pneumatic);

  const lane = p.feeding;
  if (lane) {
    // A short ratchet sound at each 4 mm hole, twice for an 8 mm feed.
    const click = Math.exp(-12 * (p.feedDistance(lane) / 4 % 1));
    mix.noise('tape', 1900, .12 + .42 * click, pneumatic);
  }
}
