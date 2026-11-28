// Editable artist gas: soft open flow sheets and dispersing surface-launched
// density packets. These are not solved mass fluxes, velocities or fluid fields.
const noise = `float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}`;

// A flattened stream narrows into the stellar surface. Its mottled density and
// the marked hydrogen move down the same curved channel at the same speed.
function createGrowthInflow(THREE, curve, radius, theme) {
  const segments = 64, sides = 16;
  const frames = curve.computeFrenetFrames(segments, false);
  const positions = [], normals = [], uvs = [], indices = [];
  const group = new THREE.Group();
  group.name = 'artist_gas_inflow';
  group.userData.artistGasStream = { kind: 'inflow', tracer: 'Fresh hydrogen', schematic: true };
  for (let i = 0; i <= segments; i++) {
    const u = i / segments, center = curve.getPointAt(u);
    const width = radius * (1.85 - 1.36 * u) * (.9 + .1 * Math.sin(u * 9));
    const twist = .52 * Math.sin(u * 4.1);
    for (let j = 0; j <= sides; j++) {
      const angle = j / sides * Math.PI * 2, a = Math.cos(angle), b = .57 * Math.sin(angle);
      const point = center.clone()
        .addScaledVector(frames.normals[i], width * (a * Math.cos(twist) - b * Math.sin(twist)))
        .addScaledVector(frames.binormals[i], width * (a * Math.sin(twist) + b * Math.cos(twist)));
      const across = Math.sin(angle) / .57;
      const normal = frames.normals[i].clone().multiplyScalar(a * Math.cos(twist) - across * Math.sin(twist))
        .addScaledVector(frames.binormals[i], a * Math.sin(twist) + across * Math.cos(twist)).normalize();
      positions.push(point.x, point.y, point.z);
      normals.push(normal.x, normal.y, normal.z);
      uvs.push(u, j / sides);
      if (i === segments || j === sides) continue;
      const k = i * (sides + 1) + j;
      indices.push(k, k + 1, k + sides + 1, k + 1, k + sides + 2, k + sides + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  const dark = theme === 'dark';
  const uniforms = {
    uTime: {value:0}, uEmphasis:{value:1},
    uColor: {value:new THREE.Color(dark ? '#75aaa1' : '#477c79')},
    uTracer: {value:new THREE.Color(dark ? '#a0e996' : '#58a85c')}
  };
  const material = new THREE.ShaderMaterial({
    uniforms, transparent:true, depthWrite:false,
    vertexShader:`varying vec2 vUV;varying float vFacing;
void main(){
  vec4 view = modelViewMatrix * vec4(position,1.);
  vec3 eye = isOrthographic ? vec3(0.,0.,1.) : normalize(-view.xyz);
  vFacing = dot(normalize(normalMatrix * normal), eye);
  vUV = uv;
  gl_Position = projectionMatrix * view;
}`,
    fragmentShader:`uniform float uTime,uEmphasis;uniform vec3 uColor,uTracer;
varying vec2 vUV;varying float vFacing;
${noise}
void main(){
  float u=vUV.x, phi=vUV.y*6.2831853, advected=u*11.-uTime*1.95;
  vec2 wall=vec2(cos(phi),sin(phi));
  vec2 cloudUV=vec2(advected*.72,4.3)+wall*1.7;
  float clump=.57*n(cloudUV)+.30*n(cloudUV*2.6+6.1)+.13*n(cloudUV*6.3-2.);
  float ridges=.5+.5*cos(4.*phi+3.*n(vec2(advected*.36,7.))+1.4*u);
  float marked=smoothstep(.28,.73,clump)*smoothstep(.12,.83,ridges);
  float density=smoothstep(.21,.72,clump);
  float opacity=(.06+.47*marked+.64*density*density)*smoothstep(0.,.22,u)
     *smoothstep(.05,.76,vFacing)*uEmphasis;
  gl_FragColor=vec4(mix(uColor,uTracer,marked),opacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`
  });
  const stream = new THREE.Mesh(geometry, material);
  stream.name = 'growth_accreting_filament';
  stream.renderOrder = 3;
  group.add(stream);
  function setOpacity(value = 1) {
    uniforms.uEmphasis.value = Math.min(2, Math.max(0, value));
    group.visible = uniforms.uEmphasis.value > 0;
  }
  return { group, setOpacity, update(time = 0, {emphasis} = {}) {
    uniforms.uTime.value = Number.isFinite(time) ? time : 0;
    if (emphasis !== undefined) setOpacity(emphasis);
  } };
}

export function createGasStream({ THREE, curve, colour = '#549faa', kind = 'inflow', radius = .10, growth = false, theme = 'dark' } = {}) {
  if (!THREE || !curve?.getPointAt) throw new TypeError('createGasStream requires THREE and a curve');
  if (growth) return createGrowthInflow(THREE,curve,radius,theme);
  const group = new THREE.Group();group.name = 'artist_gas_' + kind;
  group.userData.artistGasStream = { kind, note: 'Open translucent gas sheets, without a pipe, arrow tip or physical clock.' };
  const clock = { value: 0 }, materials = [], tint = new THREE.Color(colour), frames = curve.computeFrenetFrames(80, false);
  for (let k = 0;k < 3;k++) {
    const p = [], uv = [], ix = [], segments = 80;
    for (let i = 0;i <= segments;i++) {
      const u = i / segments, centre = curve.getPointAt(u), angle = k * Math.PI / 3;
      const normal = frames.normals[i].clone().multiplyScalar(Math.cos(angle)).addScaledVector(frames.binormals[i], Math.sin(angle));
      const width = radius * (1.0 + .25 * Math.sin(u * 7 + k)) * (.4 + .6 * Math.sin(Math.PI * u));
      for (let j = 0;j < 2;j++) { const point = centre.clone().addScaledVector(normal, (j ? 1 : -1) * width);p.push(point.x, point.y, point.z);uv.push(u, j); }
      if (i < segments) { const a = i * 2;ix.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const geometry = new THREE.BufferGeometry();geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));geometry.setIndex(ix);
    const material = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide,
      uniforms: { uColor: { value: tint }, uTime: clock, uOpacity: { value: .28 } },
      vertexShader: 'varying vec2 vGas;void main(){vGas=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `uniform vec3 uColor;uniform float uTime;uniform float uOpacity;varying vec2 vGas;${noise}
void main(){float edge=pow(max(0.,1.-abs(vGas.y*2.-1.)),1.5);float ends=sin(vGas.x*3.14159265);float density=.32+.68*n(vec2(vGas.x*13.-uTime*.35,vGas.y*4.));gl_FragColor=vec4(uColor,edge*ends*density*uOpacity);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}` });
    material.opacity = .28;material.userData.artistGas = { kind, baseOpacity: .28 };
    const mesh = new THREE.Mesh(geometry, material);mesh.name = 'open_gas_sheet_' + k;mesh.renderOrder = 3;
    mesh.onBeforeRender = () => { material.uniforms.uOpacity.value = material.opacity; };group.add(mesh);materials.push(material);
  }
  return { group, update(time = 0) { clock.value = Number.isFinite(time) ? time : 0; }, setOpacity(strength = 1) { for (const m of materials) m.opacity = .28 * Math.max(0, strength); } };
}

/** Attach to the stellar root: all launch centres lie just outside its surface.
 * strength: [0,2], speed: [0,3], extent: relative to the existing artist radius.
 */
export function createStellarWind({ THREE, star, radius, colour = '#d99b76', theme = 'dark', strength = 1, extent = 2.2, growth = false } = {}) {
  const group = new THREE.Group();group.name = 'stellar_surface_mass_loss';
  group.userData = { artistMassLoss: true, schematic: true, launch: 'Existing stellar surface', physicalMeaning: 'Dispersing wind-density cues, without a calibrated mass-loss rate or physical time.' };
  const count = 560, position = new Float32Array(count * 3), launch = new Float32Array(count * 3), drift = new Float32Array(count * 3), seeds = new Float32Array(count);
  const random = index => { const x = Math.sin(index * 127.13 + 17.7) * 43758.5453;return x - Math.floor(x); };
  for (let i = 0;i < count;i++) {
    const side = star.name === 'asset_growth' ? 1 : (i % 2 ? 1 : -1);
    // Sample the exposed right limb of the growth cutaway; the total wind
    // occupies much more solid angle than this illustrated sector.
    const y = growth ? (random(i * 5 + 1) - .49) * 1.10 : (random(i * 5 + 1) - .45) * .66;
    const z = growth ? -.05 - .36 * random(i * 5 + 2) : (random(i * 5 + 2) - .5) * .62;
    const direction = new THREE.Vector3(side * Math.sqrt(Math.max(.1, 1 - y * y - z * z)), y, z).normalize();
    launch.set(direction.toArray(), i * 3);position.set(direction.clone().multiplyScalar(radius * 1.015).toArray(), i * 3);
    drift.set([side * (.2 + random(i * 5 + 3) * .25), (random(i * 5 + 4) - .2) * 1.2, (random(i * 5 + 5) - .5) * 1.6], i * 3);seeds[i] = random(i + 91);
  }
  const geometry = new THREE.BufferGeometry();geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));geometry.setAttribute('launch', new THREE.BufferAttribute(launch, 3));geometry.setAttribute('drift', new THREE.BufferAttribute(drift, 3));geometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 1));
  const uniforms = { uColor: { value: new THREE.Color(colour).lerp(new THREE.Color(theme === 'dark' ? '#ffaa54' : '#b9652d'), .75).multiplyScalar(theme === 'dark' ? 1.2 : 1) }, uTime: { value: 0 }, uRadius: { value: radius }, uStrength: { value: strength }, uExtent: { value: extent }, uSpeed: { value: 1 }, uHeight: { value: 1000 }, uLight: { value: theme === 'light' ? 1 : 0 } };
  if(growth) uniforms.uEmphasis={value:1};
  const material = new THREE.ShaderMaterial({ uniforms, defines:growth?{GROWTH_WIND:1}:{}, transparent: true, depthWrite: false, depthTest: true,
    vertexShader: `attribute vec3 launch;attribute vec3 drift;attribute float seed;uniform float uTime;uniform float uRadius;uniform float uSpeed;uniform float uExtent;uniform float uHeight;varying float vAge;varying float vSeed;
#ifdef GROWTH_WIND
varying vec2 vAlong;
#endif
void main(){float age=fract(seed+uTime*.11*uSpeed*(.8+.35*seed));float travel=.2*age+.8*age*age;vec3 p=launch*uRadius*(1.015+uExtent*travel)+drift*uRadius*age*age;vec4 view=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*view;float perspective=projectionMatrix[2][3]==-1.?1./max(.1,-view.z):1.;gl_PointSize=max(1.,uRadius*(.10+.27*age)*uHeight*.5*projectionMatrix[1][1]*perspective);vAge=age;vSeed=seed;
#ifdef GROWTH_WIND
  vec2 motion = (mat3(modelViewMatrix)*(launch*uExtent*(.2+1.6*age)+2.*age*drift)).xy;
  vAlong = length(motion)>.0001 ? normalize(motion) : vec2(1.,0.);
  gl_PointSize *= 1.45;
#endif
}`,
    fragmentShader: `uniform vec3 uColor;uniform float uStrength;uniform float uLight;varying float vAge;varying float vSeed;${noise}
#ifdef GROWTH_WIND
uniform float uEmphasis;varying vec2 vAlong;
#endif
void main(){vec2 p=(gl_PointCoord-.5)*2.;
#ifdef GROWTH_WIND
  p.y=-p.y;
  p=vec2(dot(p,vAlong),1.9*dot(p,vec2(-vAlong.y,vAlong.x)));
#endif
float rr=dot(p,p);float soft=exp(-rr*3.6)*(1.-smoothstep(.65,1.,sqrt(rr)));float density=.30+.70*n(p*2.8+vSeed*31.);float life=smoothstep(0.,.10,vAge)*pow(1.-vAge,2.5);float alpha=soft*density*life*uStrength*mix(.27,.30,uLight);
#ifdef GROWTH_WIND
  alpha=soft*density*smoothstep(0.,.06,vAge)*pow(1.-vAge,1.7)*uStrength*uEmphasis*mix(.47,.50,uLight);
#endif
gl_FragColor=vec4(uColor*(.85+.15*density),alpha);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}` });
  const points = new THREE.Points(geometry, material);points.name = 'dispersing_surface_wind_density_' + star.name;points.frustumCulled = false;points.renderOrder = 3;
  const drawing = new THREE.Vector2();points.onBeforeRender = renderer => { renderer.getDrawingBufferSize(drawing);uniforms.uHeight.value = drawing.y; };group.add(points);star.add(group);
  function update(time = 0, options = {}) {
    uniforms.uTime.value = Number.isFinite(time) ? time : 0;
    uniforms.uStrength.value = Math.max(0, Math.min(2, options.strength ?? strength));uniforms.uSpeed.value = Math.max(0, options.speed ?? 1);
    uniforms.uExtent.value = Math.max(.2, options.extent ?? extent);group.visible = uniforms.uStrength.value > 0 && star.visible;
    if(growth){uniforms.uEmphasis.value=Math.max(0,Math.min(2,options.emphasis??1));group.visible=group.visible&&uniforms.uEmphasis.value>0;}
  }
  update(0);
  function bakeGeometry(time = uniforms.uTime.value) {
    const p = new Float32Array(count * 3), colors = new Float32Array(count * 4), color = uniforms.uColor.value;
    for (let i = 0;i < count;i++) {
      const raw = seeds[i] + time * .11 * uniforms.uSpeed.value * (.8 + .35 * seeds[i]), age = raw - Math.floor(raw), travel = .2 * age + .8 * age * age;
      for (let j = 0;j < 3;j++) p[i * 3 + j] = launch[i * 3 + j] * radius * (1.015 + uniforms.uExtent.value * travel) + drift[i * 3 + j] * radius * age * age;
      const birth = Math.min(1, age / .10), life = birth * birth * (3 - 2 * birth) * Math.pow(1 - age, 2.5);
      colors.set([color.r, color.g, color.b, life * uniforms.uStrength.value * (theme === 'light' ? .20 : .18) * (growth?uniforms.uEmphasis.value:1)], i * 4);
    }
    const baked = new THREE.BufferGeometry();baked.setAttribute('position', new THREE.BufferAttribute(p, 3));baked.setAttribute('color', new THREE.BufferAttribute(colors, 4));
    baked.userData = { artistMassLoss: true, note: 'Static sample of display density packets; not physical wind particles or a computed density field.' };return baked;
  }
  return { group, points, update, bakeGeometry, setStrength(value) { strength = Math.max(0, Number(value) || 0);update(uniforms.uTime.value); } };
}
