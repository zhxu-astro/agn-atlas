// Schematic luminosity / Eddington metadata. No measured L or M is encoded.
export const EDDINGTON_SUN = 1.26e38; // erg/s per Msun, pure ionized H, electron scattering
export const SOLAR_LUMINOSITY = 3.828e33; // erg/s

export const CLASSES = {
  negligible: { label: 'Photon pressure negligible', short: '< 0.01', color: '#6f9baa', description: 'L/L_Edd < 0.01; the envelope is not Eddington-limited.' },
  sub: { label: 'Sub-Eddington', short: '0.01–0.3', color: '#7fe0dd', description: 'Radiation pressure matters, but the star is not at the limit.' },
  near: { label: 'Near-Eddington', short: '0.3–1', color: '#ffd08a', description: 'Low-density envelope / strong wind; a schematic near-limit state.' },
  super: { label: 'Above the limit', short: '> 1', color: '#ff9d7a', description: 'Not drawn as a steady spherical state; inhomogeneous outflows can exceed the limit.' },
  transient: { label: 'Transient / not steady', short: '—', color: '#f0a07a', description: 'Shock or collision stage; L/L_Edd is not a steady-state label.' }
};

export const LUMINOSITY = {
  balance: { label: 'Accretion star', kind: 'star', mass: 8, logL: 3.30, teff: 7200 },
  immortal: { label: 'Immortal star', kind: 'star', mass: 20, logL: 4.20, teff: 9500 },
  metamorphic: { label: 'Metamorphic star', kind: 'star', mass: 60, logL: 5.30, teff: 22000 },
  hpoor: { label: 'H-poor star', kind: 'star', mass: 100, logL: 5.80, teff: 30000 },
  rejuvenated: { label: 'Rejuvenated star', kind: 'star', mass: 150, logL: 6.20, teff: 35000 },
  runaway_hrich_1: { label: 'H-rich fragment', kind: 'star', mass: 100, logL: 5.80, teff: 28000 },
  runaway_hrich_2: { label: 'H-rich fragment', kind: 'star', mass: 100, logL: 5.80, teff: 28000 },
  runaway_hrich_3: { label: 'H-rich fragment', kind: 'star', mass: 100, logL: 5.80, teff: 28000 },
  tidal_compact: { label: 'Compact tidal star', kind: 'star', mass: 100, logL: 5.80, teff: 30000 },
  tidal_inflated: { label: 'Inflated envelope', kind: 'star', mass: 100, logL: 6.35, teff: 6200 },
  compact: { label: 'BH/NS mini disk', kind: 'bh_disk', mass: 10, gamma: 0.55, teff: 12000 },
  smbh_disk: { label: 'AGN accretion disk', kind: 'agn_disk', mass: 1e8, gamma: 0.10, teff: 30000 },
  star_bh_collision: { label: 'Star–BH collision', kind: 'transient', gamma: null, teff: 20000 },
  bound_envelope: { label: 'Bound envelope', kind: 'transient', gamma: null, teff: 9000 },
  unstable_envelope: { label: 'Unstable envelope', kind: 'transient', gamma: null, teff: 18000 },
  asset_growth: { label: 'Growing star', kind: 'star', mass: 100, logL: 5.80, teff: 28000 },
  asset_merger_poor: { label: 'Merger progenitor', kind: 'star', mass: 20, logL: 4.20, teff: 9000 },
  asset_merger_rich: { label: 'Merger progenitor', kind: 'star', mass: 60, logL: 5.30, teff: 20000 },
  asset_merger_remnant: { label: 'Merger remnant', kind: 'star', mass: 100, logL: 6.25, teff: 32000 },
  asset_tidal_inflated: { label: 'Inflated envelope', kind: 'star', mass: 100, logL: 6.35, teff: 6200 },
  low_mass_bh_bound: { label: 'Bound envelope', kind: 'transient', gamma: null, teff: 9000 },
  higher_mass_bh_unstable: { label: 'Unstable envelope', kind: 'transient', gamma: null, teff: 18000 },
  asset_bh_envelope: { label: 'Bound envelope', kind: 'transient', gamma: null, teff: 9000 }
};

for (const meta of Object.values(LUMINOSITY)) {
  if (meta.kind === 'star' && Number.isFinite(meta.logL) && Number.isFinite(meta.mass)) {
    meta.gamma = (Math.pow(10, meta.logL) * SOLAR_LUMINOSITY) / (EDDINGTON_SUN * meta.mass);
  }
}

export function eddingtonClass(gamma) {
  if (gamma === null || gamma === undefined || !Number.isFinite(gamma)) return 'transient';
  if (gamma < 0.01) return 'negligible';
  if (gamma < 0.3) return 'sub';
  if (gamma < 1) return 'near';
  return 'super';
}

export function eddingtonLuminosity(mass) { return EDDINGTON_SUN * mass; }
export function luminositySolar(meta) {
  if (Number.isFinite(meta.logL)) return Math.pow(10, meta.logL);
  if (Number.isFinite(meta.gamma) && Number.isFinite(meta.mass)) return (meta.gamma * EDDINGTON_SUN * meta.mass) / SOLAR_LUMINOSITY;
  return null;
}
export function luminosityErg(meta) { const l = luminositySolar(meta); return l === null ? null : l * SOLAR_LUMINOSITY; }
export function eddingtonRatio(meta) { return meta.gamma === null || meta.gamma === undefined ? null : meta.gamma; }
export function classFor(meta) { return eddingtonClass(meta.gamma); }

export function haloColor(meta) {
  const teff = meta.teff || 7000;
  if (teff >= 30000) return [205, 238, 255];
  if (teff >= 18000) return [170, 225, 250];
  if (teff >= 10000) return [255, 235, 195];
  if (teff >= 7000) return [255, 210, 160];
  return [255, 178, 130];
}

export function haloOpacity(meta) {
  const c = classFor(meta);
  if (c === 'negligible') return 0.055;
  if (c === 'sub') return 0.075 + Math.min(0.05, (meta.gamma || 0) * 0.16);
  if (c === 'near') return 0.15 + Math.min(0.08, (meta.gamma || 0) * 0.07);
  if (c === 'super') return 0.24;
  return 0.12;
}

export function haloScale(meta, radius) {
  const c = classFor(meta);
  const base = radius > 0 ? radius : 0.4;
  if (c === 'negligible') return base * 2.4;
  if (c === 'sub') return base * (3.0 + (meta.gamma || 0) * 2.0);
  if (c === 'near') return base * 4.2;
  if (c === 'super') return base * 5.0;
  return base * 2.8;
}

export function isSteady(meta) { return classFor(meta) !== 'transient'; }
