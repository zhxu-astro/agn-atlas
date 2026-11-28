// Each image is a local copy of the observatory's released image or spectrum.
export const OBSERVATIONS = [
  {
    id: 'm87',
    object: 'M87*',
    headline: 'Measuring a ring at the heart of M87',
    image: 'assets/observations/m87-eht.webp',
    alt: 'A broad orange ring surrounds a darker center. The lower half of the ring is brighter.',
    credit: 'EHT Collaboration (CC BY 4.0) · Resized and converted to WebP for display',
    imageSource: 'https://www.eso.org/public/images/eso1907a/',
    caption: 'The Event Horizon Telescope combined radio signals recorded in April 2017 to reconstruct this image. Orange marks stronger radio emission.',
    measurements: [
      {label: 'Observing run', value: 'April 2017'},
      {label: 'Wavelength', value: '1.3 mm'},
      {label: 'Ring diameter', value: '42 ± 3 μas'}
    ],
    observation: 'Independent reconstructions recovered a nearly circular ring with a brighter southern edge. Its apparent diameter spans just 42 millionths of an arcsecond.',
    inference: 'The dark center and bright rim agree with models of light from hot plasma bending around a supermassive black hole. Motion of the emitting plasma can account for the difference in brightness around the ring.',
    limit: 'The measurement gives the size of the emission ring. The event horizon lies inside it, and the distant dust and gas in the atlas extend far beyond this field of view.',
    sources: [
      {label: 'EHT Collaboration · ring measurement', url: 'https://doi.org/10.3847/2041-8213/ab0ec7'},
      {label: 'EHT · calibrated 2017 radio data', url: 'https://dc.cyverse.org/dataset/first_m87_eht_results_calibrated_data'},
      {label: 'Image license · CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/'}
    ],
    modes: ['agn', 'disk']
  },
  {
    id: 'ngc1068',
    object: 'NGC 1068',
    headline: 'Warm dust hides the nucleus of Messier 77',
    image: 'assets/observations/ngc1068-dust.webp',
    alt: 'A bright diagonal patch of thermal infrared emission fades into a fainter southern extension. A black dot and white ellipses mark inferred positions.',
    credit: 'ESO/Jaffe, Gámez-Rosas et al. (CC BY 4.0) · Resized and converted to WebP for display',
    imageSource: 'https://www.eso.org/public/images/eso2203b/',
    caption: 'MATISSE combined infrared light from four telescopes to map warm dust in this Seyfert 2 nucleus. ESO added the black dot at the inferred black-hole position and the ellipses to outline the inner ring and extended disk.',
    measurements: [
      {label: 'VLTI observing runs', value: 'Sep 2018 & Nov 2019'},
      {label: 'Northern feature', value: '25 × 12 mas'},
      {label: 'Projected size at 14.4 Mpc', value: '1.7 × 0.9 pc'}
    ],
    observation: 'At wavelengths near 4 micrometers, the northern emission follows an incomplete ellipse. Fainter emission extends south. Comparing several infrared bands reveals where cooler dust absorbs light from hotter material.',
    inference: 'Comparing the dust map with radio measurements places the active nucleus behind a thick band of dust. This offers a direct comparison with the obscured viewing angle in the atlas.',
    limit: 'The interferometer measures brightness projected on the sky. The depth of the dust and the exact position of the hidden black hole depend on how the infrared and radio maps are aligned.',
    sources: [
      {label: 'Gámez Rosas et al. · infrared imaging', url: 'https://doi.org/10.1038/s41586-021-04311-7'},
      {label: 'MATISSE team · reduced observing data', url: 'https://github.com/VioletaGamez/NGC1068_MATISSE'},
      {label: 'Image license · CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/'}
    ],
    modes: ['agn', 'tides', 'inflated']
  },
  {
    id: 'ngc4151',
    object: 'NGC 4151',
    headline: 'Gas around an active nucleus',
    alt: 'A bright white nucleus lies at the center of a blue oval. A broad red ring surrounds it, with scattered yellow knots along its edges.',
    credit: 'X-ray: NASA/CXC/CfA/J. Wang et al. · Optical: Isaac Newton Group of Telescopes, La Palma/Jacobus Kapteyn Telescope · Radio: NSF/NRAO/VLA',
    imageSource: 'https://chandra.harvard.edu/photo/2011/n4151/',
    caption: 'Chandra maps X-rays in blue. The Jacobus Kapteyn Telescope maps Hα emission from ionized hydrogen in yellow. The Very Large Array maps neutral hydrogen in red.',
    measurements: [
      {label: 'Chandra ACIS observations', value: '27 & 29 Mar 2008'},
      {label: 'Composite field', value: '3 arcmin across · 3600 × 3600 source pixels'},
      {label: 'Gemini outflow velocities', value: '−600 to +600 km/s along the line of sight'}
    ],
    observation: 'Diffuse X-rays fill a cavity in the neutral hydrogen and extend about 2 kpc from the nucleus. Separate Gemini near-infrared spectra resolve gas moving toward and away from us in the inner few hundred parsecs.',
    inference: 'The spectra reveal an outflow along two cones on opposite sides of the nucleus. Farther out, the diffuse X-rays could come from gas heated by an outflow or from gas recombining after an earlier burst of ionizing radiation.',
    limit: 'The atlas uses a pair of cones to illustrate gas illuminated by an active nucleus. This composite shows the surrounding galaxy on kiloparsec scales. Individual stars in the nuclear accretion disk are unresolved.',
    sources: [
      {label: 'Chandra · composite image and observing log', url: 'https://chandra.harvard.edu/photo/2011/n4151/'},
      {label: 'Wang et al. · diffuse X-rays in the hydrogen cavity', url: 'https://arxiv.org/abs/1007.4472'},
      {label: 'Storchi-Bergmann et al. · Gemini gas kinematics', url: 'https://doi.org/10.1111/j.1365-2966.2009.15962.x'}
    ],
    modes: ['overview', 'growth', 'merger', 'compact']
  }
];
