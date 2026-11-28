import { createSchwarzschildOrbitLUT, SCHWARZSCHILD_ORBIT_GLSL, SCHWARZSCHILD_CRITICAL_IMPACT } from './bh_orbits.js';

// Every image pixel follows one Schwarzschild null trajectory. Direct and
// indirect images sample exactly one equatorial disk, never crossing surfaces.
// The source emission and display clock remain illustrative.
export const AGN_DISK_OUTER_RS=68;
let sharedOrbits=null;
function orbitUniforms(THREE){
 if(!sharedOrbits){const lut=createSchwarzschildOrbitLUT({impactSamples:1024,phiSamples:1024,impactMax:84,phiMax:4*Math.PI});sharedOrbits=lut.makeUniforms(THREE);}
 return sharedOrbits;
}
const gasNoise=`
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float cloud(vec2 p){return .62*noise(p)+.27*noise(p*2.13+13.)+.11*noise(p*4.3+37.);}
`;
export function createBHCap({THREE,radius=.22,theme='dark',outerRs=radius>.8?28:12}){
 const shadowRadius=Number.isFinite(radius)&&radius>0?radius:.22;
 const rs=shadowRadius/SCHWARZSCHILD_CRITICAL_IMPACT;
 const outer=Math.max(6,Math.min(76,outerRs));
 const extended=outer>32;
 const group=new THREE.Group();group.name='bh_curved_disk_cap';
 group.userData={schematic:true,physicalMeaning:'Schwarzschild null-geodesic image of one equatorial emitting disk; phenomenological moving emission, not an accretion simulation.',diskSource:{innerRadius:3*rs,outerRadius:outer*rs,shadowRadius}};
 const parameters={spin:1,brightness:1,beaming:1};
 const uniforms={...orbitUniforms(THREE),uPerspective:{value:0},uCameraRs:{value:new THREE.Vector3(0,0,100)},uTime:{value:0},uRs:{value:rs},uWindowRs:{value:outer+2.2},uOuterRs:{value:outer},uExtendedDisk:{value:extended?1:0},uOuterExposure:{value:1},uBrightness:{value:1},uBeaming:{value:1},uLight:{value:theme==='light'?1:0},uColor:{value:new THREE.Color('#ef943e')},uObserver:{value:new THREE.Vector3(0,.5,.866)},uRight:{value:new THREE.Vector3(1,0,0)},uUp:{value:new THREE.Vector3(0,.866,-.5)},uLocalToClip:{value:new THREE.Matrix4()}};
 const vertex=`varying vec2 vImage;void main(){vImage=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
 const fragment=`
 varying vec2 vImage;
 uniform float uTime,uRs,uWindowRs,uOuterRs,uBrightness,uBeaming,uLight,uExtendedDisk,uOuterExposure;
 uniform vec3 uObserver,uRight,uUp,uCameraRs;uniform float uPerspective;uniform mat4 uLocalToClip;
 #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
 uniform float logDepthBufFC;
 #endif
 ${SCHWARZSCHILD_ORBIT_GLSL}
 ${gasNoise}
 vec3 emission(vec3 p,float impact,vec3 e,vec3 observer){
  float rr=length(p.xz),a=atan(p.z,p.x);
  float ageA=mod(uTime,6.),ageB=mod(uTime+3.,6.),w=pow(sin(ageA*3.14159265/6.),2.);
  float omega=.75/pow(max(1.,rr/3.),1.5);
  float aa=a+uTime*.14+ageA*omega,ab=a+uTime*.14+ageB*omega;
  float n=w*cloud(vec2(cos(aa),sin(aa))*rr*.48)+(1.-w)*cloud(vec2(cos(ab),sin(ab))*rr*.48);
  float hotSpot=pow(.5+.5*cos(a+uTime*1.12),14.)*exp(-pow((rr-4.6)/1.45,2.));
  float lambda=-impact*cross(observer,e).y;
  float orbitalOmega=sqrt(.5/(rr*rr*rr));
  float shift=sqrt(max(.01,1.-1.5/rr))/max(.20,1.-orbitalOmega*lambda);
  float temperature=pow(3./rr,.72)*shift;
  vec3 copper=mix(vec3(.105,.032,.009),vec3(.82,.31,.065),clamp(temperature,0.,1.));
  vec3 hot=mix(vec3(1.,.57,.20),vec3(1.,.96,.79),clamp(temperature-0.45+hotSpot*.35,0.,1.));
  vec3 color=mix(copper,hot,clamp(smoothstep(.5,.82,n)*.40+hotSpot*.55,0.,.90));
  float luminosity=pow(3./rr,1.65)*(.22+1.1*n+hotSpot*1.1);
  float edge=smoothstep(3.,3.45,rr)*(1.-smoothstep(uOuterRs*.78,uOuterRs,rr));
  vec3 inner=color*luminosity*mix(2.4,1.15,uLight);
  if(uExtendedDisk>.5){
   // A shearing, optically thick outer photosphere on this same equatorial
   // surface. Its temperature and emissivity vary continuously into the core.
   float logR=log(rr/3.);
   float phase=a+uTime*(.055+.48/pow(max(1.,rr/6.),1.15));
   vec2 orbitDir=vec2(cos(phase),sin(phase));
   float mottling=cloud(orbitDir*(2.5+.075*rr)+logR*1.35);
   float lane=noise(vec2(rr*.43+2.1*sin(2.*phase-2.4*logR)+3.*mottling,2.*orbitDir.x+orbitDir.y));
   float filaments=noise(vec2(rr*1.17+6.4*mottling+1.1*sin(phase+logR),orbitDir.y*2.6));
   float warm=clamp(.85-.53*(rr/uOuterRs)+.34*(mottling-.5),0.,1.);
   vec3 gas=mix(vec3(.33,.074,.025),vec3(1.38,.77,.34),warm);
   float flux=pow(9./(rr+3.),.92)*(.32+.94*mottling+.23*lane+.09*filaments);
   inner+=gas*flux*smoothstep(3.,9.,rr)*uOuterExposure*mix(1.22,.77,uLight);
  }
  return inner*pow(shift,3.*uBeaming)*edge*uBrightness;
 }
 void main(){
  vec2 pixel=(vImage-.5)*2.*uWindowRs;
  vec3 imagePoint=uRight*pixel.x+uUp*pixel.y;
  vec3 observer=uObserver,closest=imagePoint;
  float impact=length(pixel);
  vec3 e=impact>.00001?imagePoint/impact:uRight;
  if(uPerspective>.5){
   // Camera position and this pixel define the incoming straight asymptote.
   // The orbit table still describes the observer-at-infinity approximation;
   // this branch adds perspective projection, not a finite-observer GR solve.
   observer=normalize(uCameraRs-imagePoint);
   closest=uCameraRs-observer*dot(uCameraRs,observer);
   impact=length(closest);
   if(impact>min(orbitImpact.y,uWindowRs))discard;
   e=impact>.00001?closest/impact:uRight;
  }
  float phi=atan(-observer.y,e.y);if(phi<=.000001)phi+=3.14159265;
  bool hit=false;vec3 point=vec3(0.);vec3 radiance=vec3(0.);float opacity=0.;
  for(int image=0;image<4;image++){
   float angle=phi+float(image)*3.14159265;
   vec3 orbit=bhOrbitSample(max(impact,orbitImpact.x),angle);
   float rr=orbit.x>0.?1./orbit.x:1.e8;
   if(orbit.z>.5&&rr>=3.&&rr<=uOuterRs){
    vec3 source=rr*(observer*cos(angle)+e*sin(angle));
    if(uPerspective>.5&&dot(uCameraRs-source,observer)<=0.)continue;
    float optical=exp(-pow(max(0.,rr-5.)/5.5,1.25));
    if(uExtendedDisk>.5)optical=max(optical,mix(.045,.90,uOuterExposure*uOuterExposure)*(1.-.18*rr/uOuterRs));
    optical*=1.-smoothstep(uOuterRs*.81,uOuterRs,rr);
    if(!hit&&optical>.02){point=source;hit=true;}
    radiance+=(1.-opacity)*optical*emission(source,impact,e,observer);
    opacity+=(1.-opacity)*optical;
   }
  }
  bool captured=impact<orbitImpact.w;
  // Paper is a display background, not luminous sky around the hole. Absorb
  // it smoothly behind the near-critical image without changing capture or
  // the premultiplied radiance of the genuine higher-order disk intersections.
  if(!captured&&uLight>.5){
   float paperSky=.97*(1.-smoothstep(orbitImpact.w*1.28,orbitImpact.w*1.85,impact));
   opacity+=(1.-opacity)*paperSky;
  }
  if(captured)opacity=1.;
  else if(opacity<.012){
   float darkSky=1.-smoothstep(orbitImpact.w,orbitImpact.w*1.10,impact);
   if(darkSky<.012)discard;
   opacity=darkSky;
  }
  vec3 color=radiance/max(.0001,opacity);
  // Bright disk intersections and the capture shadow participate in depth.
  // Very faint outer emission is composited without masking foreground jets.
  float depthAlong=hit?dot(point,observer)*uRs:sqrt(max(0.,orbitImpact.w*orbitImpact.w-impact*impact))*uRs;
  vec3 displayPoint=closest*uRs+observer*depthAlong;
  vec4 clip=uLocalToClip*vec4(displayPoint,1.);
  if(uPerspective>.5){
   if(clip.w<=0.)discard;
   float depth=.5*clip.z/clip.w+.5;
   #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
   depth=log2(max(1.e-6,1.+clip.w))*logDepthBufFC*.5;
   #endif
   // Keep the ray-reconstructed depth, including faint outer gas. A constant
   // far depth would place that gas behind unrelated multi-scale geometry.
   gl_FragDepth=clamp(depth,0.,1.);
  }else gl_FragDepth=opacity>.30?clamp(.5*clip.z/clip.w+.5,0.,1.):.999999;
  gl_FragColor=vec4(color,opacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
 }`;
 const material=new THREE.ShaderMaterial({uniforms,vertexShader:vertex,fragmentShader:fragment,transparent:true,depthTest:true,depthWrite:true,side:THREE.DoubleSide});
 const pivot=new THREE.Group();pivot.name='bh_geodesic_image_frame';pivot.matrixAutoUpdate=false;group.add(pivot);
 const viewport=new THREE.Mesh(new THREE.PlaneGeometry(2*(outer+2.2)*rs,2*(outer+2.2)*rs),material);
 viewport.name='bh_lensed_geodesic_viewport';viewport.userData={lensedViewport:true};viewport.frustumCulled=false;viewport.renderOrder=0;pivot.add(viewport);
 const matrix=new THREE.Matrix4(),inverse=new THREE.Matrix4(),localBasis=new THREE.Matrix3(),right=new THREE.Vector3(),up=new THREE.Vector3(),normal=new THREE.Vector3(),point=new THREE.Vector3(),scale=new THREE.Vector3(),cameraPosition=new THREE.Vector3(),cameraQ=new THREE.Quaternion(),groupQ=new THREE.Quaternion();
 function faceCamera(camera){
  if(!camera)return;group.updateWorldMatrix(true,false);camera.updateWorldMatrix(true,false);
  camera.getWorldQuaternion(cameraQ);group.getWorldQuaternion(groupQ);const invQ=groupQ.clone().invert();
  right.set(1,0,0).applyQuaternion(cameraQ);up.set(0,1,0).applyQuaternion(cameraQ);normal.set(0,0,1).applyQuaternion(cameraQ);
  uniforms.uRight.value.copy(right).applyQuaternion(invQ);uniforms.uUp.value.copy(up).applyQuaternion(invQ);uniforms.uObserver.value.copy(normal).applyQuaternion(invQ);
  group.getWorldPosition(point);group.getWorldScale(scale);const s=Math.cbrt(Math.abs(scale.x*scale.y*scale.z));
  inverse.copy(group.matrixWorld).invert();
  uniforms.uPerspective.value=camera.isPerspectiveCamera?1:0;
  if(camera.isPerspectiveCamera){
   camera.getWorldPosition(cameraPosition);uniforms.uCameraRs.value.copy(cameraPosition).applyMatrix4(inverse).divideScalar(rs);
   uniforms.uObserver.value.copy(uniforms.uCameraRs.value).normalize();
   if(extended){
    // A nearby disk can subtend more angle than its radius projected on
    // the plane through its center. Grow the ray window, never the emitter.
    const limit=outer+2.2, distance=uniforms.uCameraRs.value.length();
    viewport.visible=distance<limit*50000;
    const growth=1/Math.sqrt(Math.max(.10,1-(limit/distance)**2));
    // Wide-field exposure reveals the cooler outer gas; under a close-up
    // exposure the bright inner photosphere and its lensed arcs dominate.
    uniforms.uOuterExposure.value= .12+.88*THREE.MathUtils.smoothstep(distance,48,240);
    uniforms.uWindowRs.value=limit*growth;viewport.scale.setScalar(growth);
   }
   // Match the actual billboard's image-plane vectors, including parent scale.
   localBasis.setFromMatrix4(inverse);
   uniforms.uRight.value.copy(right).applyMatrix3(localBasis).multiplyScalar(s);
   uniforms.uUp.value.copy(up).applyMatrix3(localBasis).multiplyScalar(s);
  }
  matrix.makeBasis(right.multiplyScalar(s),up.multiplyScalar(s),normal.multiplyScalar(s));matrix.setPosition(point);
  pivot.matrix.multiplyMatrices(inverse,matrix);pivot.matrixWorldNeedsUpdate=true;
  uniforms.uLocalToClip.value.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(group.matrixWorld);
 }
 function update(time=0){uniforms.uTime.value=(Number.isFinite(time)?time:0)*parameters.spin;}
 function setParameters(next={}){for(const key of Object.keys(parameters))if(Number.isFinite(next[key]))parameters[key]=Math.max(0,Math.min(2,next[key]));uniforms.uBrightness.value=parameters.brightness;uniforms.uBeaming.value=parameters.beaming;}
 return{group,faceCamera,update,setParameters,parameters};
}
function jetGeometry(THREE,r,direction,length,width,extended=false,endWidth=0){
 const p=[],uv=[],idx=[],steps=extended?192:48,sides=12;
 for(let j=0;j<=steps;j++)for(let i=0;i<=sides;i++){
  const t=j/steps,a=i/sides*Math.PI*2;
  const y=extended?direction*(1.02*r+(length-1.02*r)*t):direction*(1.02+(length-1.02)*t)*r;
  let w=width*r*(.35+.65*Math.sin(t*Math.PI*.72)),cx=.018*y,cz=0.;
  if(extended){
   // A single collimated flow, gently wandering rather than a second cone.
   const bend=Math.pow(t,1.45),phase=direction>0?.35:1.6;
   cx+=1.2*bend*Math.sin(t*4.6+phase);cz=.70*Math.pow(t,1.65)*Math.sin(t*6.1+phase);
   const shoulder=1.+.12*Math.exp(-Math.pow((t-.19)/.035,2))+.16*Math.exp(-Math.pow((t-.45)/.047,2))+.14*Math.exp(-Math.pow((t-.73)/.055,2));
   w=(width*r+endWidth*Math.pow(t,.84))*shoulder;
  }
  p.push(Math.cos(a)*w+cx,y,Math.sin(a)*w+cz);uv.push(i/sides,t);
  if(i<sides&&j<steps){const k=j*(sides+1)+i;idx.push(k,k+sides+1,k+1,k+1,k+sides+1,k+sides+2);}
 }
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();return g;
}
export function createSMBHJet({THREE,radius=1.05,theme='dark',extended=false}){
 const group=new THREE.Group();group.name='central_smbh_jet_cue';group.userData={schematic:true,extended,physicalMeaning:'Bipolar artist jet aligned with the local disk normal; near and extended gas belong to the same beam. No launching, speed, power or radiation calculation.'};
 const parameters={strength:1,speed:1,length:1},beamsMeshes=[];
 const shared={uTime:{value:0},uStrength:{value:1},uLength:{value:1},uExtended:{value:extended?1:0},uColor:{value:new THREE.Color(extended?(theme==='dark'?'#8fbcff':'#355896'):(theme==='dark'?'#96d4ec':'#35788e'))},uLight:{value:theme==='light'?1:0},uFarView:{value:1}};
 const vertex=`#include <common>
#include <logdepthbuf_pars_vertex>
uniform float uLength;varying vec2 vUv;varying vec3 vNormal,vView;void main(){vUv=uv;vec3 p=position;vec4 mv=modelViewMatrix*vec4(p,1.);vNormal=normalize(normalMatrix*normal);vView=-mv.xyz;gl_Position=projectionMatrix*mv;
#include <logdepthbuf_vertex>
}`;
 const fragment=`#include <logdepthbuf_pars_fragment>
uniform float uTime,uStrength,uOpacity,uExtended,uBeamRs,uLength,uLayer,uLight,uFarView;uniform vec3 uColor;varying vec2 vUv;varying vec3 vNormal,vView;${gasNoise}
 void main(){float t=vUv.y;float texture=cloud(vec2(vUv.x*3.,t*9.-uTime*2.2));float packets=.5+.5*sin(t*15.-uTime*4.);
 float fade=smoothstep(0.,.16,t)*(1.-smoothstep(.58,1.,t));float soft=pow(abs(dot(normalize(vNormal),normalize(vView))),.9);
 float density=.12+.58*texture+.30*packets;
 vec3 extendedColor=uColor;
 if(uExtended>.5){
  float distanceRs=1.02+t*(uBeamRs-1.02)*uLength;
  float nearT=(distanceRs-1.02)/1.88;
  float nearWeight=1.-smoothstep(3.,9.,distanceRs);
  float nearFade=smoothstep(0.,.16,nearT)*(1.-.60*smoothstep(.58,1.,nearT));
  fade=smoothstep(0.,.010,t)*(1.-smoothstep(.88,1.,t));
  float phi=vUv.x*6.2831853;
  float flowing=cloud(vec2(cos(phi)*1.7+t*23.-uTime*.48,sin(phi)*1.7+t*7.-uTime*.19));
  // Irregular rebrightening stations sit within the same flow. Their internal
  // light fronts advect; the geometry remains editable and exportable.
  float knot1=.60*exp(-pow((t-(.19+.012*sin(uTime*.28)))/.022,2.));
  float knot2=.70*exp(-pow((t-(.45+.018*sin(uTime*.23+1.3)))/.031,2.));
  float knot3=.58*exp(-pow((t-(.73+.014*sin(uTime*.31+3.1)))/.039,2.));
  float knot4=0.;
  float knots=knot1+knot2+knot3+knot4;
  float advect=.5+.5*sin(t*58.-uTime*2.4+flowing*3.);
  float core=.18+.22*flowing+.26*advect+.78*knots;
  float sheath=.045+.19*flowing+.55*knots;
  density=uLayer>1.5?core:(uLayer>.5?sheath:(.025+.11*flowing+.32*knots));
  soft=pow(abs(dot(normalize(vNormal),normalize(vView))),uLayer>1.5?1.3:.65);
  fade*=.35+.65*smoothstep(.02,.12,t);
  fade=mix(fade,nearFade,nearWeight);
  density=mix(density,.12+.58*texture+.30*packets,nearWeight);
  // Resolve a long radio beam at large scales without turning its far optical
  // halo into a broad foreground pillar when the camera reaches the nozzle.
  float closeFloor=uLayer>1.5?.012:(uLayer>.5?.005:0.);
  float longView=mix(closeFloor,1.,uFarView);
  density*=mix(longView,1.,nearWeight*(uLayer>1.5?1.:uFarView));
  float hot=clamp(knots*.65+(uLayer>1.5?.16:0.),0.,.85)*(1.-uLight*.80);
  extendedColor=mix(uColor,vec3(1.12,1.05,.94),hot);
  extendedColor*=mix(1.24,.92,uLight);
 }

 float alpha=fade*soft*uOpacity*uStrength*density;
 vec3 color=mix(vec3(1.,.88,.68),uExtended>.5?extendedColor:uColor,smoothstep(0.,uExtended>.5?.035:.45,t));gl_FragColor=vec4(color,alpha);
 #include <logdepthbuf_fragment>
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 }`;
 const beams=extended?[[1,68,1],[-1,53,.30]]:[[1,2.90,1],[-1,2.40,.42]];
 const layers=extended?[[0,.060,.09],[1,.038,.25],[2,.024,.44]]:[[0,.055,.42],[1,.010,.30]];
 for(const[direction,length,strength]of beams)for(const[layer,width,opacity]of layers){
  const material=new THREE.ShaderMaterial({uniforms:{...shared,uBeamRs:{value:extended?length/radius:length},uLayer:{value:layer},uOpacity:{value:strength*opacity}},vertexShader:vertex,fragmentShader:fragment,transparent:true,depthWrite:false,depthTest:true,side:THREE.DoubleSide});
  const endWidth=extended?([1.9,.90,.38][layer]):(layer?.34:2.2);
  const mesh=new THREE.Mesh(jetGeometry(THREE,radius,direction,length,width,extended,endWidth),material);mesh.name=`smbh_jet_${direction>0?'upper':'lower'}_${extended?['halo','sheath','core'][layer]:(layer?'core':'sheath')}`;mesh.renderOrder=3;
  if(extended){
   const observerPosition=new THREE.Vector3(),origin=new THREE.Vector3();
   mesh.onBeforeRender=(renderer,scene,camera)=>{
    camera.getWorldPosition(observerPosition);group.getWorldPosition(origin);
    const x=Math.max(0,Math.min(1,(observerPosition.distanceTo(origin)/radius-24.)/68.));
    shared.uFarView.value=x*x*(3.-2.*x);material.uniformsNeedUpdate=true;
   };
  }
  group.add(mesh);beamsMeshes.push({mesh,direction});
 }
 function setParameters(next={}){
  for(const k of Object.keys(parameters))if(Number.isFinite(next[k]))parameters[k]=Math.max(0,Math.min(2,next[k]));
  shared.uStrength.value=parameters.strength;shared.uLength.value=Math.max(.25,parameters.length);group.visible=parameters.strength>0;
  // Stretch the actual object, keeping the foot fixed. Frustum bounds and GLB
  // transforms now see the same beam length as the renderer.
  for(const {mesh,direction}of beamsMeshes){mesh.scale.y=shared.uLength.value;mesh.position.y=direction*1.02*radius*(1.-shared.uLength.value);}
 }
 function update(time=0,strength=parameters.strength){if(Number.isFinite(strength))setParameters({strength});shared.uTime.value=(Number.isFinite(time)?time:0)*parameters.speed;}
 return{group,update,setParameters,parameters};
}
