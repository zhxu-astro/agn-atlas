// Sky beyond the nuclear camera's far plane still projects at its true angle.
// Clamp only depth, so the foreground keeps its normal clipping and occlusion.
const skyDepth = 'gl_Position.z = min(gl_Position.z, gl_Position.w);';

function randomGenerator(seed) {
  return () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
}

const starVertex = `
  attribute float diameter;
  attribute float flux;
  uniform float heightPx;
  varying vec3 tint;
  varying float power;
  void main() {
    vec4 eye = modelViewMatrix * vec4(position, 1.);
    gl_Position = projectionMatrix * eye;
    ${skyDepth}
    float angular = heightPx * .5 * projectionMatrix[1][1] / max(1., -eye.z);
    float intrinsic = diameter * length(modelMatrix[0].xyz) * angular;
    gl_PointSize = clamp(2.8 + intrinsic * 3.1, 2.8, 31.);
    power = flux * clamp(.35 + intrinsic * .85, .34, 1.35);
    tint = color;
  }
`;
const starFragment = `
  uniform float gain;
  varying vec3 tint;
  varying float power;
  void main() {
    vec2 p = 2. * gl_PointCoord - 1.;
    float rr = dot(p,p);
    if (rr > 1.) discard;
    float core = exp(-rr*22.);
    float halo = exp(-rr*6.8);
    float response = power * (1.20*core + .23*halo);
    float alpha = clamp(response*gain,0.,.98);
    if(alpha < .004) discard;
    gl_FragColor = vec4(tint * (1.+core*.40),alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const galaxyVertex = `
  varying vec3 surfacePoint;
  void main(){
    surfacePoint=position;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    ${skyDepth}
  }
