// Artist surface treatment for the editable schematic. These dimensionless fields
// describe a visual texture, not a temperature, density or convection calculation.
const PROGRAM_KEY = 'agn-artist-stellar-surface-v4-fluid';

const FRAGMENT_DECLARATIONS = /* glsl */`
varying vec3 vArtistStellarPosition;
uniform float uStellarStrength;
uniform float uStellarCore;
uniform float uStellarTheme;
uniform float uStellarTime;
uniform float uStellarDynamo;

float artistStellarHash(vec3 p) {
  p = fract(p * vec3(.1031, .11369, .13787));
  p += dot(p, p.yzx + 19.19);
  return fract((p.x + p.y) * p.z);
}
float artistStellarNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(mix(artistStellarHash(i), artistStellarHash(i + vec3(1.,0.,0.)), f.x),
                 mix(artistStellarHash(i + vec3(0.,1.,0.)), artistStellarHash(i + vec3(1.,1.,0.)), f.x), f.y),
             mix(mix(artistStellarHash(i + vec3(0.,0.,1.)), artistStellarHash(i + vec3(1.,0.,1.)), f.x),
                 mix(artistStellarHash(i + vec3(0.,1.,1.)), artistStellarHash(i + vec3(1.,1.,1.)), f.x), f.y), f.z);
}
vec3 artistStellarWarp(vec3 p) {
  return vec3(artistStellarNoise(p + vec3(5.2,1.3,8.7)),
              artistStellarNoise(p + vec3(9.1,7.8,2.4)),
              artistStellarNoise(p + vec3(2.6,4.5,6.3))) - .5;
}
// Continuous 3D direction coordinates avoid a painted UV seam. Latitude
// shear and two opposed local rolls deform the same material across the core.
vec3 artistVortex(vec3 p,vec3 axis,float angle){return p*cos(angle)+cross(axis,p)*sin(angle)+axis*dot(axis,p)*(1.-cos(angle));}
vec3 artistCoreFluidAt(vec3 n,float clock){
  float latitude=n.y,longitude=atan(n.z,n.x)+clock*(.13+.16*(1.-latitude*latitude));
  float ring=sqrt(max(0.,1.-latitude*latitude));
  vec3 p=vec3(cos(longitude)*ring,latitude,sin(longitude)*ring);
  vec3 a=normalize(vec3(-.43,.35,.84)),b=normalize(vec3(.46,-.30,.83));
  float wa=exp(-pow((1.-dot(p,a))*2.7,2.));
  p=artistVortex(p,a,(1.2+clock*.09)*wa);
  float wb=exp(-pow((1.-dot(p,b))*2.8,2.));
  p=artistVortex(p,b,-(1.0+clock*.085)*wb);
  return normalize(p);
}
vec3 artistCoreFluid(vec3 n){
  float clock=uStellarTime,age=mod(clock,24.),other=mod(clock+12.,24.);
  float blend=pow(sin(age*3.14159265/24.),2.);
  return normalize(mix(artistCoreFluidAt(n,other),artistCoreFluidAt(n,age),blend));
}
// x: broad plumes; y: irregular granular mottling; z: sparse curved ridges.
vec3 artistStellarField(vec3 n) {
  vec3 p = n * mix(5.7, 3.6, uStellarCore);
  p += artistStellarWarp(n * 2.9) * 1.75;
  p += .18 * sin(n.yzx * 4.1 + n.zxy * 1.8);
  float broad = artistStellarNoise(p * .68);
  float meso = artistStellarNoise(p * 2.05 + artistStellarWarp(p * .75) * .9);
  float fine = artistStellarNoise(p * 5.3);
  float footprint = max(length(fwidth(n)) * 31., .001);
  float detailFade = 1. - smoothstep(.22, .95, footprint);
  float mottling = .77 * meso + .23 * mix(.5, fine, detailFade);
  float ridge = 1. - abs(artistStellarNoise(p * 1.35 + broad * 1.8) * 2. - 1.);
  ridge = pow(ridge, 7.) * smoothstep(.48, .72, broad);
  return vec3(broad, mottling, ridge);
}
`;

