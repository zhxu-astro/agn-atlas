// Schematic timing. Mean anomaly advances uniformly; solve Kepler's equation
// to show the varying angular speed on one fixed eccentric orbit.
const eccentricity = .28;
const turn = 2 * Math.PI;
const clamp01 = n => Math.max(0, Math.min(1, n));

function solveEccentricAnomaly(mean) {
  let E = mean;
  for (let i = 0; i < 5; i++) E -= (E - eccentricity * Math.sin(E) - mean) / (1 - eccentricity * Math.cos(E));
  return E;
}

export function tidalPassage(index, progress) {
  const p = clamp01(progress);
  const start = [.5, 3, 5][index], end = [3, 5, 6][index];
  const cycles = start + (end - start) * p;
  const mean = (cycles % 1) * turn;
  const E = solveEccentricAnomaly(mean);
  const separationFactor = (1 - eccentricity * Math.cos(E)) / (1 - eccentricity);
  const trueAnomaly = Math.atan2(Math.sqrt(1-eccentricity**2) * Math.sin(E), Math.cos(E)-eccentricity);
  // Integral of a smooth pericentre-centred pulse over mean anomaly. It
  // weights the heating toward closest approach and cannot decrease.
  const heatIntegral = t => t + 2*Math.sin(turn*t)/(3*Math.PI) + Math.sin(2*turn*t)/(12*Math.PI);
  const cumulativeHeat = clamp01((heatIntegral(cycles) - heatIntegral(start)) / (end - start));
  return { meanAnomaly:mean, eccentricAnomaly:E, trueAnomaly, separationFactor, heating:separationFactor ** -5, cumulativeHeat };
}

