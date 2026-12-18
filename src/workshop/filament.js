export const minExtrusionTemp = 170;
export const feedStep = 10; // mm of 1.75 mm stock per manual E jog

// Simulator presets. A silk strand carries all four colours side by side.
export const filamentTypes = {
  pla:  { name: 'PLA', lcd: 'PLA', hotend: 220, bed: 55, roughness: 0.43, metalness: 0 },
  petg: { name: 'PETG', lcd: 'PETG', hotend: 250, bed: 75, roughness: 0.24, metalness: 0 },
  abs:  { name: 'ABS', lcd: 'ABS', hotend: 260, bed: 90, roughness: .47, metalness: 0 },
  asa:  { name: 'ASA', lcd: 'ASA', hotend: 260, bed: 90, roughness: .5, metalness: 0 },
  tpu:  { name: 'TPU', lcd: 'TPU', hotend: 230, bed: 40, roughness: .55, metalness: 0 },
  pva:  { name: 'PVA', lcd: 'PVA', hotend: 220, bed: 55, roughness: .45, metalness: 0 },
  silk: { name: 'Multi-colour silk', lcd: 'Silk PLA', hotend: 225, bed: 55, roughness: 0.26, metalness: 0.46 },
};

export function hexColour(value) {
  if (typeof value !== 'string') return null;
  const hex = value.trim().replace(/^#/, '');
  if (!/^(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) return null;
  return '#' + (hex.length === 3 ? hex.replace(/./g, '$&$&') : hex).toLowerCase();
}

export function validFilament(f) {
  return !!f && typeof f.material === 'string' && Object.hasOwn(filamentTypes, f.material) &&
    Array.isArray(f.colours) && f.colours.length === 4 &&
    f.colours.every(c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c));
}

export function defaultFilaments(spec) {
  return [...spec.ams.slots, spec.external].map(({ colour }) => ({
    material: 'pla', colours: [colour, '#ffb52e', '#04baae', '#a445f6'],
  }));
}

export function filamentLabel(filament) {
  const { material, colours } = filament;
  return material === 'silk' ? filamentTypes.silk.name : (filament.label || filamentTypes[material].name) + ' · ' + colours[0].toUpperCase();
}