const COLOR_TREATMENT = /* glsl */`
vec3 artistStellarN = normalize(vArtistStellarPosition + vec3(.00001));
vec3 artistFluidN = mix(artistStellarN,artistCoreFluid(artistStellarN),uStellarCore);
vec3 artistStellarF = artistStellarField(artistFluidN);
float artistStellarS = clamp(uStellarStrength*mix(1.,2.,uStellarCore), 0., 1.);
float artistStellarGranules = mix(smoothstep(.28, .74, artistStellarF.y),
  .30 + .50 * artistStellarF.x + .20 * artistStellarF.y, uStellarCore);
float artistStellarContrast = .90 + .19 * artistStellarGranules + .10 * (artistStellarF.x - .5);
diffuseColor.rgb *= mix(1., artistStellarContrast, artistStellarS);
diffuseColor.rgb *= mix(vec3(1.), vec3(1.03, .93, .81), uStellarCore * artistStellarS);
// Darker seams are soft mottling, rather than a white cellular wire pattern.
vec3 artistStellarCool = diffuseColor.rgb * vec3(.72, .90, 1.03);
vec3 artistStellarWarm = diffuseColor.rgb * vec3(1.08, .79, .63);
vec3 artistStellarShade = mix(artistStellarCool, artistStellarWarm, uStellarCore);
diffuseColor.rgb = mix(diffuseColor.rgb, artistStellarShade,
  artistStellarS * (1. - artistStellarGranules) * .12);
float artistStellarHeight = .30 * artistStellarF.y + .70 * artistStellarF.x;
// Broad, uninterrupted hot flow lanes: neither cellular outlines nor sharp
// relief. A few gated hot regions supply contrast against restrained dark seams.
float artistStellarCorePhase = artistFluidN.x * 7.0 + artistFluidN.y * 4.6
  + 2.2 * sin(artistFluidN.z * 3.2 + artistFluidN.y * 2.)
  + 3.8 * (artistStellarF.x - .5);
float artistStellarCoreFlow = .5 + .5 * sin(artistStellarCorePhase);
float artistStellarCoreSeam = 1.-smoothstep(.10,.40,artistStellarCoreFlow);
float artistStellarCoreHot = smoothstep(.68,.94,artistStellarCoreFlow)*(.35+.65*artistStellarF.x);
float artistStellarCoreThread = smoothstep(.25,.80,artistStellarCoreFlow);
vec3 artistStellarCorePalette = mix(vec3(.43,.10,.025),vec3(.96,.38,.095),.20+.68*artistStellarCoreFlow);
artistStellarCorePalette = mix(artistStellarCorePalette,vec3(1.,.57,.19),artistStellarCoreHot*.26);
float artistCoreGrain=artistStellarNoise(artistFluidN*19.+artistStellarWarp(artistFluidN*5.)*2.1);
artistStellarCorePalette *= .91+.18*artistCoreGrain;
diffuseColor.rgb = mix(diffuseColor.rgb,artistStellarCorePalette,uStellarCore*artistStellarS*.88);

`;

const NORMAL_TREATMENT = /* glsl */`
// Derivative bump changes lighting only. The silhouette and scientific geometry
// (including the tidal surface and L1 registration) remain exactly unchanged.
vec3 artistStellarDx = dFdx(-vViewPosition);
vec3 artistStellarDy = dFdy(-vViewPosition);
vec3 artistStellarRx = cross(artistStellarDy, normal);
vec3 artistStellarRy = cross(normal, artistStellarDx);
float artistStellarDet = dot(artistStellarDx, artistStellarRx);
float artistStellarObjectPerView = max(length(fwidth(vArtistStellarPosition)), .00001)
  / max(length(fwidth(vViewPosition)), .00001);
float artistStellarRelief = artistStellarHeight * length(vArtistStellarPosition)
  / max(artistStellarObjectPerView, .00001) * mix(.0028, .0007, uStellarCore) * artistStellarS;
vec3 artistStellarGradient = sign(artistStellarDet)
  * (dFdx(artistStellarRelief) * artistStellarRx + dFdy(artistStellarRelief) * artistStellarRy);
normal = normalize(abs(artistStellarDet) * normal - artistStellarGradient + normal * .00000001);
`;