// The authored full-diagram pose is pericentre. Its annotations are already
// children of the star; an animated parent keeps editor transforms independent.
export function createTidalOrbitLesson({THREE, world, star, hole, theme, steps}) {
  const parent = star.parent;
  const carrier = new THREE.Group();
  carrier.name = 'tidal_orbital_motion';
  parent.add(carrier);
  carrier.add(star);

  const previousArc = world.getObjectByName('same_orbit');
  const showArc = previousArc?.visible;
  if (previousArc) previousArc.visible = false;
  const envelope = star.getObjectByName('stellar_envelope'), haze = star.getObjectByName('envelope_haze');
  const nozzle = star.getObjectByName('l1_overflow_nozzle');
  const stream = star.getObjectByName('localized_overflow');
  const lobe = star.getObjectByName('roche_lobe_reference');
  const orbitData = world.userData.tidalGeometry;
  const shellColour = envelope.material.color.clone();
  const limbColour = haze.material.uniforms.col.value.clone();
  const warm = new THREE.Color(theme === 'dark' ? '#ffb269' : '#c46530');
  const ink = theme === 'dark' ? '#79aeb8' : '#457784';
  const segments = 192;
  const lineGeometry = new THREE.BufferGeometry();
  lineGeometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(segments*3),3));
  const line = new THREE.LineLoop(lineGeometry, new THREE.LineBasicMaterial({color:ink,transparent:true,opacity:.55,depthWrite:false}));
  line.name = 'eccentric_stellar_orbit';
  parent.add(line);

  // Equal elapsed time behind the star spans a longer arc at pericentre.
  const samples=20, indices=[];
  const trailGeometry=new THREE.BufferGeometry();
  const trailPositions=new THREE.Float32BufferAttribute(new Float32Array(samples*2*3),3);
  trailGeometry.setAttribute('position',trailPositions);
  for(let i=0; i<samples-1; i++){const j=i*2;indices.push(j,j+1,j+2,j+1,j+3,j+2);}
  trailGeometry.setIndex(indices);
  const trail=new THREE.Mesh(trailGeometry,new THREE.MeshBasicMaterial({color:ink,transparent:true,opacity:.8,side:THREE.DoubleSide,depthWrite:false}));
  trail.frustumCulled=false;trail.name='orbital_motion_trail';parent.add(trail);

  const focus = new THREE.Vector3(), pericentre = new THREE.Vector3(Infinity,0,0);
  const major = new THREE.Vector3(), minor = new THREE.Vector3(), normal = new THREE.Vector3();
  const point = new THREE.Vector3(), nextFocus = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const authoredAxis=star.position.clone().sub(parent.worldToLocal(hole.getWorldPosition(nextFocus))).normalize();
  const alignment=new THREE.Quaternion();
  let a, b, index=0, elapsed=0, still=false, lastProgress=-1;
  const state={eccentricity,step:1,progress:0,heating:0,cumulativeHeat:0,separation:0};
  world.userData.tidalOrbit = state;

  function pointAt(E, out) {
    return out.copy(focus).addScaledVector(major,a*(Math.cos(E)-eccentricity)).addScaledVector(minor,b*Math.sin(E));
  }
  function fitOrbit() {
    parent.worldToLocal(hole.getWorldPosition(nextFocus));
    if (focus.equals(nextFocus) && pericentre.equals(star.position)) return false;
    focus.copy(nextFocus);
    pericentre.copy(star.position);
    major.subVectors(pericentre,focus);
    a = Math.max(.001,major.length())/(1-eccentricity);
    major.normalize();
    if (major.lengthSq()<.5) major.set(1,0,0);
    minor.set(-major.z,0,major.x);
    if (minor.lengthSq()<1e-8) minor.set(1,0,0);
    minor.normalize();
    normal.crossVectors(major,minor).normalize();
    alignment.setFromUnitVectors(authoredAxis,major);
    b = a*Math.sqrt(1-eccentricity**2);
    const attr = lineGeometry.attributes.position;
    for (let i=0;i<segments;i++) {
      pointAt(turn*i/segments,point);
      attr.setXYZ(i,point.x,point.y,point.z);
    }
    attr.needsUpdate=true;
    lineGeometry.computeBoundingSphere();
    return true;
  }

  function sample(time=0, atRest=false) {
    elapsed=time;still=atRest;
    const orbitChanged=fitOrbit();
    const progress=atRest ? 1 : clamp01(time/steps[index].duration);
    if (progress===lastProgress&&!orbitChanged) return;
    lastProgress=progress;
    const {meanAnomaly,eccentricAnomaly,trueAnomaly,separationFactor,heating,cumulativeHeat} = tidalPassage(index,progress);
    // The carrier rotates the distorted surface, L1, and gas together.
    // The authored pericentre pose is recovered exactly on each return.
    pointAt(eccentricAnomaly,point);
    carrier.quaternion.setFromAxisAngle(normal,trueAnomaly).multiply(alignment);
    carrier.position.copy(pericentre).applyQuaternion(carrier.quaternion).negate().add(point);

    // Fill the near-side surface by the time the stream appears on the
    // final approach. Keep it registered to the same nozzle thereafter.
    const filling=clamp01((progress-.40)/.38);
    const growing = index===0 ? 0 : index===1 ? .91*cumulativeHeat**1.7 : .91+.09*filling*filling*(3-2*filling);
    const radius = THREE.MathUtils.lerp(orbitData.initialStellarRadius,orbitData.inflatedStellarRadius,growing);
    const ratio=radius/orbitData.inflatedStellarRadius;
    const stretch=1-.09*(1-heating)*(index===2?1-filling:1);
    envelope.scale.set(ratio*stretch,ratio/Math.sqrt(stretch),ratio/Math.sqrt(stretch));
    haze.scale.copy(envelope.scale);
    const retained = index===0 ? .42*cumulativeHeat : .42 + .3*growing;
    envelope.material.color.copy(shellColour).lerp(warm,retained+.22*heating);
    haze.material.uniforms.col.value.copy(limbColour).lerp(warm,retained+.22*heating);
    const release = index===2 ? clamp01((progress-.78)/.22) : 0;
    nozzle.visible=release>0;
    stream.visible=release>0;
    if(stream.geometry.index)stream.geometry.setDrawRange(0,6*Math.ceil(release*stream.geometry.index.count/6));
    lobe.visible=index===2 && progress>.70;
    state.step=index+1;state.progress=progress;state.heating=heating;state.cumulativeHeat=cumulativeHeat;
    state.separation=a*(1-eccentricity)*separationFactor;
    orbitData.activeStellarRadius=radius;orbitData.streamVisible=stream.visible;star.userData.activeEnvelopeRadius=radius;
    for(let i=0;i<samples;i++){
      const u=i/(samples-1), E=solveEccentricAnomaly(meanAnomaly-.42*(1-u));
      pointAt(E,point);
      offset.copy(major).multiplyScalar(b*Math.cos(E)).addScaledVector(minor,a*Math.sin(E)).normalize().multiplyScalar(a*.009*u);
      trailPositions.setXYZ(2*i,point.x-offset.x,point.y-offset.y,point.z-offset.z);
      trailPositions.setXYZ(2*i+1,point.x+offset.x,point.y+offset.y,point.z+offset.z);
    }
    trailPositions.needsUpdate=true;
  }
  function anchor(id,out) {
    if (id==='component_inflation') return star.getWorldPosition(out);
    if (id==='component_stellar_radius') {
      const ring=star.getObjectByName('initial_stellar_radius');
      return ring.localToWorld(out.fromBufferAttribute(ring.geometry.attributes.position,18));
    }
    if (id==='component_overflow'||id==='component_l1') return nozzle.getWorldPosition(out);
    return null;
  }
  function dispose() {
    line.removeFromParent();lineGeometry.dispose();line.material.dispose();
    trail.removeFromParent();trailGeometry.dispose();trail.material.dispose();
    parent.add(star);carrier.removeFromParent();
    if(previousArc)previousArc.visible=showArc;
    envelope.material.color.copy(shellColour);haze.material.uniforms.col.value.copy(limbColour);
    stream.geometry.setDrawRange(0,Infinity);
    delete world.userData.tidalOrbit;
  }
  return {
    apply(next){if(Number.isInteger(next)&&next>=0&&next<3){index=next;lastProgress=-1;sample(0);}},
    sample,update(){sample(elapsed,still);},anchor,dispose
  };
}
