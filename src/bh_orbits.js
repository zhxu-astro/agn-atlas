// Schwarzschild null trajectories in units r_s = 2GM/c^2 = 1.
// phi = 0 is the incoming observer-at-infinity radial axis. In the ray plane,
// n(phi) = observerDir*cos(phi) + impactDir*sin(phi), with orthogonal unit dirs.
// A disk-plane intersection obeys dot(diskNormal,n(phi)) = 0; candidates differ
// by pi. They all refer to the same physical disk, including higher-order images.
export const SCHWARZSCHILD_CRITICAL_IMPACT = 1.5 * Math.sqrt(3);
const TAU = Math.PI * 2;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

function rk4(u, v, h) {
  const a1 = 1.5 * u * u - u;
  const u2 = u + v * h * .5, v2 = v + a1 * h * .5;
  const a2 = 1.5 * u2 * u2 - u2;
  const u3 = u + v2 * h * .5, v3 = v + a2 * h * .5;
  const a3 = 1.5 * u3 * u3 - u3;
  const u4 = u + v3 * h, v4 = v + a3 * h;
  const a4 = 1.5 * u4 * u4 - u4;
  return [u + h / 6 * (v + 2 * v2 + 2 * v3 + v4), v + h / 6 * (a1 + 2 * a2 + 2 * a3 + a4)];
}

// Reintegrate a fraction of one short RK step to locate an event, rather than
// linearly interpolating through a turning point or through the horizon.
function locateEvent(u, v, h, component, target, increasing) {
  let lo = 0, hi = h;
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) * .5, state = rk4(u, v, mid);
    if ((state[component] < target) === increasing) lo = mid; else hi = mid;
  }
  const step = (lo + hi) * .5;
  return { step, state: rk4(u, v, step) };
}

/**
 * Integrate u''+u=1.5u^2 with u(0)=0, u'(0)=1/b. The invariant is
 * (u')^2 + u^2 - u^3 = 1/b^2. Stops at r=1, return to infinity, or phiMax.
 * `truncated` includes near-critical trajectories whose end lies beyond phiMax.
 */
export function traceSchwarzschildOrbit(impact, { phiMax = 2 * TAU, samples = 1024, maxStep = .003 } = {}) {
  if (!(Number.isFinite(impact) && impact > 0)) throw new RangeError('impact must be finite and greater than zero.');
  if (!(Number.isFinite(phiMax) && phiMax > 0) || !(Number.isFinite(maxStep) && maxStep > 0)) throw new RangeError('phiMax and maxStep must be positive and finite.');
  if (!Number.isFinite(samples)) throw new RangeError('samples must be finite.');
  samples = Math.max(2, Math.min(262144, Math.floor(samples)));
  const values = new Float64Array(samples);
  let phi = 0, u = 0, v = 1 / impact, end = phiMax, outcome = 'truncated';
  let turningPoint = null, maxRelativeEnergyError = 0, steps = 0, stopped = false;
  for (let j = 1; j < samples; j++) {
    const target = phiMax * j / (samples - 1);
    while (!stopped && phi < target - 1e-13) {
      // Limit change in u for very small impacts; fixed phi steps alone would
      // leap over the horizon when u'(0)=1/b is large.
      const h = Math.min(maxStep, target - phi, .025 / Math.max(1, Math.abs(v)));
      const next = rk4(u, v, h);
      if (!Number.isFinite(next[0]) || !Number.isFinite(next[1])) throw new Error('Nonfinite Schwarzschild trajectory.');
      if (!turningPoint && v > 0 && next[1] <= 0) {
        const event = locateEvent(u, v, h, 1, 0, false);
        turningPoint = { phi: phi + event.step, u: event.state[0], radius: 1 / event.state[0] };
      }
      let advance = h, state = next;
      if (next[0] >= 1) {
        const event = locateEvent(u, v, h, 0, 1, true);
        advance = event.step; state = [1, event.state[1]]; outcome = 'captured'; stopped = true;
      } else if (next[0] <= 0 && next[1] < 0) {
        const event = locateEvent(u, v, h, 0, 0, false);
        advance = event.step; state = [0, event.state[1]]; outcome = 'escaped'; stopped = true;
      }
      phi += advance; u = state[0]; v = state[1]; steps++;
      const energy = (v * v + u * u - u * u * u) * impact * impact;
      maxRelativeEnergyError = Math.max(maxRelativeEnergyError, Math.abs(energy - 1));
      if (stopped) end = phi;
    }
    values[j] = clamp(u, 0, 1);
  }
  return { impact, phiMax, samples, u: values, phiEnd: end, outcome, turningPoint,
    deflection: outcome === 'escaped' ? end - Math.PI : null,
    maxRelativeEnergyError, steps };
}