const EMISSION_TREATMENT = /* glsl */`
float artistStellarFacing = abs(dot(normalize(normal), normalize(vViewPosition)));
float artistStellarLimb = pow(1. - artistStellarFacing, 2.4);
// A restrained, colour-preserving limb and sparse local filaments. Existing
// Eddington emissive settings are retained and receive the same surface mottling.
vec3 artistStellarGlowTint = normalize(diffuse + vec3(.001));
vec3 artistStellarRidgeTint = mix(artistStellarGlowTint, vec3(1., .59, .24), uStellarCore * .35);
float artistStellarGlow = (.024 * artistStellarF.z + .020 * artistStellarLimb)
  * mix(.72, 1., uStellarTheme) * artistStellarS;
totalEmissiveRadiance *= mix(1., .74 + .52 * artistStellarGranules, artistStellarS);
totalEmissiveRadiance += artistStellarRidgeTint * artistStellarGlow;
// Artist heat texture is independent of the existing luminosity-class fields;
// their material.emissive and emissiveIntensity values are never overwritten.
vec3 artistStellarCoreHeatTint = mix(vec3(1., .35, .035), vec3(1.06, .64, .24), artistStellarCoreHot);
float artistStellarCoreHeat = .025 + .055 * artistStellarCoreThread + .035 * artistStellarCoreHot;
totalEmissiveRadiance += artistStellarCoreHeatTint * artistStellarCoreHeat * uStellarCore * artistStellarS;
diffuseColor.rgb *= 1. - artistStellarS * artistStellarLimb * mix(.17, .10, uStellarCore);
`;

/**
 * Enhance a Standard/Physical material without textures or geometry changes.
 * Set userData.stellarSurfaceUniforms.uStellarStrength.value to zero to mute it.
 * Repeated calls update parameters without stacking shader injections. Shader
 * callbacks obtain uniforms from `this`, preserving independently cloned stars.
 */
export function enhanceStellarMaterial(material, { THREE, strength = .5, core = false, theme = 'dark' } = {}) {
  if (!material?.isMeshStandardMaterial || !THREE) return material;
  // Black holes retain their deliberately dark, untextured materials.
  if (material.color && material.color.r + material.color.g + material.color.b < .025) return material;
  const amount = Number.isFinite(Number(strength)) ? Math.max(0, Math.min(1, Number(strength))) : .5;
  if (material.userData.stellarSurfaceUniforms) {
    material.userData.stellarSurfaceUniforms.uStellarStrength.value = amount;
    material.userData.stellarSurfaceUniforms.uStellarCore.value = core ? 1 : 0;
    material.userData.stellarSurfaceUniforms.uStellarTheme.value = theme === 'dark' ? 1 : 0;
    material.userData.stellarSurfaceStrength = amount;
    return material;
  }
  const previousCompile = material.onBeforeCompile;
  material.userData.stellarSurfaceStrength = amount;
  material.userData.stellarSurfaceUniforms = {
    uStellarStrength: { value: amount },
    uStellarCore: { value: core ? 1 : 0 },
    uStellarTheme: { value: theme === 'dark' ? 1 : 0 },
    uStellarTime: { value: 0 },
    uStellarDynamo: { value: 1 }
  };
  material.userData.artistTexture = 'Domain-warped artist granulation and shallow shading relief; not a physical field.';
  material.roughness = Math.max(material.roughness, core ? .94 : .9);
  material.metalness = Math.min(material.metalness, .015);
  if ('clearcoat' in material) material.clearcoat = 0;
  if ('specularIntensity' in material) material.specularIntensity = Math.min(material.specularIntensity, core ? .08 : .14);
  material.onBeforeCompile = function(shader, renderer) {
    previousCompile.call(this, shader, renderer);
    Object.assign(shader.uniforms, this.userData.stellarSurfaceUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vArtistStellarPosition;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvArtistStellarPosition = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAGMENT_DECLARATIONS)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + COLOR_TREATMENT)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + artistStellarS * (.06 - .10 * artistStellarGranules), .62, 1.);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + NORMAL_TREATMENT)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + EMISSION_TREATMENT);
  };
  material.customProgramCacheKey = () => PROGRAM_KEY;
  material.needsUpdate = true;
  return material;
}