`;
// Integrate stellar light and extinction through a tilted population of stars.
// The foreground of an inclined spiral attenuates the inner bulge.
const galaxyFragment = `
  varying vec3 surfacePoint;
  uniform vec3 eyeLocal;
  uniform vec3 bulgeColor,armColor,oldColor,knotColor;
  uniform float seed,spiral,handed,twist,gain,intensity;
  float column(float y,float halfStep,float h){
    float a=y-halfStep,b=y+halfStep;
    return h*(sign(b)*(1.-exp(-abs(b)/h))-sign(a)*(1.-exp(-abs(a)/h)))/(2.*halfStep);
  }
  float hash3(vec3 p) {
    p = fract(p*.1031);
    p += dot(p,p.yxz+33.33);
    return fract((p.x+p.y)*p.z);
  }
  float cloud(vec3 p) {
    vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    vec2 o=vec2(0.,1.);
    return mix(mix(mix(hash3(i+o.xxx),hash3(i+o.yxx),f.x),mix(hash3(i+o.xyx),hash3(i+o.yyx),f.x),f.y),
               mix(mix(hash3(i+o.xxy),hash3(i+o.yxy),f.x),mix(hash3(i+o.xyy),hash3(i+o.yyy),f.x),f.y),f.z);
  }
  void main(){
    vec3 ray=normalize(surfacePoint-eyeLocal);
    vec3 a=(-vec3(1.06,.50,1.06)-eyeLocal)/ray,b=(vec3(1.06,.50,1.06)-eyeLocal)/ray;
    vec3 lo=min(a,b),hi=max(a,b);
    float t0=max(0.,max(max(lo.x,lo.y),lo.z)),t1=min(min(hi.x,hi.y),hi.z);
    if(t0>=t1)discard;
    vec3 light=vec3(0.);
    float transmission=1.;
    const int steps=34;
    float dt=(t1-t0)/float(steps), halfStep=max(.0001,abs(ray.y)*dt*.5);
    for(int i=0;i<steps;i++){
      vec3 p=eyeLocal+ray*(t0+(float(i)+.5)*dt);
      float r=length(p.xz);
      float shell=1.-smoothstep(.82,1.02,r);
      if(shell<.001)continue;
      float bulgeR=length(vec3(p.x,p.y*(spiral>.5?1.4:1.),p.z));
      float bulge=spiral>.5 ? 23.*exp(-bulgeR*36.)+4.8*exp(-bulgeR*17.)+.82*exp(-bulgeR*8.8) : 7.*exp(-bulgeR*13.)+1.55*exp(-bulgeR*5.8);
      float population=bulge, dust=0.;
      vec3 emission=bulge*mix(oldColor,bulgeColor,exp(-bulgeR*3.5))*(1.+1.9*exp(-bulgeR*18.));
      if(spiral>.5){
        float rawAngle=atan(p.z,p.x);
        float phi=handed*rawAngle-twist*log(1.+r*6.)+.26*sin(rawAngle+r*3.7+seed);
        phi+=.11*sin(3.*rawAngle+r*12.+seed)+.08*sin(5.*rawAngle-r*9.);
        float ridge=.5+.5*cos(2.*phi+seed);
        // The two main arms break and bifurcate through a patchy young population.
        float irregular=cloud(vec3(p.xz*(8.+seed*.12),seed))*.65+cloud(vec3(p.xz*31.,seed+7.))*.35;
        float oldDisk=exp(-r*3.6)*column(p.y,halfStep,.039+.020*r)*shell;
        float youngLayer=column(p.y-.008*sin(r*12.+rawAngle),halfStep,.016);
        float arms=pow(ridge,5.)*youngLayer*exp(-r*2.4)*smoothstep(.08,.24,r)*shell;
        arms*=.44+2.30*irregular*irregular;
        float spurPhase=2.*phi+seed+1.45+.82*sin(2.*rawAngle+seed)+1.7*r;
        float spurs=pow(.5+.5*cos(spurPhase),8.)*smoothstep(.40,.71,irregular);
        arms+=.58*spurs*youngLayer*exp(-2.35*r)*smoothstep(.14,.34,r)*shell;
        float granular=cloud(vec3(p.xz*78.,seed+13.));
        float knots=arms*smoothstep(.54,.74,irregular*.65+granular*.35);
        float lane=pow(.5+.5*cos(2.*phi+seed+.65),8.);
        dust=(.30+lane*1.6)*(.30+irregular)*column(p.y,halfStep,.019)*exp(-r*2.6)*smoothstep(.055,.19,r)*shell;
        population+=oldDisk*1.52+arms*7.0+knots*3.2;
        emission+=oldDisk*1.52*oldColor+arms*7.*armColor*(.74+.52*granular)+knots*3.2*knotColor;
      }
      float absorption=(population*.93+dust*(spiral>.5?6.:0.))*dt*intensity;
      float opacity=1.-exp(-absorption);
      light+=transmission*opacity*emission/max(.0001,population*.93+dust*6.);
      transmission*=1.-opacity;
    }
    float alpha=1.-transmission;
    if(alpha*gain<.0035)discard;
    gl_FragColor=vec4(light/max(.0001,alpha),clamp(alpha*gain,0.,1.));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createAGNSky({THREE,theme='dark'}){
  const dark=theme==='dark';
  const group=new THREE.Group();group.name='resolved_sky';
  const innerGas=createInnerGas(THREE,dark);
  const diffuseHost=createDiffuseHost(THREE,theme);group.add(diffuseHost);
  const random=randomGenerator(305957);
  const gaussian=()=>Math.sqrt(-2*Math.log(Math.max(1e-8,random())))*Math.cos(2*Math.PI*random());
  const unit=()=>{
    const y=random()*2-1,a=random()*Math.PI*2,s=Math.sqrt(1-y*y);
    return new THREE.Vector3(s*Math.cos(a),y,s*Math.sin(a));
  };
  const colors=(...values)=>values.map(value=>new THREE.Color(value));
  const starColors=dark?colors('#b7d9ff','#d6e5f8','#fff2db','#ffc686','#99baff'):colors('#4f718a','#55737c','#726451','#996741','#54688a');
  const pos=[],tints=[],diameters=[],strengths=[];
  function putStar(point,brightnessScale=1){
    const s=random();
    const index=s<.26?0:s<.64?1:s<.90?2:s<.97?3:4;
    const tint=starColors[index],lum=Math.pow(random(),5.4);
    pos.push(point.x,point.y,point.z);tints.push(tint.r,tint.g,tint.b);
    const rare=random()>.994;
    diameters.push(rare?3.9+random()*2.9:.16+lum*1.30);
    strengths.push(brightnessScale*(rare?1.1:.36+lum*.58));
  }
  for(let i=0;i<8200;i++)putStar(unit().multiplyScalar(500+random()*590));
  for(let i=0;i<3100;i++){
    const p=unit().multiplyScalar(80+Math.sqrt(random())*630);
    p.y*=.38+random()*.30;putStar(p,.86);
  }
  // Two loose associations intersect the illustrated flight. Their individual
  // members keep their world positions as the observer passes between them.
  const flightClusters=[new THREE.Vector3(121,172,159),new THREE.Vector3(49,122,76)];
  for(let family=0;family<42;family++){
    const center=flightClusters[family]??unit().multiplyScalar(180+random()*550);
    const spread=16+random()*24;
    for(let i=0;i<28;i++)putStar(center.clone().add(new THREE.Vector3(gaussian()*spread,gaussian()*spread*.62,gaussian()*spread)),.66);
  }
  const starsGeo=new THREE.BufferGeometry();
  const attribute=(values,n)=>new THREE.Float32BufferAttribute(values,n);
  starsGeo.setAttribute('position',attribute(pos,3));starsGeo.setAttribute('color',attribute(tints,3));
  starsGeo.setAttribute('diameter',attribute(diameters,1));starsGeo.setAttribute('flux',attribute(strengths,1));
  const starMaterial=new THREE.ShaderMaterial({
    vertexShader:starVertex,fragmentShader:starFragment,uniforms:{gain:{value:1},heightPx:{value:780}},
    transparent:true,depthWrite:false,depthTest:true,vertexColors:true
  });
  const stars=new THREE.Points(starsGeo,starMaterial);stars.name='resolved_host_and_halo_stars';stars.renderOrder=-60;group.add(stars);
  const drawSize=new THREE.Vector2();
  stars.onBeforeRender=renderer=>{renderer.getDrawingBufferSize(drawSize);starMaterial.uniforms.heightPx.value=drawSize.y;};

  const proxy=new THREE.BoxGeometry(2.12,1.00,2.12),galaxies=[];
  const palette=dark?colors('#ffdda5','#9cb8e4','#c0997e','#de9cb1'):colors('#b67537','#628198','#a88c75','#997d91');
  const makeGalaxy=(point,radius,inclination,roll,spiral,intensity,viewer)=>{
    const id=galaxies.length;
    const seed=random()*6.28,handed=random()>.48?-1:1,twist=2.03+random()*.84;
    const youngColor=palette[1].clone().lerp(palette[2],inclination>1.1?.26:.04);
    const uniforms={eyeLocal:{value:new THREE.Vector3()},gain:{value:1},seed:{value:seed},spiral:{value:spiral?1:0},handed:{value:handed},twist:{value:twist},
      bulgeColor:{value:palette[0].clone().multiplyScalar(.86)},armColor:{value:youngColor},oldColor:{value:palette[2]},knotColor:{value:palette[3]},intensity:{value:intensity}};
    const material=new THREE.ShaderMaterial({uniforms,vertexShader:galaxyVertex,fragmentShader:galaxyFragment,transparent:true,depthWrite:false,depthTest:true,side:THREE.BackSide});
    const galaxy=new THREE.Mesh(proxy,material);
    const type=spiral?'spiral':'elliptical';
    galaxy.name=type+'_galaxy_'+id;
    // Keep the apparent size and bearing at the composition's reference view.
    // Moving the whole volume down that sight line makes translational parallax
    // negligible while a turn of the camera still reveals a different sky.
    const depthFactor=180;
    const skyRadius=radius*.275*depthFactor;
    galaxy.position.copy(point).sub(viewer).multiplyScalar(depthFactor).add(viewer);
    galaxy.scale.set(skyRadius,skyRadius*(spiral?1:.83),skyRadius*(spiral?1:.76));
    const view=viewer.clone().sub(point).normalize(),right=new THREE.Vector3().crossVectors(new THREE.Vector3(0,1,0),view).normalize();
    const up=new THREE.Vector3().crossVectors(view,right),major=right.multiplyScalar(Math.cos(roll)).addScaledVector(up,Math.sin(roll));
    const normal=view.clone().applyAxisAngle(major,inclination);
    const minor=new THREE.Vector3().crossVectors(major,normal);
    galaxy.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(major,normal,minor));
    galaxy.frustumCulled=false; // Its vertex shader draws beyond the nuclear far plane.
    galaxy.renderOrder=-220;
    galaxy.onBeforeRender=(_renderer,_scene,camera)=>{
      camera.getWorldPosition(uniforms.eyeLocal.value);galaxy.worldToLocal(uniforms.eyeLocal.value);
    };
    group.add(galaxy);galaxies.push({galaxy,uniforms,spiral,resolved:radius>60});
  };
  const V=(x,y,z)=>new THREE.Vector3(x,y,z);
  // Fixed placements give the outer, polar and inner parts of the camera path
  // distinct fields; the galaxies continue to occupy those positions in free orbit.
  makeGalaxy(V(-698,-274,-311),126,.74,-.37,true,6.0,V(179,195,213));
  makeGalaxy(V(-78,-592,-731),90,1.23,.39,true,4.5,V(179,195,213));
  makeGalaxy(V(188,-58,-925),105,1.12,.49,true,5.5,V(2.4,4.7,17));
  makeGalaxy(V(-23,-658,-540),46,.53,-.65,false,4.2,V(25,98,46));
  makeGalaxy(V(-361,-819,-87),60,1.09,.18,true,4.0,V(25,98,46));
  makeGalaxy(V(-425,-313,-650),29,.29,.4,false,3.9,V(2.4,4.7,17));
  for(let i=0;i<22;i++){
    const p=unit().multiplyScalar(730+random()*380);
    makeGalaxy(p,14+random()*38,.3+random()*1.05,(random()-.5)*2.9,i%4!==0,3.3+random()*1.9,V(0,0,0));
  }
  function update(time,brightness=1,gasWeight=0){
    const gain=Number.isFinite(brightness)?THREE.MathUtils.clamp(brightness,0,2):1;
    const {smoothstep}=THREE.MathUtils;
    innerGas.visible=gasWeight>0;
    innerGas.material.uniforms.uGain.value=gasWeight;
    innerGas.material.uniforms.uTime.value=time;
    group.visible=gain>0&&gasWeight<1;
    const galaxyGain=gain*(1-smoothstep(gasWeight,0,.52));
    for(const {galaxy,uniforms} of galaxies){
      uniforms.gain.value=galaxyGain;
      galaxy.visible=galaxyGain>0;
    }
    diffuseHost.material.uniforms.uGain.value=gain*(1-smoothstep(gasWeight,.16,.80));
    diffuseHost.visible=diffuseHost.material.uniforms.uGain.value>0;
    starMaterial.uniforms.gain.value=gain*(dark?.75:.64)*(1-smoothstep(gasWeight,.42,1));
  }

  function dispose(){
    innerGas.removeFromParent();innerGas.geometry.dispose();innerGas.material.dispose();
    diffuseHost.geometry.dispose();diffuseHost.material.dispose();
    proxy.dispose();starsGeo.dispose();starMaterial.dispose();
    for(const {galaxy} of galaxies)galaxy.material.dispose();
    group.removeFromParent();
  }
  update(0);
  return {group,innerGas,update,dispose};
}