function write16(array, offset, value) {
  const encoded = Math.round(clamp(value, 0, 1) * 65535);
  array[offset] = encoded >>> 8; array[offset + 1] = encoded & 255;
}
const read16 = (array, offset) => (array[offset] * 256 + array[offset + 1]) / 65535;

/**
 * RGBA8 LUT, x=nonuniform impact, y=uniform phi. RG stores u16=1/r; BA stores
 * phiEnd16/phiMax (constant down each impact column). Decoding is linear:
 * dot(sample.rg,vec2(256,1))/257, so ordinary RGBA8 bilinear filtering is valid.
 * No float-texture filtering extension, texture color conversion or mipmaps.
 */
export function createSchwarzschildOrbitLUT({ impactSamples = 1024, phiSamples = 1024,
  impactMin = .02, impactMax = 40, impactScale = .00035, phiMax = 2 * TAU, maxStep = .003 } = {}) {
  if (!Number.isFinite(impactSamples) || !Number.isFinite(phiSamples)) throw new RangeError('LUT dimensions must be finite.');
  impactSamples = Math.max(16, Math.min(4096, Math.floor(impactSamples))); phiSamples = Math.max(16, Math.min(4096, Math.floor(phiSamples)));
  if (!(impactMin > 0 && impactMin < SCHWARZSCHILD_CRITICAL_IMPACT && impactMax > SCHWARZSCHILD_CRITICAL_IMPACT && Number.isFinite(impactMax))) {
    throw new RangeError('Impact range must be positive and bracket the critical impact.');
  }
  if (!(impactScale > 0 && Number.isFinite(impactScale))) throw new RangeError('impactScale must be positive and finite.');
  const bCritical = SCHWARZSCHILD_CRITICAL_IMPACT;
  const qMin = Math.asinh((impactMin - bCritical) / impactScale), qMax = Math.asinh((impactMax - bCritical) / impactScale);
  const data = new Uint8Array(impactSamples * phiSamples * 4), impactValues = new Float64Array(impactSamples);
  const phiEnds = new Float32Array(impactSamples), outcomes = new Uint8Array(impactSamples);
  let maxRelativeEnergyError = 0;
  for (let i = 0; i < impactSamples; i++) {
    const b = bCritical + impactScale * Math.sinh(qMin + (qMax - qMin) * i / (impactSamples - 1));
    impactValues[i] = b;
    const orbit = traceSchwarzschildOrbit(b, { phiMax, samples: phiSamples, maxStep });
    phiEnds[i] = orbit.phiEnd; outcomes[i] = orbit.outcome === 'captured' ? 1 : orbit.outcome === 'escaped' ? 0 : 2;
    maxRelativeEnergyError = Math.max(maxRelativeEnergyError, orbit.maxRelativeEnergyError);
    for (let j = 0; j < phiSamples; j++) {
      const offset = (j * impactSamples + i) * 4;
      write16(data, offset, orbit.u[j]); write16(data, offset + 2, orbit.phiEnd / phiMax);
    }
  }
  function impactCoordinate(b) { return (Math.asinh((b - bCritical) / impactScale) - qMin) / (qMax - qMin); }
  function sample(b, phi) {
    if (!Number.isFinite(b) || !Number.isFinite(phi) || b < impactMin || b > impactMax || phi < 0 || phi > phiMax) {
      return { u: 0, radius: Infinity, phiEnd: 0, valid: false, outcome: 'outside-table' };
    }
    const x = clamp(impactCoordinate(b), 0, 1) * (impactSamples - 1), y = phi / phiMax * (phiSamples - 1);
    const i = Math.floor(x), j = Math.floor(y), nx = Math.min(impactSamples - 1, i + 1), ny = Math.min(phiSamples - 1, j + 1);
    const a = x - i, f = y - j;
    const fetch = (ix, iy, component) => read16(data, (iy * impactSamples + ix) * 4 + component);
    const bilerp = component => (1 - f) * ((1 - a) * fetch(i, j, component) + a * fetch(nx, j, component))
      + f * ((1 - a) * fetch(i, ny, component) + a * fetch(nx, ny, component));
    const u = bilerp(0), phiEnd = bilerp(2) * phiMax;
    const index = Math.round(x), outcome = ['escaped', 'captured', 'truncated'][outcomes[index]];
    return { u, radius: u > 0 ? 1 / u : Infinity, phiEnd,
      valid: phi <= phiEnd + phiMax * 1.5 / 65535, outcome };
  }
  function makeTexture(THREE) {
    const texture = new THREE.DataTexture(data, impactSamples, phiSamples, THREE.RGBAFormat, THREE.UnsignedByteType);
    texture.minFilter = THREE.LinearFilter; texture.magFilter = THREE.LinearFilter;
    texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping; texture.generateMipmaps = false;
    texture.flipY = false; texture.unpackAlignment = 1; texture.colorSpace = THREE.NoColorSpace; texture.needsUpdate = true;
    texture.name = 'schwarzschild_null_orbit_u_phiEnd'; return texture;
  }
  function makeUniforms(THREE) {
    return { orbitTexture: { value: makeTexture(THREE) }, orbitSize: { value: new THREE.Vector2(impactSamples, phiSamples) },
      orbitImpact: { value: new THREE.Vector4(impactMin, impactMax, impactScale, bCritical) },
      orbitQ: { value: new THREE.Vector2(qMin, qMax) }, orbitPhiMax: { value: phiMax } };
  }
  return { data, width: impactSamples, height: phiSamples, impactMin, impactMax, impactScale, phiMax, bCritical, qMin, qMax,
    impactValues, phiEnds, outcomes, maxRelativeEnergyError, impactCoordinate, sample, makeTexture, makeUniforms,
    packing: 'RGBA8: RG=u16(1/r), BA=u16(phiEnd/phiMax)',
    model: 'Schwarzschild null geodesics, observer at infinity, r_s=1; finite impact and angular table extent.' };
}

