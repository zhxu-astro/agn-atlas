// Artist camera navigation only. Distances and durations below are display
// choices, not parsecs, orbital periods, or a light-travel-time calculation.
export const AGN_FLIGHT_DEFAULTS = Object.freeze({
  duration: 14, startDistance: 340, endDistance: 18,
  startElevation: 35, cruiseElevation: 63, endElevation: 15,
  cruiseDistance: 180, descentDistance: 46, startAzimuth: 40, endAzimuth: 8,
  cavityRadius: 28, dustOuterRadius: 110, dustClearHeight: 70,
  rejoinDuration: 1.4, accelerationTime: .35, centerSmoothing: .20, maxDelta: .25
});
const clamp01 = x => Math.max(0, Math.min(1, x));
const smooth = x => { x = clamp01(x); return x * x * (3 - 2 * x); };
const smoother = x => { x = clamp01(x); return x * x * x * (x * (x * 6 - 15) + 10); };
const mix = (a, b, t) => a + (b - a) * t;
const shortAngle = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/**
 * Continuous perspective-camera flight for the immersive AGN mode.
 *
 * Required: THREE, PerspectiveCamera, existing OrbitControls. Call update(nowMs)
 * from the main RAF even when material/Flow animation is off. Returns true only
 * when the camera/target changed. No private RAF, DOM controls or scene objects.
 *
 * center may be a live Vector3/array; getCenter(outVector) may instead return a
 * Vector3/array or populate outVector. play()/resume() preserve the current pose
 * and join back continuously. replay({reset:true}) and setProgress() explicitly
 * reposition the camera. Automatic play respects reduced motion by staying at
 * the current view; an explicit user play remains available.
 *
 * Manual pointer/wheel/Orbit gestures pause before OrbitControls handles them.
 * status: idle | playing | paused | finished; reason: manual | user |
 * reduced-motion | complete | reverse-complete | mode-change (caller-defined).
 */
