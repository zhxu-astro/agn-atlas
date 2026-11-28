// Geometry stays in fixed world units. The existing lens image has a Schwarzschild
// critical impact parameter b = sqrt(27) GM/c² and a 1.05-world-unit shadow radius.
// IAU 2015 B3 nominal solar mass parameter; IAU 2012 B2 au; exact parsec definition.
import { Group, Vector3 } from '../vendor/three.module.js';
import { AGN_DISK_OUTER_RS } from './blackhole_effects.js';

const SOLAR_GM = 1.3271244e20;       // m³ s⁻²
const C = 299792458;                // m s⁻¹
const AU = 149597870700;             // m
const AU_PER_PC = 648000 / Math.PI;
const LIGHT_DAY_AU = C * 86400 / AU;
const massSolar = 1e8;
const rgAU = massSolar * SOLAR_GM / (C * C) / AU;
const rgPerWorld = Math.sqrt(27) / 1.05;
const auPerWorld = rgAU * rgPerWorld;
const pcPerWorld = auPerWorld / AU_PER_PC;

const blrPc = .03;                  // Assumed Hβ characteristic (lag) radius
const torusPc = 1;                  // Adopted outer cylindrical dust radius
const nlrPc = 100;                  // Adopted outer 3D extent of ionized clouds
const startDistance = 300 / pcPerWorld;
const endDistance = 90 / rgPerWorld;
const flightPath = Object.freeze({
  startDistance, endDistance,
  // Accumulate almost six decades in log radius. Remain above the torus until
  // safely within its polar opening, then lower the view across the inner disk.
  cruiseDistance: 5 / pcPerWorld, descentDistance: .16 / pcPerWorld,
  startElevation: 32, cruiseElevation: 61, endElevation: 15,
  cavityRadius: .28 / pcPerWorld, dustOuterRadius: 1.1 / pcPerWorld,
  dustClearHeight: .66 / pcPerWorld
});
export const AGN_SCALES = Object.freeze({
  massSolar, rgAU, rgPerWorld, auPerWorld, pcPerWorld, startDistance, endDistance,
  blrPc, torusPc, nlrPc, flightPath,
  lightDaysPerPc: AU_PER_PC / LIGHT_DAY_AU,
  shadowRadiusWorld: 1.05, shadowRadiusRg: Math.sqrt(27),
  diskInnerRg: 6, diskOuterRg: 2*AGN_DISK_OUTER_RS
});

const calibrated = new WeakMap();
const localPoint = new Vector3();
const cameraPoint = new Vector3();

function carrierFor(part, factor) {
  const carrier = new Group();
  carrier.name = part.name + '_scale';
  carrier.scale.setScalar(factor);
  part.parent.add(carrier);
  carrier.add(part);
  return carrier;
}

export function calibrateAGNEnvironment(environment) {
  if (calibrated.has(environment)) return;
  const {agn_blr:blr, agn_torus:torus, agn_nlr:nlr, agn_host:host} = environment.parts;
  // Default model radii are in the meshes' own coordinate system, before the
  // artist edits the separate child transform. Use the NLR generator's 3D bound.
  const blrRadius = blr.userData.characteristicRadius;
  const torusRadius = torus.userData.outerRadius;
  const nlrRadius = nlr.userData.outerRadius;
  if (![blrRadius, torusRadius, nlrRadius].every(r => Number.isFinite(r) && r > 0)) {
    throw new Error('Physical AGN calibration requires positive reference radii for the three gas layers.');
  }
  for (const [part,localRadius,physicalPc,definition] of [
    [blr,blrRadius,blrPc,'H-beta characteristic radius'],
    [torus,torusRadius,torusPc,'outer cylindrical radius'],
    [nlr,nlrRadius,nlrPc,'outer three-dimensional radius']
  ]) {
    carrierFor(part,physicalPc / (localRadius * pcPerWorld));
    part.userData.physicalReference = {definition,localRadius,radiusPc:physicalPc};
  }
  // Match the outer composition once. Keeping this carrier fixed in world
  // coordinates preserves the different parallaxes throughout the flight.
  carrierFor(host,startDistance / 340);
  host.userData.contextOnly = true;
  host.userData.physicalMeaning = 'Uncalibrated sky background, excluded from physical distance measurements.';
  environment.group.userData.physicalScale = {
    massSolar, pcPerWorld, auPerWorld, rgPerWorld,
    lightDaysPerPc:AGN_SCALES.lightDaysPerPc, calibratedLayers:['agn_torus','agn_blr','agn_nlr'],
    fiducialRadiiPc:{blrCharacteristic:blrPc,torusOuter:torusPc,nlrOuter:nlrPc}
  };
  calibrated.set(environment,{blr,torus,nlr,lod:{torus:0,blr:0,nlr:0}});
}

