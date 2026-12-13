/** Neighbour bits of `roofMask`, clockwise from north. Offsets are `[dRow, dCol]`. */
export const ROOF_NEIGHBOURS = Object.freeze([
  [-1, 0], // N
  [-1, 1], // NE
  [0, 1], // E
  [1, 1], // SE
  [1, 0], // S
  [1, -1], // SW
  [0, -1], // W
  [-1, -1], // NW
]);

/**
 * Describes a building cell's roof from its neighbours.
 * @param {(row: number, col: number) => boolean} isSame true when the cell belongs to the same building type
 * @returns {{ roofMask: number, chimney: number }} `chimney` is 0 (none) or 1..4 (quadrant)
 */
export function describeRoofCell(isSame, r, c) {
  let roofMask = 0;
  ROOF_NEIGHBOURS.forEach(([dr, dc], bit) => {
    if (isSame(r + dr, c + dc)) roofMask |= 1 << bit;
  });
  const hash = (Math.imul(r + 11, 73856093) ^ Math.imul(c + 7, 19349663)) >>> 0;
  return { roofMask, chimney: hash % 3 === 0 ? 1 + ((hash >>> 3) % 4) : 0 };
}