// Surface brightness of unresolved host stars behind the individual sources.
// The observer moves inside the host. Dust lanes imprint the integrated light
// along an inclined galactic plane independently of the nuclear disk.
function createDiffuseHost(THREE, theme) {
 const size = 128, texels = new Uint8Array(size * size * 4);
 let seed = 0x4b61ca3;
 for (let i = 0; i < texels.length; i++) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  texels[i] = seed >>> 24;
 }
 const texture = new THREE.DataTexture(texels, size, size);
 texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
 texture.minFilter = texture.magFilter = THREE.LinearFilter;
 texture.needsUpdate = true;
 const paper = theme === 'light';
 const material = new THREE.ShaderMaterial({
  side: THREE.BackSide, transparent: true, depthWrite: false,
  uniforms: {
   uGrain: { value: texture }, uGain: { value: 1 },
   uCool: { value: new THREE.Color(paper ? '#586f88' : '#708baa') },
   uWarm: { value: new THREE.Color(paper ? '#a48879' : '#b29179') },
   uPaper: { value: paper ? 1 : 0 }
  },
  vertexShader: `
   varying vec3 vBearing;
   void main() {
    vBearing = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    ${skyDepth}
   }`,
  fragmentShader: `
   varying vec3 vBearing;
   uniform sampler2D uGrain;
   uniform float uGain, uPaper;
   uniform vec3 uCool, uWarm;
   float squared(float x) { return x*x; }
   float gas(vec2 p) {
    mat2 turn = mat2(.8, .6, -.6, .8);
    float a = texture2D(uGrain, p/128.).r;
    p = turn*p*2.08 + vec2(34.,17.);
    float b = texture2D(uGrain, p/128.).g;
    p = turn*p*1.91 + vec2(12.,43.);
    float c = texture2D(uGrain, p/128.).b;
    return .55*a + .30*b + .15*c;
   }
   void main() {
    vec3 n = normalize(vBearing);
    float longitude = atan(n.z,n.x), latitude = asin(clamp(n.y,-1.,1.));
    // Periodic inputs keep the cloud field continuous around the host.
    vec2 azimuth = normalize(n.xz + vec2(.000001));
    float mid = .075*sin(2.*longitude+.65) + .033*cos(5.*longitude-.5);
    float h = latitude - mid;
    if(abs(h) > .78 || uGain < .002) discard;
    // An annular texture domain keeps longitude periodic and leaves latitude
    // independent near the galactic plane, including along the camera path.
    float broad = gas(azimuth*(5.2 + 4.*h));
    float knots = gas(azimuth*(16. + 18.*h) + vec2(3.,-1.7)*broad);
    float fine = gas(azimuth*(52. + 66.*h) + vec2(-3.7,4.4)*knots);
    float laneOffset = .020*sin(6.*longitude) + (broad-.5)*.10 + (knots-.5)*.095;
    float crossLane = h - laneOffset;
    float lane = exp(-squared(crossLane/.043)) * (.45+.50*knots);
    lane += .36*exp(-squared((crossLane+.094+.025*(fine-.5))/.017));
    float broadStars = exp(-h*h/0.076) * (.26+.72*broad);
    float ridge = exp(-squared((h-.035)/.135)) * (.30+1.30*knots);
    float clouds = (.62*broadStars+.54*ridge) * (1.-min(.96,lane));
    clouds *= .40 + 1.02*smoothstep(.23,.76,.58*knots+.42*fine);
    float extinction = clamp(.70-.55*h + .47*(broad-.5)+.29*(fine-.5),0.,1.);
    vec3 color = mix(uCool,uWarm,extinction);
    float alpha = clouds * mix(.45,.18,uPaper) * uGain;
    if(alpha < .003) discard;
    gl_FragColor = vec4(color, min(alpha,.85));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`
 });
 material.addEventListener('dispose', () => texture.dispose());
 const light = new THREE.Mesh(new THREE.SphereGeometry(4200, 64, 40), material);
 light.name = 'diffuse_host_starlight';
 light.userData.backdropOnly = true;
 light.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0), new THREE.Vector3(-.71,.64,-.30).normalize());
 light.renderOrder = -200;
 light.raycast = () => {};
 return light;
}

