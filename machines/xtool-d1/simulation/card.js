import { ExtrudeGeometry, Shape } from '../../../engine/rendering/three.js';
import { batch, box, group, mesh, metal } from '../../../engine/rendering/tooling.js';

// The right side of the controller faces +X. Keep the slot below the USB-B
// socket, clear of the power rocker and the ends of the cross shaft.
export function bindCard(root, machine, control) {
  const socket = group(root, 'TFSlot', 300, 56, 250);
  const card = group(root, 'MicroSD');
  const black = metal(0x15171a, .12, .56), ink = metal(0xffffff, .06, .49);
  const red = metal(0xf13e20, .14, .43), gold = metal(0xeab75c, .77);
  box(socket, metal(0xaeb4bc), .4, 0, 0, 1, 3.6, 14, .35);
  box(socket, black, .92, 0, 0, .18, 1.8, 12, .07);
  // TF marking on the side panel, read from the right.
  box(socket, ink, .11, 5.7, 1.6, .14, .5, 2.7);
  box(socket, ink, .11, 4, 1.6, .14, 3, .53);
  box(socket, ink, .11, 4.2, -.55, .14, 3.5, .53);
  for (const y of [5.7, 4.2]) box(socket, ink, .11, y, -1.8, .14, .5, 2);
  batch(socket);

  // 15 × 11 mm card. Contacts enter first, with the red grip exposed.
  const outline = new Shape();
  outline.moveTo(-7.5, -5.5);
  for (const [x, y] of [[7.5,-5.5], [7.5,5.5], [3,5.5], [3,4.7], [2,4.7],
    [2,5.5], [.3,5.5], [-.8,4.4], [-6.2,4.4], [-7.5,3.1]]) outline.lineTo(x,y);
  outline.closePath();
  const body = new ExtrudeGeometry(outline, { depth: .86, bevelSize: .055, bevelThickness: .055, bevelSegments: 1 });
  mesh(card, black, body.rotateX(-Math.PI / 2), 0, -.43, 0);
  for (let i = 0; i < 8; i++) box(card, gold, -4.8, -.49, 4.55 - 1.1*i, 3.9, .04, .76);
  box(card, red, 5.35, .5, 0, 4.15, .09, 10.85);
  box(card, red, 7.1, .55, 0, .68, .38, 10.45, .15);
  for (const side of [-1,1]) box(card, ink, 5, .57, side * .75, .5, .06, 2.15).rotation.y = side * .61;
  batch(card);
  for (const part of [card, socket]) {
    for (const child of part.children) child.castShadow = child.receiveShadow = true;
    // Enlarge just the pick area on layer 1. Keep the silhouette to scale.
    box(part, black, 0, 0, 0, part === card ? 20 : 3, 12, 19).layers.set(1);
    control(part, part === card ? 'microSD card' : 'TF card slot',
      () => machine.locked ? 'Card in use' : machine.cardInserted ? 'Click to eject' : 'Click to insert',
      () => machine.toggleCard());
  }

  return rise => {
    socket.position.y = 56 + rise;
    const out = 1 - machine.cardPosition;
    // Withdraw in line with the socket before lowering onto the bench.
    const carry = Math.max(0, (out - .25) / .75);
    const t = carry * carry * (3 - 2 * carry);
    card.position.set(298 + 14 * Math.min(1, out * 4) + 26 * t,
      socket.position.y * (1 - t) + .51 * t + 10 * Math.sin(Math.PI * t), 250 + 39 * t);
    card.rotation.y = -.34 * t;
  };
}
