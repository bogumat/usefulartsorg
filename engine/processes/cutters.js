export const flat = () => 0;
export const round = (d, radius) => radius - Math.sqrt(Math.max(0, radius ** 2 - d ** 2));
export const tool = (name, shape, radius, profile) => ({ name, shape, radius, profile });
// The rendered flutes and the audible tooth passage use the same geometry.
export const toothCount = tool => tool.shape === 'flat' && tool.radius >= 2 ? 4 : 2;
