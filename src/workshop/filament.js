// Simulator presets. A silk strand carries all four colours side by side.
export const filamentTypes = {
  pla:  { name: 'PLA', lcd: 'PLA', hotend: 220, bed: 55, roughness: 0.43, metalness: 0 },
  petg: { name: 'PETG', lcd: 'PETG', hotend: 250, bed: 75, roughness: 0.24, metalness: 0 },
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
  return material === 'silk' ? filamentTypes.silk.name : filamentTypes[material].name + ' · ' + colours[0].toUpperCase();
}
