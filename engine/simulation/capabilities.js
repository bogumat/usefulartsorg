// Capabilities describe operator-facing features. Physical behaviour remains
// in the model. A command's reason is empty whenever it can run.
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

export function checkCapabilities(spec) {
  const c = spec.capabilities;
  if (!c) return;
  const { speeds, speedField, material } = c;
  if (speeds && (!speedField || speeds[0] !== 1 ||
      speeds.some((v, i) => !Number.isFinite(v) || (i > 0 && v <= speeds[i - 1])))) {
    throw Error(spec.asset + ': time-lapse requires a speed field and increasing speeds from 1×');
  }
  if (material && (typeof material.reason !== 'function' || typeof material.reset !== 'function')) {
    throw Error(spec.asset + ': material reset requires a command and availability check');
  }
  if (c.configuration && (!c.configuration.label || typeof c.configuration.active !== 'function' || typeof c.configuration.toggle !== 'function')) {
    throw Error(spec.asset + ': invalid configuration switch');
  }
}
