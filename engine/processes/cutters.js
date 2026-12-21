export const flat = () => 0;
export const round = (d, radius) => radius - Math.sqrt(Math.max(0, radius ** 2 - d ** 2));
export const tool = (name, shape, radius, profile) => ({ name, shape, radius, profile });