// Sampling returns (u=1/r, phiEnd, validity). All lensing intersections must use
// one physical disk plane. A candidate at phi+n*pi is an image-order candidate,
// not an additional disk or an additional luminous surface.
export const SCHWARZSCHILD_ORBIT_GLSL = /* glsl */`
uniform sampler2D orbitTexture;
uniform vec2 orbitSize;
uniform vec4 orbitImpact; // min, max, asinh scale, critical impact
uniform vec2 orbitQ; // qMin, qMax
uniform float orbitPhiMax;
float bhOrbitAsinh(float x) { float a=abs(x); return sign(x)*log(a+sqrt(a*a+1.)); }
vec3 bhOrbitSample(float b, float phi) {
  float q=bhOrbitAsinh((b-orbitImpact.w)/orbitImpact.z);
  float x=clamp((q-orbitQ.x)/(orbitQ.y-orbitQ.x),0.,1.);
  float y=clamp(phi/orbitPhiMax,0.,1.);
  vec2 uv=(vec2(x,y)*(orbitSize-1.)+.5)/orbitSize;
  vec4 packedOrbit=texture2D(orbitTexture,uv);
  float u=dot(packedOrbit.rg,vec2(256.,1.))/257.;
  float endPhi=dot(packedOrbit.ba,vec2(256.,1.))/257.*orbitPhiMax;
  float valid=step(orbitImpact.x,b)*step(b,orbitImpact.y)*step(0.,phi)
    *step(phi,orbitPhiMax)*step(phi,endPhi+orbitPhiMax*1.5/65535.);
  return vec3(u,endPhi,valid);
}
`;