export function createAGNFlight({
  THREE, camera, controls, center = [0, .3, 5.5], getCenter,
  duration = AGN_FLIGHT_DEFAULTS.duration, path = {}, reducedMotion,
  onChange = () => {}, onStateChange = () => {}
} = {}) {
  if (!THREE || !camera?.isPerspectiveCamera || !controls?.target) {
    throw new TypeError('createAGNFlight requires THREE, a PerspectiveCamera and OrbitControls.');
  }
  const config = { ...AGN_FLIGHT_DEFAULTS, ...path, duration };
  for (const key of Object.keys(AGN_FLIGHT_DEFAULTS)) if (!Number.isFinite(config[key])) config[key] = AGN_FLIGHT_DEFAULTS[key];
  config.duration = Math.max(.5, config.duration);
  config.endDistance = Math.max(4, config.endDistance);
  config.startDistance = Math.max(config.endDistance * 2, config.startDistance);
  config.descentDistance = Math.max(config.endDistance + 1, Math.min(config.startDistance - 1, config.descentDistance));
  config.cruiseDistance = Math.max(config.descentDistance + 1, Math.min(config.startDistance - 1, config.cruiseDistance));
  config.rejoinDuration = Math.max(.25, config.rejoinDuration); config.maxDelta = Math.max(.02, config.maxDelta);
  config.accelerationTime = Math.max(.05, config.accelerationTime); config.centerSmoothing = Math.max(0, config.centerSmoothing);
  const deg = Math.PI / 180, canvas = controls.domElement;
  const media = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  let status = 'idle', reason = null, progress = 0, direction = 1, velocity = 0;
  let bridge = null, lastTime = null, disposed = false, automaticRun = false, applying = false;
  const centerScratch = new THREE.Vector3(0, .3, 5.5), filteredCenter = new THREE.Vector3();
  const readCenter = () => {
    let value = center;
    if (getCenter) { const result = getCenter(centerScratch); value = result ?? centerScratch; }
    if (Array.isArray(value) && value.length >= 3 && value.slice(0, 3).every(Number.isFinite)) centerScratch.fromArray(value);
    else if (value && Number.isFinite(value.x) && Number.isFinite(value.y) && Number.isFinite(value.z)) centerScratch.copy(value);
    return centerScratch;
  };
  filteredCenter.copy(readCenter());
  const wantsReducedMotion = () => typeof reducedMotion === 'function' ? !!reducedMotion()
    : reducedMotion === undefined ? !!media?.matches : !!reducedMotion;
  const getState = () => ({ status, playing: status === 'playing', paused: status === 'paused',
    progress, direction, rejoining: !!bridge, reason, reducedMotion: wantsReducedMotion(), duration: config.duration });
  const stateChanged = () => { if (!disposed) onStateChange(getState()); };
  const changed = () => { if (!disposed) onChange(getState()); };

  function localPose(p) {
    const q = smoother(clamp01(p));
    const radius = Math.exp(mix(Math.log(config.startDistance), Math.log(config.endDistance), q));
    const rise = smooth(Math.log(config.startDistance / radius) / Math.log(config.startDistance / config.cruiseDistance));
    const descent = smooth(Math.log(config.descentDistance / radius) / Math.log(config.descentDistance / config.endDistance));
    // The descent only starts at r=46, already at cylindrical R≈21 inside the
    // dust-free cavity. Cylindrical R remains below 28 during the entire descent.
    const elevation = mix(mix(config.startElevation, config.cruiseElevation, rise), config.endElevation, descent) * deg;
    const azimuth = (mix(config.startAzimuth, config.endAzimuth, smooth(q)) + 4 * Math.sin(Math.PI * q) ** 2) * deg;
    const radial = radius * Math.cos(elevation);
    return { position: new THREE.Vector3(Math.sin(azimuth) * radial, Math.sin(elevation) * radius, Math.cos(azimuth) * radial),
      target: new THREE.Vector3(0, 6 * (1 - q) ** 2, 0), radius, elevation, azimuth };
  }
  function getPose(p = progress) {
    const result = localPose(p), current = readCenter();
    return { ...result, position: result.position.add(current), target: result.target.add(current) };
  }
  function applyPose(position, target) {
    const moved = camera.position.distanceToSquared(position) > 1e-16 || controls.target.distanceToSquared(target) > 1e-16;
    if (!moved) return false;
    applying = true;
    camera.position.copy(position); controls.target.copy(target);
    if (position.distanceToSquared(target) > 1e-12) camera.lookAt(target);
    camera.updateMatrixWorld(true);
    applying = false; changed(); return true;
  }
  function applyCanonical(p) {
    const pose = localPose(p); return applyPose(pose.position.add(filteredCenter), pose.target.add(filteredCenter));
  }
  function clearOrbitMomentum() {
    // Public update clears the existing damping deltas. Restore the exact view
    // afterwards so resuming from a manually orbited pose does not settle-jump.
    const position = camera.position.clone(), quaternion = camera.quaternion.clone(), target = controls.target.clone();
    const damping = controls.enableDamping, autoRotate = controls.autoRotate;
    applying = true; controls.enableDamping = false; controls.autoRotate = false; controls.update();
    controls.enableDamping = damping; controls.autoRotate = autoRotate;
    camera.position.copy(position); camera.quaternion.copy(quaternion); controls.target.copy(target); camera.updateMatrixWorld(true); applying = false;
  }
  function spherical(position) {
    const radius = Math.max(.00001, position.length());
    return { radius, azimuth: Math.atan2(position.x, position.z), elevation: Math.asin(Math.max(-1, Math.min(1, position.y / radius))) };
  }
  function fromSpherical(radius, elevation, azimuth) {
    const radial = radius * Math.cos(elevation);
    return new THREE.Vector3(Math.sin(azimuth) * radial, Math.sin(elevation) * radius, Math.cos(azimuth) * radial);
  }
  function clearOfDust(position) {
    const radial = Math.hypot(position.x, position.z);
    return radial < config.cavityRadius || radial > config.dustOuterRadius
      || Math.abs(position.y) >= Math.min(config.dustClearHeight, radial * Math.tan(60 * deg));
  }
  function sphericalJoin(a, b, t) {
    return fromSpherical(Math.exp(mix(Math.log(a.radius), Math.log(b.radius), t)),
      mix(a.elevation, b.elevation, t), a.azimuth + shortAngle(a.azimuth, b.azimuth) * t);
  }
  function makeBridge() {
    const canonical = localPose(progress), position = camera.position.clone().sub(filteredCenter), target = controls.target.clone().sub(filteredCenter);
    if (position.distanceToSquared(canonical.position) < 1e-10 && target.distanceToSquared(canonical.target) < 1e-10) return null;
    const from = spherical(position), to = spherical(canonical.position);
    let detour = false;
    // An off-path manual view may require a high clearance rejoin. The standard
    // designed flight never needs this detour; it is only a navigation safeguard.
    for (let i = 0; i <= 40; i++) {
      const point = sphericalJoin(from, to, i / 40);
      if (!clearOfDust(point) || point.length() < 3.5) { detour = true; break; }
    }
    const duration = Math.max(config.rejoinDuration, Math.min(3.8,
      Math.abs(shortAngle(from.azimuth, to.azimuth)) * .8 + Math.abs(Math.log(to.radius / from.radius)) * .55));
    return { elapsed: 0, duration: detour ? Math.max(2.2, duration) : duration,
      from, to, position, target, destination: canonical, detour,
      clearance: Math.max(config.dustClearHeight + 12, position.y, canonical.position.y) };
  }
  function bridgePose(value) {
    const t = clamp01(value), b = bridge;
    if (!b.detour) return { position: sphericalJoin(b.from, b.to, smoother(t)), target: b.target.clone().lerp(b.destination.target, smoother(t)) };
    const r0 = Math.hypot(b.position.x, b.position.z), r1 = Math.hypot(b.destination.position.x, b.destination.position.z);
    let radial, height, azimuth;
    if (t < .3) { radial = r0; height = mix(b.position.y, b.clearance, smoother(t / .3)); azimuth = b.from.azimuth; }
    else if (t < .7) { const q = smoother((t - .3) / .4); radial = mix(r0, r1, q); height = b.clearance; azimuth = b.from.azimuth + shortAngle(b.from.azimuth, b.to.azimuth) * q; }
    else { radial = r1; height = mix(b.clearance, b.destination.position.y, smoother((t - .7) / .3)); azimuth = b.to.azimuth; }
    return { position: new THREE.Vector3(Math.sin(azimuth) * radial, height, Math.cos(azimuth) * radial),
      target: b.target.clone().lerp(b.destination.target, smoother(t)) };
  }
  function pause(pauseReason = 'user') {
    if (disposed) return false;
    const wasPlaying = status === 'playing'; status = 'paused'; reason = pauseReason;
    velocity = 0; lastTime = null; bridge = null; stateChanged(); return wasPlaying;
  }
  function play({ automatic = false } = {}) {
    if (disposed) return false;
    if (automatic && wantsReducedMotion()) { pause('reduced-motion'); return false; }
    if (status === 'playing') return true;
    if ((progress >= 1 && direction > 0) || (progress <= 0 && direction < 0)) {
      status = 'finished'; reason = direction > 0 ? 'complete' : 'reverse-complete'; stateChanged(); return false;
    }
    clearOrbitMomentum(); filteredCenter.copy(readCenter()); bridge = makeBridge();
    automaticRun = automatic; velocity = 0; lastTime = null; status = 'playing'; reason = null; stateChanged(); return true;
  }
  function setProgress(value, { play: autoplay = false, automatic = false } = {}) {
    if (disposed || !Number.isFinite(Number(value))) return false;
    progress = clamp01(Number(value)); velocity = 0; bridge = null; lastTime = null;
    filteredCenter.copy(readCenter()); clearOrbitMomentum();
    const moved = applyCanonical(progress); status = 'paused'; reason = 'user'; stateChanged();
    if (autoplay) play({ automatic }); return moved;
  }
  function replay({ reset = true, automatic = false, autoplay = true } = {}) {
    if (disposed) return false;
    direction = 1; progress = 0; bridge = null; velocity = 0; lastTime = null; status = 'paused'; reason = 'user';
    filteredCenter.copy(readCenter());
    if (reset) { clearOrbitMomentum(); applyCanonical(0); }
    stateChanged(); return autoplay ? play({ automatic }) : true;
  }
  function reverse() {
    if (disposed) return false;
    direction *= -1;
    if (status === 'playing') { stateChanged(); return true; }
    return play();
  }
  function update(nowMs) {
    if (disposed || status !== 'playing' || !Number.isFinite(nowMs)) return false;
    if (typeof document !== 'undefined' && document.hidden) { lastTime = null; return false; }
    if (lastTime === null || nowMs < lastTime) { lastTime = nowMs; return false; }
    const dt = Math.min(config.maxDelta, Math.max(0, (nowMs - lastTime) / 1000)); lastTime = nowMs;
    if (dt === 0) return false;
    const centre = readCenter();
    filteredCenter.lerp(centre, config.centerSmoothing > 0 ? 1 - Math.exp(-dt / config.centerSmoothing) : 1);
    if (bridge) {
      bridge.elapsed += dt;
      const pose = bridgePose(bridge.elapsed / bridge.duration);
      const moved = applyPose(pose.position.add(filteredCenter), pose.target.add(filteredCenter));
      if (bridge.elapsed >= bridge.duration) { bridge = null; stateChanged(); }
      return moved;
    }
    const nextVelocity = mix(velocity, direction / config.duration, 1 - Math.exp(-dt / config.accelerationTime));
    const next = progress + (velocity + nextVelocity) * .5 * dt; velocity = nextVelocity;
    progress = clamp01(next);
    if ((next >= 1 && direction > 0) || (next <= 0 && direction < 0)) {
      velocity = 0; status = 'finished'; reason = direction > 0 ? 'complete' : 'reverse-complete';
    } else if (next > 1 || next < 0) velocity = 0;
    const moved = applyCanonical(progress); if (status === 'finished') stateChanged(); return moved;
  }
  function manual() { if (!applying && status === 'playing') pause('manual'); }
  function visibility() { lastTime = null; }
  function motionPreference(event) { if (reducedMotion === undefined && event.matches && automaticRun && status === 'playing') pause('reduced-motion'); }
  canvas?.addEventListener('pointerdown', manual, { capture: true, passive: true });
  canvas?.addEventListener('wheel', manual, { capture: true, passive: true });
  canvas?.addEventListener('touchstart', manual, { capture: true, passive: true });
  controls.addEventListener?.('start', manual);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', visibility);
  media?.addEventListener?.('change', motionPreference);
  function dispose() {
    if (disposed) return; disposed = true; bridge = null; velocity = 0; status = 'paused'; lastTime = null;
    canvas?.removeEventListener('pointerdown', manual, true); canvas?.removeEventListener('wheel', manual, true); canvas?.removeEventListener('touchstart', manual, true);
    controls.removeEventListener?.('start', manual);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', visibility);
    media?.removeEventListener?.('change', motionPreference);
  }
  return { play, resume: play, pause, cancel: pause, replay, reverse, setProgress, update, getPose, getState, dispose,
    get playing() { return status === 'playing'; }, get progress() { return progress; } };
}
