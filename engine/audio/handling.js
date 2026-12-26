// Detect physical stops once, even when a control can be animated, dragged
// or set immediately. Keeping the last value also silences initial restore.
export function hardware(m, mix, state) {
  const s = state.hardware ??= { stops: new WeakMap(), axes: new WeakMap() };
  function stop(actuator, name, hz, strength) {
    if (!actuator) return;
    if (!actuator.moving && s.stops.has(actuator) && s.stops.get(actuator) !== actuator.value)
      mix.hit(name, hz, strength, .06);
    s.stops.set(actuator, actuator.value);
  }
  stop(m.fixture, 'fixture', 760, .57);
  stop(m.usb?.plug, 'usb', 2450, .27);
  for (const panel of Object.values(m.panels)) stop(panel, 'panel', 410, .68);
  for (const slide of Object.values(m.slides)) stop(slide.clamp, 'clamp', 1330, .46);

  const { bit, tool } = m.slides.tailstock ?? {};
  if (s.ready) {
    if (m.drive.mode !== s.mode) mix.hit('rocker', 1340, .64, .047, .14);
    if (m.tool !== s.tool || tool !== s.attachment || bit !== s.bit)
      mix.hit('tool', 2030, .5, .085, .48);
  }
  const manual = !m.cnc && !m.sample && !m.job;
  for (const axis of Object.values(m.axes)) {
    if (manual && s.manual && s.axes.get(axis) !== axis.position)
      mix.hit('wheel', 540, .16, .074, .12);
    s.axes.set(axis, axis.position);
  }
  Object.assign(s, { ready: true, mode: m.drive.mode, tool: m.tool, attachment: tool, bit, manual });
}

// Detect a landing from the change in vertical velocity (mm/s). Keep
// the strongest impact per frame. Ignore held pieces and resting jitter.
export function impacts(m, mix, state) {
  const previous = state.falls ??= new WeakMap();
  let speed = 200, landed;
  function check(part, vy) {
    if (part === m.parts?.grip?.part || part === m.heldCurl) {
      previous.delete(part);
      return;
    }
    const falling = -previous.get(part);
    if (falling > speed && vy > -50) {
      speed = falling;
      landed = part;
    }
    if (vy < -200) previous.set(part, vy);
    else previous.delete(part);
  }
  for (const part of m.parts?.items ?? []) check(part, part.velocity[1]);
  for (const curl of m.waste ?? []) check(curl, curl.vy);
  if (!landed) return;
  const strength = Math.min(1, speed / 1400);
  const material = landed.stock?.spec.material;
  const metal = material === 'Aluminium' || material === 'Brass' || material === 'Copper';
  if (landed.kind === 'purge') mix.hit('curl', 2570, .18 * strength, .035, .1);
  else if (metal) mix.hit('drop', material === 'Brass' ? 1430 : 1810, .76 * strength, .14, .56);
  else mix.hit('drop', 730, .64 * strength, .078, .16);
}
