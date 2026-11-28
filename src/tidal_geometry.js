/**
 * Dimensionless geometry helpers for the artist tidal-inflation scene.
 * These are visualization conventions, not a Roche-potential solver.
 */
export function tidalSurfaceFactor(mu, amplitude = 0.115) {
  const x = Math.max(-1, Math.min(1, mu));
  return 1 + amplitude * (1.5 * x * x - 0.5);
}

export function buildRocheLobeContour({
  center, bh, radius, points = 240, l1Factor = 1.115,
  cuspFactor = 0.76, asymmetry = 0.14, cuspTaper = 0.10,
  yOffset = 0.045,
}) {
  if (!Array.isArray(center) || center.length !== 3 || !Array.isArray(bh) || bh.length !== 3) {
    throw new TypeError('center and bh must be three-element arrays');
  }
  if (!(radius > 0) || !(points >= 24) || !(cuspFactor > 0 && cuspFactor < 1)) {
    throw new RangeError('invalid radius, point count, or cusp factor');
  }
  const dx = bh[0] - center[0], dz = bh[2] - center[2];
  const norm = Math.hypot(dx, dz);
  if (!(norm > 0)) throw new RangeError('star and SMBH must have distinct projected positions');
  const direction = [dx / norm, 0, dz / norm];
  const surfaceRadius = radius * l1Factor;
  const lobeScale = surfaceRadius / cuspFactor;
  const contour = [];
  for (let i = 0; i <= points; i++) {
    const a = (i / points) * Math.PI * 2;
    const mu = Math.cos(a);
    const r = lobeScale * (1 - asymmetry * mu - cuspTaper * Math.pow(Math.max(mu, 0), 8));
    contour.push([
      center[0] + direction[0] * r * Math.cos(a) - direction[2] * r * Math.sin(a),
      center[1] + yOffset,
      center[2] + direction[2] * r * Math.cos(a) + direction[0] * r * Math.sin(a),
    ]);
  }
  const l1 = [center[0] + direction[0] * surfaceRadius, center[1] + 0.08, center[2] + direction[2] * surfaceRadius];
  return { direction, l1, lobeScale, surfaceRadius, contour };
}

export function keplerOmega(radius, normalization = 1) {
  if (!(radius > 0)) throw new RangeError('radius must be positive');
  return normalization * Math.pow(radius, -1.5);
}
