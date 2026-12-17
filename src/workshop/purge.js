// World coordinates in mm. The waste falls through the open throat onto
// the 45° deflector, then travels freely beyond the rear panel.
export const purge = { x: -75, z: -136, tip: 316, radius: 5, duration: 4, wipe: 0.6 };

export function releaseWaste(slot, index) {
  return {
    slot,
    x: purge.x,
    y: purge.tip - 6,
    z: purge.z,
    vx: 34 + 24 * Math.sin(index * 2.4),
    vy: 0,
    vz: -12,
    spin: 0,
    resting: false,
  };
}

export function fall(p, seconds) {
  const r = purge.radius;
  // Short substeps avoid tunnelling at high time scales. Resolve normal
  // velocity and damp tangential motion on contact with the ramp or bench.
  while (seconds > 1e-10 && !p.resting) {
    const dt = Math.min(1 / 480, seconds);
    seconds -= dt;
    p.vy -= 9810 * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    p.spin += (Math.hypot(p.vy, p.vz) * dt) / (r * 3);
    const inside = p.z >= -193 && p.z <= -119;
    if (inside) {
      if (p.x < -89 + r || p.x > -46 - r) {
        p.x = Math.max(-89 + r, Math.min(-46 - r, p.x));
        p.vx *= -0.22;
      }
      const penetration = 336 + p.z + Math.SQRT2 * r - p.y;
      if (penetration > 0) {
        p.y += penetration / 2;
        p.z -= penetration / 2;
        const normal = Math.min(0, (p.vy - p.vz) / 2);
        p.vy -= 1.08 * normal;
        p.vz += 1.08 * normal;
        const friction = Math.exp(-dt * 5);
        p.vz *= friction;
        p.vy *= friction;
      }
    }
    if (p.y < r) {
      p.y = r;
      p.vy = -p.vy * 0.2;
      p.vz *= 0.54;
      p.vx *= 0.54;
      p.resting = p.vy < 22;
    }
  }
}
