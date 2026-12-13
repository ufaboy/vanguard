/**
 * Switchable contract rail (scenario API `rail.track()`): a looping track built from route legs,
 * where junction i can divert onto branch i instead of the main leg.
 */
import { GRID_SIZE, TILE_SIZE } from '../levels.js';

// All routes share the same origin. Replace only the track ahead of the
// locomotive, so the offsets of cars already on the previous leg stay valid.
export function buildContractTrack(layout, choices) {
  const points = [];
  const junctions = [];
  const cellSet = new Set();
  let totalLength = 0;
  function append(row, col) {
    const x = (col + 0.5 - GRID_SIZE / 2) * TILE_SIZE;
    const z = (row + 0.5 - GRID_SIZE / 2) * TILE_SIZE;
    const prev = points.at(-1);
    if (prev) {
      const length = Math.hypot(x - prev.x, z - prev.z);
      if (!length) return;
      totalLength += length;
    }
    points.push({ x, z, cumDist: totalLength });
    if (Number.isInteger(row) && Number.isInteger(col)) cellSet.add([row, col].join(','));
  }

  // Each leg starts and ends on a tangent. Match the editor's 3x3 rail arcs.
  for (const [i, main] of layout.routes.entries()) {
    if (i) junctions.push(totalLength);
    const leg = choices[i - 1] ? layout.branches[i - 1] : main;
    for (const [j, [r, c]] of leg.entries()) {
      const before = leg[j - 1];
      const after = leg[j + 1];
      const bend = before && after && before[0] !== after[0] && before[1] !== after[1];
      if (before) {
        const dr = Math.sign(r - before[0]);
        const dc = Math.sign(c - before[1]);
        const length = Math.abs(r - before[0]) + Math.abs(c - before[1]);
        for (let d = j > 1 ? 2 : 0; d < length - (bend ? 2 : 0); d++) {
          cellSet.add([before[0] + dr * d, before[1] + dc * d].join(','));
        }
      }
      if (!bend) {
        append(r, c);
        continue;
      }
      // The three inner tiles use a staircase footprint, independent of arc sampling.
      const dr = Math.sign(before[0] - r);
      const dc = Math.sign(before[1] - c);
      const er = Math.sign(after[0] - r);
      const ec = Math.sign(after[1] - c);
      cellSet.add([r + dr, c + dc].join(','));
      cellSet.add([r + dr + er, c + dc + ec].join(','));
      cellSet.add([r + er, c + ec].join(','));
      for (let step = 0; step <= 8; step++) {
        const t = step / 8;
        const u = 2 * (1 - t) ** 2;
        const v = 2 * t ** 2;
        append(r + dr * u + er * v, c + dc * u + ec * v);
      }
    }
  }
  return { mode: 'loop', points, cellSet, junctions, totalLength };
}
