import { createRunawayOverflow } from './tidal_overflow.js';
import { tidalPassage } from './tidal_orbit_lesson.js';
import { tidalSurfaceFactor } from './tidal_geometry.js';

const feature = 'component_inflated';
export const INFLATION_STEPS = [
  {
    title: 'Tidal heating at pericenter',
    text: 'On each close pass around the black hole, changing tides stretch the star. Some of that motion dissipates as heat. Warm colors trace heating. The dashed line marks the original surface.',
    labels: [feature], callouts: { [feature]: 'Initial surface' }, duration: 10.8
  },
  {
    title: 'The envelope expands faster',
    text: 'Watch the surface move beyond the dashed line. In this model, a larger star experiences stronger tidal heating, so its envelope expands faster. The core stays centered.',
    labels: [feature], callouts: { [feature]: 'Expanding envelope' }, duration: 7.2
  },
  {
    title: 'Runaway mass loss',
    text: 'Once the envelope fills its Roche lobe, gas spills through L1 on the side facing the black hole. More gas feeds the stream, which thickens as dense clumps flow outward.',
    labels: [feature], callouts: { [feature]: 'Runaway overflow · L1' }, duration: 6.2
  }
];

// Artist timing and colours illustrate the heating model and the onset of
// overflow. The fixed initial-radius outline belongs to the underlying star.
export function createInflationLesson({ THREE, star, theme }) {
  const envelope = star.getObjectByName('stellar_envelope');
  const haze = star.getObjectByName('envelope_haze');
  const core = star.getObjectByName('stellar_core');
  const coreClock = core.material.userData.stellarSurfaceUniforms?.uStellarTime;
  const originalClock = coreClock?.value;
  const outline = star.getObjectByName('initial_stellar_radius');
  const initialRadius = star.getObjectByName('compact_initial_star_ghost').geometry.parameters.radius;
  const finalRadius = star.userData.radius;
  const envelopeScale = envelope.scale.clone(), hazeScale = haze.scale.clone();
  const geometry = envelope.geometry, material = envelope.material;
  const baseColour = material.color.clone(), baseOpacity = material.opacity;
  const originalColours = geometry.getAttribute('color'), usedVertexColours = material.vertexColors;

  // Bake the illustrative heat tint into the visible surface, so a GLB
  // snapshot carries it too. The quadrupole weights both ends of the tide.
  const pos = geometry.getAttribute('position'), weights = new Float32Array(pos.count);
  const colours = new THREE.Float32BufferAttribute(new Float32Array(pos.count * 4), 4);
  const warm = new THREE.Color(theme === 'dark' ? '#efac65' : '#ba6a40');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) / finalRadius, y = pos.getY(i) / finalRadius, z = pos.getZ(i) / finalRadius;
    const folds = .5 + .5 * Math.sin(7 * y + 2 * Math.sin(4 * z + x));
    weights[i] = (.22 + .78 * x * x) * (.62 + .38 * folds);
  }
  geometry.setAttribute('color', colours);
  material.color.set(0xffffff);
  material.vertexColors = true;
  material.opacity = .70;
  material.needsUpdate = true;

  const finalStretch = tidalSurfaceFactor(1);
  const stream = createRunawayOverflow(THREE, theme === 'dark');
  stream.mesh.position.x = -finalRadius * finalStretch;
  stream.mesh.renderOrder = 3;
  star.add(stream.mesh);

  const state = {step:1, radius:initialRadius, progress:0};
  star.userData.inflationLesson = state;
  const tint = new THREE.Color(), axes = new THREE.Vector3();
  const ease = p => p * p * (3 - 2 * p);
  let index = 0, lastProgress = -1;

  function sample(elapsedSeconds = 0, atRest = false) {
    const duration = INFLATION_STEPS[index].duration;
    const time = atRest ? duration : Math.max(0, elapsedSeconds);
    const p = Math.min(1, time / duration);
    const passage = tidalPassage(index, p);
    const loss = index === 2 ? Math.max(0, (p - .18) / .82) : 0;
    const supply = loss ** 1.40 * (.72 + .28 * passage.cumulativeHeat);
    if (coreClock) coreClock.value = time;
    if (p !== lastProgress) {
      lastProgress = p;
      // Expansion accelerates during the middle shot. The last fraction takes
      // place here before the first gas appears at the fixed contact point.
      const growth = index === 0 ? 0 : index === 1 ? .91 * (.55*p + .45*passage.cumulativeHeat) ** 2 : .91 + .09 * ease(Math.min(1, p / .18));
      const heat = index === 0 ? .77 * passage.cumulativeHeat : .77 + .23 * growth;
      const bulge = .06 * (index === 0 ? passage.heating * (.30 + .70 * p) : 1) + .055 * growth;
      state.radius = THREE.MathUtils.lerp(initialRadius, finalRadius, growth);
      state.progress = p;
      const ratio = state.radius / finalRadius;
      axes.set(tidalSurfaceFactor(1, bulge), tidalSurfaceFactor(0, bulge), tidalSurfaceFactor(0, bulge)).multiplyScalar(ratio);
      envelope.scale.copy(envelopeScale).multiply(axes);
      haze.scale.copy(hazeScale).multiply(axes);
      for (let i = 0; i < pos.count; i++) {
        tint.copy(baseColour).lerp(warm, heat * weights[i]);
        colours.setXYZW(i, tint.r, tint.g, tint.b, .91 - .34 * growth);
      }
      colours.needsUpdate = true;
      const reach = ease(loss);
      stream.mesh.visible = reach > 0;
      stream.mesh.scale.set(.28 + .72 * reach, .64 + .36 * reach, .26 + .74 * reach);
    }
    if (stream.mesh.visible) {
      const flowTime = Math.max(0, time - .18 * duration), rampTime = .82 * duration;
      // Integrate a qualitative rise in flow speed. After this shot reaches
      // its final state, fresh density structure keeps passing the nozzle.
      const phase = .38 * flowTime + .84 * rampTime * loss * loss + 1.68 * Math.max(0, flowTime - rampTime);
      stream.update(phase, supply);
    }
  }
  function apply(next) {
    if (!Number.isInteger(next) || !INFLATION_STEPS[next]) return;
    index = next;
    state.step = next + 1;
    lastProgress = -1;
    sample(0);
  }
  function anchor(id, out) {
    if (id !== feature) return null;
    if (index === 0) {
      const ring = outline.geometry.getAttribute('position');
      out.fromBufferAttribute(ring, Math.round((ring.count - 1) / 8));
      return outline.localToWorld(out);
    }
    if (index === 2) out.copy(stream.mesh.position);
    else out.set(.78, .60, .18).normalize().multiplyScalar(finalRadius).multiply(axes);
    return star.localToWorld(out);
  }
  function dispose() {
    stream.mesh.removeFromParent();
    stream.dispose();
    envelope.scale.copy(envelopeScale);
    haze.scale.copy(hazeScale);
    if (coreClock) coreClock.value = originalClock;
    if (originalColours) geometry.setAttribute('color', originalColours);
    else geometry.deleteAttribute('color');
    material.color.copy(baseColour);
    material.opacity = baseOpacity;
    material.vertexColors = usedVertexColours;
    material.needsUpdate = true;
    delete star.userData.inflationLesson;
  }
  apply(0);
  return {apply, sample, anchor, setWidthScale:stream.setWidthScale, dispose};
}
