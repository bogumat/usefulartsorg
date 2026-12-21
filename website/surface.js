// A single seamless tile of shallow, overlapping scraper cuts per page load.
const tile = document.createElement('canvas');
const size = 720;
const ratio = Math.min(2, Math.ceil(window.devicePixelRatio || 1));
tile.width = tile.height = size * ratio;
const ctx = tile.getContext('2d');
ctx.scale(ratio, ratio);

const random = (low, high) => low + (high - low) * Math.random();

// Reuse one scraper profile, varying the pressure and angle of every pass.
const cut = new Path2D();
cut.moveTo(-.5, 0);
cut.quadraticCurveTo(.02, 1.85, .5, 0);
const lip = new Path2D(cut);
lip.quadraticCurveTo(.04, 2.3, -.5, 0);
cut.quadraticCurveTo(.08, .64, -.5, 0);

const shade = ctx.createLinearGradient(0, .1, 0, .93);
shade.addColorStop(0, 'rgba(58, 46, 27, 0)');
shade.addColorStop(.65, 'rgba(58, 46, 27, .023)');
shade.addColorStop(1, 'rgba(58, 46, 27, .052)');

function scrape(x, y, angle, width, depth, light) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(width, depth);

  ctx.globalAlpha = light;
  ctx.fillStyle = shade;
  ctx.fill(cut);
  ctx.fillStyle = 'rgba(255, 207, 154, .044)';
  ctx.fill(lip);
  ctx.restore();
}

// A little wander in each row keeps the spacing hand-made. Repeat only the
// strokes that cross an edge, with identical geometry on the opposite edge.
for (let row = 0; row < 72; row++) {
  const phase = random(0, Math.PI * 2);
  const slope = random(-.25, .25);
  for (let col = 0; col < 36; col++) {
    const x = (col * 20 + (row % 2) * 10 + random(-4, 4) + size) % size;
    const wave = Math.sin(x * 4 * Math.PI / size + phase);
    const y = (row * 10 + 3 * wave + random(-2, 2) + size) % size;
    const angle = slope + .18 * wave + random(-.17, .17);
    const width = random(15, 26);
    const depth = random(4, 8);
    const light = random(.28, 1);
    const xs = [x], ys = [y];
    if (x < 20 || x > size - 20) xs.push(x < 20 ? x + size : x - size);
    if (y < 20 || y > size - 20) ys.push(y < 20 ? y + size : y - size);
    for (const u of xs) for (const v of ys) scrape(u, v, angle, width, depth, light);
  }
}

tile.toBlob(blob => {
  if (!blob) return;
  document.documentElement.style.setProperty('--scrapes', 'url(' + URL.createObjectURL(blob) + ')');
  document.documentElement.style.setProperty('--tile-size', size + 'px');
});
