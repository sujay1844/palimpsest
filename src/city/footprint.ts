/** Radius in metres that a population fills; big cities are packed more tightly than villages. */
export const radiusFor = (population: number) => Math.sqrt(population / (0.0075 + 0.0036 * Math.log10(Math.max(10, population))) / Math.PI);

/** Radius in metres of the ploughed land around a town. Beyond a point, grain comes in by road and ship instead. */
export const fieldsFor = (population: number) => (population > 0 ? radiusFor(population) + 5200 * (1 - Math.exp(-Math.sqrt(population) / 95)) : 0);
