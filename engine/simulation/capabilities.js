// @ts-check
// Capabilities describe operator-facing features. Physical behaviour remains
// in the model. A command's reason is empty whenever it can run.
/**
 * @typedef {import('./contracts.js').Capabilities<import('./contracts.js').MachiningModel>} CuttingCapabilities
 * @param {Pick<CuttingCapabilities, 'sound' | 'views' | 'configuration' | 'fileFormats'>} options
 * @returns {CuttingCapabilities}
 */
export function machining({ sound, views, configuration, fileFormats = [] }) {
  return {
    sound, workView: 'Cut view', views, configuration, fileFormats,
    bench: true, undo: true, speeds: [1, 2, 5, 10, 20], speedField: 'playback',
    resetHint: 'Stop the spindle and feed, reset controls and keep the cuts.',
    material: {
      hint: 'Replace the mounted blank and leave loose parts on the bench.',
      reason: m => !m.stock ? 'Load a blank first' : m.job ? 'Stop the program first' : '',
      reset: m => m.resetStock(),
    },
  };
}

/** @param {unknown} value */
const label = value => typeof value === 'string' && !!value.trim();
/** @param {unknown} value */
const optionalFunction = value => value === undefined || typeof value === 'function';

/** @param {{asset?: string, capabilities?: import('./contracts.js').Capabilities}} spec */
export function checkCapabilities(spec) {
  const c = spec.capabilities;
  if (c === undefined) return;
  const prefix = spec.asset + ': ';
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw Error(prefix + 'invalid capabilities');
  const { speeds, speedField, material, configuration, views = [] } = c;
  if ((speeds !== undefined || speedField !== undefined) && (!label(speedField) ||
      !Array.isArray(speeds) || speeds[0] !== 1 ||
      speeds.some((v, i) => !Number.isFinite(v) || (i > 0 && v <= speeds[i - 1])))) {
    throw Error(prefix + 'time-lapse requires a speed field and increasing speeds from 1×');
  }
  if (material !== undefined && (!label(material?.hint) ||
      typeof material.reason !== 'function' || typeof material.reset !== 'function')) {
    throw Error(prefix + 'material reset requires a hint, a command and an availability check');
  }
  if (configuration !== undefined && (!label(configuration?.label) || typeof configuration.active !== 'function' ||
      typeof configuration.toggle !== 'function' || !optionalFunction(configuration.reason))) {
    throw Error(prefix + 'invalid configuration switch');
  }
  if (!Array.isArray(views)) throw Error(prefix + 'views must be an array');
  const names = new Set([c.workView, c.bench ? 'Bench' : undefined]);
  if (c.workView !== undefined && (!label(c.workView) || c.bench && c.workView === 'Bench')) {
    throw Error(prefix + 'invalid workView');
  }
  for (const view of views) {
    const item = typeof view === 'string' ? { name: view } : view;
    if (!label(item?.name) || names.has(item.name) || !optionalFunction(item.when) ||
        (item.exit !== undefined && !label(item.exit)) ||
        (item.movesHardware !== undefined && typeof item.movesHardware !== 'boolean')) {
      throw Error(prefix + 'invalid or duplicate camera preset ' + item?.name);
    }
    names.add(item.name);
  }
  if (c.sound !== undefined && !['lathe', 'mill', 'laser', 'printer', 'pnp'].includes(c.sound)) {
    throw Error(prefix + 'unknown sound profile ' + c.sound);
  }
  if (c.fileFormats !== undefined && (!Array.isArray(c.fileFormats) || !c.fileFormats.every(label))) {
    throw Error(prefix + 'fileFormats must be an array of names');
  }
  if (!optionalFunction(c.resetReason) || (c.resetHint !== undefined && !label(c.resetHint))) {
    throw Error(prefix + 'invalid reset controls');
  }
  for (const [key, value] of Object.entries({ bench: c.bench, undo: c.undo, keypad: c.keypad, extruder: c.extruder })) {
    if (value !== undefined && typeof value !== 'boolean') throw Error(prefix + key + ' must be boolean');
  }
}