export function updatePhysicalView({camera,environment,distance}) {
  const sceneScale = calibrated.get(environment);
  if (!sceneScale) throw new Error('Calibrate the AGN environment before rendering in physical units.');
  const d = Math.max(.001,distance);
  const near = Math.max(.018,d / 1400);
  const far = 1.08 * (d + 1480 * Math.hypot(1,d / 340));
  if (camera.near !== near || camera.far !== far) {
    camera.near=near;camera.far=far;camera.updateProjectionMatrix();
  }
  camera.getWorldPosition(cameraPoint);
  for(const key of ['torus','blr','nlr']) {
    // worldToLocal includes the editable roots and the calibration carrier, so
    // translation, scale and rotation in the inspector also affect LOD correctly.
    sceneScale.lod[key] = sceneScale[key].worldToLocal(localPoint.copy(cameraPoint)).length();
  }
  return sceneScale.lod;
}

function distanceNumber(value) {
  if(value === 0) return '0';
  return Number(value.toPrecision(3)).toLocaleString('en-US',{maximumFractionDigits:6});
}

// Illustrated flight distances select a subject. Its caption describes the
// reference model's emitting or obscuring material, independent of the camera.
const blrLightDays = Math.round(blrPc * AGN_SCALES.lightDaysPerPc);
const lightYearsPerPc = AGN_SCALES.lightDaysPerPc / 365.25;
const {diskInnerRg, diskOuterRg} = AGN_SCALES;
const diskRadiusText = `Emitting radii ${diskInnerRg}–${diskOuterRg} gravitational radii (≈ ${(diskInnerRg * rgAU).toFixed(1)}–${Math.round(diskOuterRg * rgAU)} AU)`;

const illustratedDiskDistance = 24, physicalDiskDistanceRg = 300;
export function innerGasWeight(distance, physical) {
  const d = physical ? distance * rgPerWorld : distance;
  const inner = physical ? physicalDiskDistanceRg : illustratedDiskDistance;
  const outer = physical ? 2 * inner : 46;
  const t = Math.min(1, Math.max(0, (d - inner) / (outer - inner)));
  return 1 - t * t * (3 - 2 * t);
}

export function describeIllustratedView(distance, inclination) {
  if (distance > 130) {
    return {region:'Narrow-line region', distanceText:`Outer extent ≈ ${nlrPc} pc (${Math.round(nlrPc * lightYearsPerPc)} light-years)`};
  }
  if (distance > 47) {
    const region = inclination < 46 ? 'Dusty torus · polar view' : 'Dusty torus';
    return {region, distanceText:`Outer radius ≈ ${torusPc} pc (${(torusPc * lightYearsPerPc).toFixed(1)} light-years)`};
  }
  if (distance > illustratedDiskDistance) {
    return {region:'Broad-line region', distanceText:`Hβ lag radius ≈ ${blrPc} pc (${blrLightDays} light-days)`};
  }
  return {region:'Inner accretion disk', distanceText:diskRadiusText};
}

export function describePhysicalRadius(distance) {
  const d=Math.max(0,distance),pc=d*pcPerWorld,au=d*auPerWorld,rg=d*rgPerWorld;
  const region=pc>100?'Outer nucleus':pc>8?'Narrow-line region scale':pc>2?'Parsec-scale nucleus':pc>.12?'Dusty torus scale':pc>.002?'Broad-line region scale':rg>physicalDiskDistanceRg?'Inner disk approach':'Inner accretion disk';
  const distanceText=pc>=.01?distanceNumber(pc)+' pc':distanceNumber(au)+' AU · '+distanceNumber(rg)+' r_g';
  return {pc,au,rg,region,distanceText};
}
