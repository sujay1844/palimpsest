/** A small planet: about a sixth of Earth's radius, so continents stay walkable and grid cells stay fine. */
export const RADIUS_KM = 1000;
export const FINE_LEVEL = 7;
export const COARSE_LEVEL = 6;
export const CELL_KM2 = (4 * Math.PI * RADIUS_KM ** 2) / (10 * 4 ** FINE_LEVEL + 2);
/** Typical distance between neighbouring cells. */
export const CELL_KM = Math.sqrt((2 * CELL_KM2) / Math.sqrt(3));
