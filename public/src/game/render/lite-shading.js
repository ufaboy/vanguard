/**
 * Lite shading switch for the Low graphics preset. The decorative world-space finishes (ground,
 * brick, landmark and prop grain) compute several 3D value-noise octaves per pixel; on tablet and
 * other low-end GPUs that per-pixel ALU work is a large share of the frame. With lite shading on,
 * those finishes compile with their noise replaced by its mean (0.5): average tone and roughness
 * stay the same, only the fine grain disappears.
 *
 * Finishes read the flag in `onBeforeCompile` and include `liteShadingKey()` in their program
 * cache key; the engine marks scene materials `needsUpdate` when the flag changes.
 */

let liteShading = false;

export function isLiteShading() {
  return liteShading;
}

/** Returns true when the flag changed, so the caller can recompile materials. */
export function setLiteShading(enabled) {
  const next = Boolean(enabled);
  if (next === liteShading) return false;
  liteShading = next;
  return true;
}

export function liteShadingKey() {
  return liteShading ? 'lite' : 'full';
}
