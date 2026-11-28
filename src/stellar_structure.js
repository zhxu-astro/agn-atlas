// Sculpted cutaway interiors for the editable stellar schematic.
// The sheets, pigments and moving marks are artist choices, not stellar profiles.
const cutFaceState = new WeakMap();
const cutGeometryState = new WeakMap();

const fieldGLSL = `
float stHash(vec3 p){p=fract(p*.3183099+vec3(.17,.31,.47));p*=19.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float stNoise(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(stHash(i),stHash(i+vec3(1,0,0)),f.x),mix(stHash(i+vec3(0,1,0)),stHash(i+vec3(1,1,0)),f.x),f.y),mix(mix(stHash(i+vec3(0,0,1)),stHash(i+vec3(1,0,1)),f.x),mix(stHash(i+vec3(0,1,1)),stHash(i+vec3(1,1,1)),f.x),f.y),f.z);}
float stField(vec3 p){return .66*stNoise(p)+.25*stNoise(p*2.17)+.09*stNoise(p*4.31);}
`;

/** Enhance an existing radial cut face. `core` is a radius fraction.
 * colors: { envelope, core } accepts THREE.Color objects or CSS hex colors.
 * The original material and its lighting model remain editable.
 */
export function enhanceCutFace(material, { radius, core, colors = {} } = {}) {
  if (!material?.color || !(radius > 0) || cutFaceState.has(material)) return material;
  const clock = { value: 0 };
  const uniforms = {
    uStRadius: { value: radius }, uStCore: { value: core }, uStClock: clock,
    uStOuter: { value: material.color.clone().set(colors.envelope || material.color) },
    uStWarm: { value: material.color.clone().set(colors.core || '#e6a16f') }
  };
  const previousCompile = material.onBeforeCompile;
  material.onBeforeCompile = shader => {
    previousCompile?.call(material, shader);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vStPosition;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStPosition=position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vStPosition;
uniform float uStRadius;uniform float uStCore;uniform float uStClock;
uniform vec3 uStOuter;uniform vec3 uStWarm;
${fieldGLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec3 stP=vStPosition/uStRadius;
float stR=length(stP);
float stCell=stField(stP*8.+vec3(0.,uStClock*.018,0.));
float stBlend=smoothstep(uStCore*.95,.96,stR+.055*(stCell-.5));
vec3 stPigment=mix(uStWarm*.83,uStOuter,stBlend);
diffuseColor.rgb=stPigment*(.92+.13*stCell);
`);
  };
  const previousKey = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => previousKey() + '|sculpted-cut-face-v1';
  material.roughness = .78;
  material.metalness = 0;
  material.userData.artistInterior = 'Radial pigment and cellular detail; not a calculated stellar profile';
  material.needsUpdate = true;
  cutFaceState.set(material, { clock });
  return material;
}

/** Attach a nonconcentric interior to an existing cutaway star.
 * `radius` is the existing schematic radius; `core` its existing radius fraction.
 * Uncut stars and black-hole cores are left untouched.
 */
export function createStellarStructure({ THREE, star, radius, core, colour, coreColour, theme = 'dark' }) {
  const group = new THREE.Group();group.name = 'stellar_internal_structure';
  group.userData = { schematic: true, artistGeometry: 'Open folded mantle sheets and broad circulation ribbons; not stellar stratification data.' };
  const coreMesh = star?.getObjectByName('stellar_core');
  const faces = star?.children.filter(o => o.isMesh && !o.name && o.geometry?.type === 'BufferGeometry') || [];
  if (!(radius > 0) || !(core > 0 && core < .9) || faces.length < 2 || !coreMesh?.material?.color || coreMesh.material.color.getHex() < 0x101010) {
    group.visible = false;return { group, update() {} };
  }
  const outer = new THREE.Color(colour), warm = new THREE.Color(coreColour);
  const isWarm = star.name === 'immortal' || outer.r > outer.b * 1.6;
  const pale = isWarm ? new THREE.Color('#ffd38a') : new THREE.Color(theme === 'dark' ? '#86c8c2' : '#4b9f9e');
  const clock = { value: 0 };
  const faceMaterials = new Set(faces.map(o => o.material));
  const faceFrames = [];
  for (const m of faceMaterials) enhanceCutFace(m, { radius, core, colors: { envelope: outer, core: warm } });

  // Rebuild the two retained radial faces with interior subdivisions. Their
  // boundaries stay registered to the original shell/core; the interior scoops
  // backward into the mantle, giving the opening real relief under side light.
  for (let faceIndex = 0; faceIndex < faces.length; faceIndex++) {
    const face = faces[faceIndex], original = face.geometry;
    const attr = original.attributes.position, axis = new THREE.Vector3();
    let widest = -1;
    for (let i = 0; i < attr.count; i++) {
      const x = attr.getX(i), z = attr.getZ(i), width = x * x + z * z;
      if (width > widest) { widest = width;axis.set(x, 0, z); }
    }
    axis.normalize();
    const normal = new THREE.Vector3().crossVectors(axis, new THREE.Vector3(0, 1, 0));
    if (normal.z < 0) normal.negate();
    faceFrames.push({ axis, normal, faceIndex });
    const angular = 88, radial = 30, positions = [], indices = [];
    for (let i = 0; i <= angular; i++) {
      const theta = Math.PI * i / angular;
      for (let j = 0; j <= radial; j++) {
        const v = j / radial, rr = radius * (core + (1 - core) * v);
        const weight = Math.pow(Math.sin(Math.PI * v), .9) * Math.pow(Math.sin(theta), .7);
        const folds = .76 + .24 * Math.sin(theta * 3.2 + v * 5.5 + faceIndex * 1.4);
        const depth = -radius * .16 * weight * folds;
        const p = axis.clone().multiplyScalar(rr * Math.sin(theta));p.y = rr * Math.cos(theta);p.addScaledVector(normal, depth);
        positions.push(p.x, p.y, p.z);
      }
    }
    for (let i = 0; i < angular; i++) for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j, b = a + radial + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const geometry = new THREE.BufferGeometry();geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));geometry.setIndex(indices);geometry.computeVertexNormals();
    geometry.userData.artistGeometry = 'Sculpted cutaway mantle relief; preserved outer and core boundaries, not a computed profile';
    cutGeometryState.set(face, { original, geometry });face.geometry = geometry;
    // dispose releases any old GPU allocation; the source arrays are retained
    // in the WeakMap and can still be restored/recompiled by restore().
    original.dispose();
  }

  // Each surface occupies a different open arc; no closed concentric shells.
  // It curves into the retained mantle and leaves a wide view onto the core.
  function sheet(name, start, end, inner, outerRadius, phase) {
    inner = Math.max(inner, core * 1.045);outerRadius = Math.min(outerRadius, .975);
    if (outerRadius - inner < .025) return;
    const along = 72, across = 18, positions = [], indices = [];
    for (let i = 0; i <= along; i++) {
      const u = i / along, angle = start + (end - start) * u;
      const taper = Math.sin(Math.PI * u);
      for (let j = 0; j <= across; j++) {
        const v = j / across;
        const mid = (inner + outerRadius) / 2;
        const rr = Math.min(.985, mid + .05 * Math.sin(angle * 2.3 + phase) * taper + (outerRadius - inner) * (v - .5) * Math.pow(taper, .65));
        const theta = angle + .055 * Math.sin(v * Math.PI + phase) * taper;
        const frame = faceFrames.find(f => Math.sign(f.axis.x) === Math.sign(Math.cos(theta))) || faceFrames[0];
        const polar = Math.acos(Math.sin(theta)), radialV = Math.max(0, Math.min(1, (rr - core) / (1 - core)));
        const weight = Math.pow(Math.sin(Math.PI * radialV), .9) * Math.pow(Math.sin(polar), .7);
        const folds = .76 + .24 * Math.sin(polar * 3.2 + radialV * 5.5 + frame.faceIndex * 1.4);
        const relief = -radius * .16 * weight * folds;
        const lift = radius * (.003 + .018 * Math.sin(v * Math.PI) * taper);
        const p = frame.axis.clone().multiplyScalar(rr * radius * Math.sin(polar));p.y = rr * radius * Math.cos(polar);p.addScaledVector(frame.normal, relief + lift);
        positions.push(p.x, p.y, p.z);
      }
    }
    for (let i = 0; i < along; i++) for (let j = 0; j < across; j++) {
      const a = i * (across + 1) + j, b = a + across + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const geometry = new THREE.BufferGeometry();geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));geometry.setIndex(indices);geometry.computeVertexNormals();
    const material = new THREE.MeshPhysicalMaterial({ color: outer, side: THREE.DoubleSide, roughness: .72, metalness: 0, clearcoat: .08, specularIntensity: .25 });
    enhanceCutFace(material, { radius, core, colors: { envelope: outer, core: warm } });faceMaterials.add(material);
    const mesh = new THREE.Mesh(geometry, material);mesh.name = name;mesh.castShadow = false;mesh.receiveShadow = false;group.add(mesh);
  }
  const inner = Math.max(core * 1.10, .48);
  sheet('open_mantle_fold_left', 1.82, 3.90, Math.max(inner, .65), Math.max(inner + .08, .83), .4);
  sheet('open_mantle_fold_upper', .12, 1.45, Math.max(inner, .80), Math.max(inner + .08, .96), 1.8);
  sheet('open_mantle_fold_lower', 4.24, 5.69, Math.max(inner, .60), Math.max(inner + .08, .78), 3.2);

  // Core circulation is supplied by ambient_motion.js. The mantle stays a
  // quiet sculpted volume rather than accumulating another set of wire loops.
  star.add(group);
  return {
    group,
    update(time = 0) {
      const t = Number.isFinite(time) ? time : 0;clock.value = t;
      for (const m of faceMaterials) { const s = cutFaceState.get(m);if (s) s.clock.value = t; }
    },
    restore() {
      for (const face of faces) { const s = cutGeometryState.get(face);if (s) { face.geometry = s.original;s.geometry.dispose();cutGeometryState.delete(face); } }
      group.removeFromParent();
    }
  };
}