// Distant parts of the nuclear gas seen from inside the inner disk. Sample
// several depths in disk coordinates for parallax under free camera motion.
function createInnerGas(THREE,dark){
 const uniforms={uEye:{value:new THREE.Vector3()},uTime:{value:0},uGain:{value:0},
  uCool:{value:new THREE.Color(dark?'#526675':'#7a878f')},
  uWarm:{value:new THREE.Color(dark?'#9a7064':'#ab8476')}};
 const material=new THREE.ShaderMaterial({side:THREE.BackSide,transparent:true,depthWrite:false,uniforms,
  vertexShader:`varying vec3 sight;
  void main(){sight=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`varying vec3 sight;
   uniform vec3 uEye,uCool,uWarm; uniform float uTime,uGain;
   float lattice(vec3 p){
    p=fract(p*vec3(.1031,.1093,.0973));p+=dot(p,p.yzx+19.19);
    return fract((p.x+p.y)*p.z);
   }
   float field(vec3 p){
    vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    vec3 e=vec3(1.,0.,1.);
    return mix(mix(mix(lattice(i),lattice(i+e.xyy),f.x),
     mix(lattice(i+e.yxy),lattice(i+e.xxy),f.x),f.y),
     mix(mix(lattice(i+e.yyx),lattice(i+e.xyx),f.x),
     mix(lattice(i+e.yxx),lattice(i+e.xxx),f.x),f.y),f.z);
   }
   void main(){
    vec3 ray=normalize(sight-uEye);
    float dust=0.,light=0.;
    for(int i=0;i<5;i++){
     vec3 p=uEye+ray*(22.+float(i)*22.);
     float angle=.003*p.y+.000055*dot(p.xz,p.xz)+.00065*uTime;
     p.xz=mat2(cos(angle),-sin(angle),sin(angle),cos(angle))*p.xz;
     vec3 q=p*vec3(.020,.033,.017)+vec3(9.5,4.2,17.);
     float haze=field(q);
     float folds=field(q*2.4+vec3(.8,1.,-.4)*haze);
     float height=(p.y-13.*(haze-.5))/51.;
     float column=exp(-height*height);
     float visible=column*(.13+.87*smoothstep(.23,.77,.68*haze+.32*folds));
     dust+=visible;
     light+=visible*folds;
    }
    float weight=light/max(dust,.001);
    vec3 col=mix(uCool,uWarm,smoothstep(.38,.74,weight));
    float a=uGain*(1.-exp(-.105*dust));
    gl_FragColor=vec4(col,a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`});
 const mesh=new THREE.Mesh(new THREE.SphereGeometry(225,32,20),material);
 mesh.name='inner_disk_gas_backdrop';mesh.userData.backdropOnly=true;mesh.userData.contextOnly=true;
 mesh.renderOrder=-50;mesh.raycast=()=>{};
 mesh.onBeforeRender=(_renderer,_scene,camera)=>{
  camera.getWorldPosition(uniforms.uEye.value);mesh.worldToLocal(uniforms.uEye.value);
 };
 return mesh;
}
