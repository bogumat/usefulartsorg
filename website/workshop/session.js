import { Machine } from '../../engine/mechanics/machine.js';
import { materials } from '../../engine/materials/materials.js';

// Per-tab snapshots. Store the sampled surface, not a replay of frame-dependent
// pointer events. Keep the most recent undo across navigation to bound storage.
const key = id => 'usefularts:shop:v1:' + id;
const mapParts = (parts, read) => Object.fromEntries(Object.entries(parts).map(([id, part]) => [id, read(part)]));

function encodeField(field) {
  const bytes = new Uint8Array(field.buffer, field.byteOffset, field.byteLength);
  if (bytes.toBase64) return bytes.toBase64();
  let binary = '';
  for (let i = 0; i < bytes.length; i += 16384) binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return btoa(binary);
}

function encode({ field, back, volume, bore, backBore, flipped, parted, released }) {
  return { data: encodeField(field), back: back && encodeField(back), volume, bore, backBore, flipped, parted, released };
}

function decodeField(data, length) {
  if (Uint8Array.fromBase64) {
    const bytes = Uint8Array.fromBase64(data);
    if (bytes.byteLength !== length * 4) throw Error('Incompatible stock');
    return new Float32Array(bytes.buffer, bytes.byteOffset, length);
  }
  const binary = atob(data);
  if (binary.length !== length * 4) throw Error('Incompatible stock');
  const field = new Float32Array(length);
  const bytes = new Uint8Array(field.buffer);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return field;
}

function decode({ data, back, volume, bore, backBore, flipped, parted, released }, length) {
  if (!Number.isFinite(volume)) throw Error('Incompatible volume');
  return { field: decodeField(data, length), back: back && decodeField(back, length),
    volume, bore, backBore, flipped: !!flipped, parted: !!parted, released };
}

export function clearSession(id) {
  try { sessionStorage.removeItem(key(id)); } catch {}
}

export function saveSession(id, model) {
  if (model.spec.Model) {
    try { sessionStorage.setItem(key(id), JSON.stringify(model.snapshot())); } catch {}
    return;
  }
  const { stock, gauge } = model;
  const snapshot = {
    blank: model.blank, loaded: !!stock, tool: model.tool?.name ?? null, cnc: model.cnc,
    cabinet: model.cabinet, playback: model.playback,
    removableCutter: model.initialTool === null,
    gauge: gauge?.active ? [gauge.station, gauge.height, gauge.collar, gauge.reference, gauge.returnHeight] : null,
    axes: mapParts(model.axes, axis => [axis.position, axis.datum * axis.quantum]),
    motors: mapParts(model.motors, motor => motor.target),
    slides: mapParts(model.slides, slide => [slide.position, slide.released, slide.tool?.id, slide.bit?.id]),
    fixture: model.fixture.target, panels: mapParts(model.panels, panel => panel.target),
    setup: model.setup && { x: model.setup.x, z: model.setup.z, studs: model.setup.clamps.map(c => c.x) },
    surface: stock?.volume || stock?.flipped ? encode(stock) : null,
    undo: stock?.history.length ? encode(stock.history.at(-1)) : null,
    nextId: model.parts.nextId,
    parts: model.parts.items.map(({ id, stock, position, rotation, velocity, spin }) => ({
      id, position, rotation, velocity, spin, spec: stock.spec, nx: stock.nx, nz: stock.nz, shape: encode(stock),
    })),
  };
  try {
    sessionStorage.setItem(key(id), JSON.stringify(snapshot));
  } catch {
    // If accumulated pieces fill the tab's quota, prioritise the work in the machine.
    try {
      snapshot.parts = [];
      sessionStorage.setItem(key(id), JSON.stringify(snapshot));
    } catch {}
  }
}

export function restoreSession(id, spec) {
  if (spec.Model) {
    const model = new spec.Model(spec);
    try { model.restore(JSON.parse(sessionStorage.getItem(key(id)))); }
    catch { return new spec.Model(spec); }
    return model;
  }
  const model = new Machine(spec);
  try {
    const saved = JSON.parse(sessionStorage.getItem(key(id)));
    if (!saved || !Object.hasOwn(materials, saved.blank.material)) return model;
    model.setCnc(!!saved.cnc);
    if (spec.capabilities?.speeds?.includes(saved.playback)) model.playback = saved.playback;
    if (spec.enclosure) model.cabinet = saved.cabinet !== false;
    model.load(saved.blank);
    if (!saved.loaded) model.load(null);
    if (saved.surface) {
      const stock = model.stock;
      Object.assign(stock, decode(saved.surface, stock.field.length));
      if (saved.parted) stock.parted = true; // Older sessions stored this separately.
    }
    if (saved.undo && model.stock) model.stock.history.push(decode(saved.undo, model.stock.field.length));
    if (model.gauge && saved.gauge?.length >= 4 && saved.gauge.slice(0, 4).every(Number.isFinite)) {
      const [station, height, collar, reference, returnHeight] = saved.gauge;
      model.gauge.deploy(model.stock);
      model.gauge.move(model.stock, station, height);
      model.gauge.setCollar(collar);
      model.gauge.reference = reference;
      if (Number.isFinite(returnHeight)) model.gauge.returnHeight = returnHeight;
    }
    // Earlier mill sessions always included the pre-fitted 6 mm cutter.
    const implicit = model.initialTool === null && !saved.removableCutter &&
      saved.tool === model.process.tools[0].name && !saved.surface;
    if (!implicit) model.tool = model.process.tools.find(tool => tool.name === saved.tool) ?? model.initialTool;
    for (const [id, axis] of Object.entries(model.axes)) {
      const [position, datum] = saved.axes[id];
      axis.moveTo(datum, 1);
      axis.zero();
      axis.moveTo(position, 1);
    }
    for (const [id, motor] of Object.entries(model.motors)) motor.setSpeed(saved.motors[id]);
    for (const [id, slide] of Object.entries(model.slides)) {
      if (!saved.slides?.[id]) continue;
      const [position, released, toolId, bitId] = saved.slides[id];
      const tool = slide.spec.socket?.tools.find(t => t.id === toolId);
      // Position the slide at retracted Q, then re-enter an existing bore.
      const feed = tool && model.axes[slide.spec.socket.feed];
      const extension = feed?.position;
      if (feed) feed.moveTo(0);
      slide.clamp.set(1);
      slide.moveTo(position, model.position, model.workpiece);
      // Early snapshots stored only a boolean for the original Ø3 drill.
      const bit = bitId === true ? tool?.bit : tool?.bits?.find(b => b.id === bitId);
      if (tool) model.fitAttachment(slide, tool, bit);
      if (feed) model.move(slide.spec.socket.feed, extension);
      slide.clamp.set(released ? 1 : 0);
    }
    for (const [id, panel] of Object.entries(model.panels)) panel.set(saved.panels[id]);
    model.fixture.set(saved.fixture);
    if (saved.setup && model.setup) {
      const { x, z, studs } = saved.setup;
      model.setup.move(x, z);
      model.setup.clamps.forEach((stud, i) => model.setup.moveClamp(stud, studs[i]));
      if (model.secured) model.setup.seat();
    }
    model.clearToolOverlap();
    model.parts.nextId = saved.nextId ?? 1;
    for (const { id, spec, nx, nz, shape, position, rotation, velocity, spin } of saved.parts ?? []) {
      const piece = new model.process.stock(spec, nx, nz);
      Object.assign(piece, decode(shape, piece.field.length));
      model.parts.add({ id, stock: piece, position, rotation, velocity, spin });
    }
    return model;
  } catch {
    return new Machine(spec);
  }
}
