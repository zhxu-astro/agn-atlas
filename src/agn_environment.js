import { createAGNSky } from './agn_sky.js';
import { innerGasWeight } from './agn_scales.js';
// A physically inspired artist environment. Extent, density, colour and motion
// are display choices; this is not an AGN transfer or hydrodynamics calculation.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
function hash(x,y,z){let n=Math.imul(x,374761393)^Math.imul(y,668265263)^Math.imul(z,2147483647);n=Math.imul(n^(n>>>13),1274126177);return((n^(n>>>16))>>>0)/4294967295;}
function noise(x,y,z){const a=Math.floor(x),b=Math.floor(y),c=Math.floor(z),fx=smooth(0,1,x-a),fy=smooth(0,1,y-b),fz=smooth(0,1,z-c),mix=(p,q,t)=>p+(q-p)*t;return mix(mix(mix(hash(a,b,c),hash(a+1,b,c),fx),mix(hash(a,b+1,c),hash(a+1,b+1,c),fx),fy),mix(mix(hash(a,b,c+1),hash(a+1,b,c+1),fx),mix(hash(a,b+1,c+1),hash(a+1,b+1,c+1),fx),fy),fz);}
function density(x,y,z){
 const r=Math.hypot(x,z),a=Math.atan2(z,x);
 const cavity=35+.12*Math.abs(y)+3*Math.sin(a*3+.5)+2*Math.sin(a*7-1.1);
 const height=15+.36*Math.max(0,r-35);
 const radial=smooth(cavity,cavity+7,r)*(1-smooth(77,99,r));
 const vertical=Math.exp(-Math.pow(Math.abs(y)/height,2.4));
 if(radial*vertical<.001)return 0;
 const n=.64*noise(x*.072+13,y*.092+31,z*.072+5)+.25*noise(x*.17-7,y*.18+5,z*.17+11)+.11*noise(x*.34+41,y*.31+16,z*.34-9);
 const shear=.5+.5*Math.sin(r*.62+y*.29+a*3+(n-.5)*3.8);
 return radial*vertical*smooth(.23,.72,n)*(.38+.62*smooth(.22,.72,n))*(.52+.48*shear);
}
let cachedDensity=null;
function densityPixels(size){
 if(cachedDensity?.size===size)return cachedDensity.data;
 const data=new Uint8Array(size*size*size);
 for(let z=0;z<size;z++)for(let y=0;y<size;y++)for(let x=0;x<size;x++)data[x+size*(y+size*z)]=Math.round(density((x/(size-1)-.5)*204,(y/(size-1)-.5)*128,(z/(size-1)-.5)*204)*255);
 cachedDensity={size,data};return data;
}
const gasCache=new Map();
function ionDensity(kind,x,y,z){
 const r=Math.hypot(x,z),a=Math.atan2(z,x),h=Math.abs(y);
 if(kind==='nlr'){
  const spherical=Math.hypot(r,h);if(h<18||spherical<25||spherical>85)return[0,0,0];
  const slope=r/Math.max(1,h),wall=smooth(.60,.74,slope)*(1-smooth(.94,1.10,slope));
  const height=smooth(25,36,spherical)*(1-smooth(68,85,spherical));
  if(wall*height<.001)return[0,0,0];
  const n=.62*noise(x*.035+9,y*.030+13,z*.035-8)+.27*noise(x*.085-31,y*.074+27,z*.085+16)+.11*noise(x*.17+71,y*.15-33,z*.17+17);
  const knots=Math.pow(smooth(.43,.73,n),1.5);
  const fibres=Math.pow(.5+.5*Math.sin(a*9+h*.11+n*4),4.);
  const clusters=Math.pow(.5+.5*Math.cos(a*3-1.7),13.);
  const levels=Math.max(Math.exp(-Math.pow((h-33)/8.,2.)),Math.exp(-Math.pow((h-58)/11.,2.)));
  const rho=wall*height*clusters*levels*(knots*(.75+.25*fibres)+fibres*.035*smooth(.43,.72,n));
  return[rho,smooth(.84,1.07,slope)*.82+(1-n)*.10,n];
 }
 const envelope=smooth(11.5,14.0,r)*(1-smooth(25,30,r))*Math.exp(-Math.pow(h/5.4,2.2));
 const clusters=.40+.60*Math.pow(.5+.5*Math.sin(a*3+r*.14),2.);
 const n=.65*noise(x*.16+23,y*.19+11,z*.16-4)+.35*noise(x*.34-17,y*.37+5,z*.34+19);
 return[envelope*clusters*smooth(.18,.76,n),smooth(15,27,r)*.6+n*.25,n];
}
function gasPixels(kind){
 if(gasCache.has(kind))return gasCache.get(kind);
 const dims=kind==='nlr'?[80,88,80]:[64,40,64],extent=kind==='nlr'?[72,76,72]:[32,12,32],data=new Uint8Array(dims[0]*dims[1]*dims[2]*4);
 for(let z=0;z<dims[2];z++)for(let y=0;y<dims[1];y++)for(let x=0;x<dims[0];x++){
  const p=[(x/(dims[0]-1)-.5)*2*extent[0],(y/(dims[1]-1)-.5)*2*extent[1],(z/(dims[2]-1)-.5)*2*extent[2]],v=ionDensity(kind,...p),i=(x+dims[0]*(y+dims[1]*z))*4;
  data[i]=Math.round(clamp(v[0],0,1)*255);data[i+1]=Math.round(clamp(v[1],0,1)*255);data[i+2]=Math.round(clamp(v[2],0,1)*255);data[i+3]=255;
 }
 const result={dims,extent,data};gasCache.set(kind,result);return result;
}

export function createAGNEnvironment({THREE,theme='light',center=[0,.3,5.5],illustrated=true}){
 const dark=theme==='dark',group=new THREE.Group();group.name='agn_environment';group.position.set(...center);
 group.userData={schematic:true,physicalMeaning:'Clumpy flared obscuring dust, a weak broad-line cloud layer and a diffuse host setting; artist scales and false-colour illumination.'};
 const torus=new THREE.Group(),blr=new THREE.Group(),host=new THREE.Group(),nlr=new THREE.Group(),blrFlow=new THREE.Group(),dustFlow=new THREE.Group();
 torus.name='agn_torus';blr.name='agn_blr';host.name='agn_host';nlr.name='agn_nlr';group.add(torus,blr,host,nlr);
 blrFlow.name='agn_blr_orbiting_material';blr.add(blrFlow);dustFlow.name='agn_dust_shear_material';torus.add(dustFlow);
 // Space the emitting gas outside the inner disk and the polar clouds beyond
 // the dust rim. Keep editable root transforms independent of this composition.
 const blrScale=illustrated?1.55:1,nlrScale=illustrated?1.65:1;
 const nlrGas=new THREE.Group();nlrGas.name='agn_nlr_ionized_material';nlr.add(nlrGas);
 blrFlow.scale.setScalar(blrScale);nlrGas.scale.setScalar(nlrScale);
 const parts={agn_torus:torus,agn_blr:blr,agn_host:host,agn_nlr:nlr};
 torus.userData={kind:'editable_agn_environment',cavity:[30,42],outerRadius:100,halfHeight:[15,39],units:'artist coordinates'};
 blr.userData={kind:'editable_agn_environment',radius:[11.5*blrScale,30*blrScale],outerRadius:32*blrScale,characteristicRadius:20*blrScale,units:'artist coordinates'};
 host.userData={kind:'editable_agn_environment',radius:[200,1350],outerRadius:1350,characteristicRadius:500,units:'artist coordinates'};
 nlr.userData={kind:'editable_agn_environment',radius:[25*nlrScale,85*nlrScale],outerRadius:85*nlrScale,characteristicRadius:58*nlrScale,units:'artist coordinates'};
 for(const part of Object.values(parts))part.userData.modelEnabled=true;
 const size=96,texture=new THREE.Data3DTexture(densityPixels(size),size,size,size);
 texture.format=THREE.RedFormat;texture.type=THREE.UnsignedByteType;texture.minFilter=texture.magFilter=THREE.LinearFilter;texture.unpackAlignment=1;texture.needsUpdate=true;
 const outerColor=new THREE.Color(dark?'#567889':'#6d8a98'),innerColor=new THREE.Color(dark?'#eea86a':'#ce945b');
 const uniforms={uDensity:{value:texture},uDensityScale:{value:1},uCamera:{value:new THREE.Vector3()},uDirection:{value:new THREE.Vector3()},uOrtho:{value:0},uFade:{value:1},uSteps:{value:44},uOuter:{value:outerColor},uInner:{value:innerColor},uLocalToClip:{value:new THREE.Matrix4()},uLight:{value:dark?0:1}};
 const volumeMaterial=new THREE.ShaderMaterial({
  uniforms,transparent:true,depthTest:true,depthWrite:false,side:THREE.BackSide,
  vertexShader:`varying vec3 vLocal;void main(){vLocal=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`
   uniform highp sampler3D uDensity;
   uniform vec3 uCamera,uDirection,uOuter,uInner;uniform mat4 uLocalToClip;
   uniform float uOrtho,uFade,uSteps,uLight,uDensityScale;varying vec3 vLocal;
   vec2 interval(vec3 ro,vec3 rd){vec3 inv=1./rd;vec3 a=(-vec3(102.,64.,102.)-ro)*inv,b=(vec3(102.,64.,102.)-ro)*inv;vec3 lo=min(a,b),hi=max(a,b);return vec2(max(max(lo.x,lo.y),lo.z),min(min(hi.x,hi.y),hi.z));}
   void main(){
    if(uFade<.002)discard;
    vec3 rd=uOrtho>.5?uDirection:normalize(vLocal-uCamera);
    vec3 ro=uOrtho>.5?vLocal-rd*dot(vLocal-uCamera,rd):uCamera;
    vec2 hit=interval(ro,rd);float start=max(0.,hit.x),end=hit.y;if(end<=start)discard;
    float ds=(end-start)/uSteps;vec3 color=vec3(0.);float alpha=0.,first=-1.;
    // A fixed loop bound with an adaptive count keeps close approaches cheap.
    for(int i=0;i<48;i++){
     if(float(i)>=uSteps||alpha>.975)break;
     float t=start+(float(i)+.5)*ds;vec3 p=ro+rd*t;
     float rho=texture(uDensity,p/vec3(204.,128.,204.)+.5).r;
     if(rho<.009)continue;
     float amount=(1.-exp(-rho*ds*.115*uDensityScale))*uFade;
     if(first<0.&&amount>.006)first=t;
     float r=length(p.xz),angle=atan(p.z,p.x);
     float cavity=35.+.12*abs(p.y)+3.*sin(angle*3.+.5)+2.*sin(angle*7.-1.1);
     float screenA=texture(uDensity,p*.53/vec3(204.,128.,204.)+.5).r;
     float screenB=texture(uDensity,p*.73/vec3(204.,128.,204.)+.5).r;
     float irradiation=exp(-(screenA+screenB)*3.5)*pow(38./max(38.,r),1.1);
     float illumination=exp(-pow((r-cavity-3.)/23.,2.))*(.65+.35*exp(-abs(p.y)/32.))*irradiation;
     vec3 dust=mix(uOuter,uInner,illumination*.95);
     // Warm broken inner walls; cooler dark outer clouds establish depth.
     dust*=mix(.72,1.28,illumination)*(.72+.48*rho);
     color+=(1.-alpha)*amount*dust;alpha+=(1.-alpha)*amount;
    }
    if(alpha<.004)discard;
    vec3 point=ro+rd*(first<0.?start:first);vec4 clip=uLocalToClip*vec4(point,1.);
    gl_FragDepth=clamp(.5*clip.z/clip.w+.5,0.,1.);
    gl_FragColor=vec4(color/max(alpha,.0001),alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`
 });
 const volume=new THREE.Mesh(new THREE.BoxGeometry(204,128,204),volumeMaterial);volume.name='agn_dust_density_volume';volume.userData={agnVolumeProxy:true,exportNote:'Replace this density-volume proxy with baked dust clumps; the box is not a physical surface.'};volume.renderOrder=8;torus.add(volume);
 const inverse=new THREE.Matrix4(),cameraWorld=new THREE.Vector3(),direction=new THREE.Vector3();
 volume.onBeforeRender=(renderer,scene,camera)=>{
  volume.updateWorldMatrix(true,false);camera.updateWorldMatrix(true,false);inverse.copy(volume.matrixWorld).invert();
  camera.getWorldPosition(cameraWorld);uniforms.uCamera.value.copy(cameraWorld).applyMatrix4(inverse);
  camera.getWorldDirection(direction);uniforms.uDirection.value.copy(direction).transformDirection(inverse);
  uniforms.uOrtho.value=camera.isOrthographicCamera?1:0;
  uniforms.uLocalToClip.value.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(volume.matrixWorld);
 };
 const pickRay=new THREE.Ray(),pickInverse=new THREE.Matrix4(),pickPoint=new THREE.Vector3();
 volume.raycast=(raycaster,intersections)=>{
  if(!torus.visible||uniforms.uDensityScale.value<.01)return;
  volume.updateWorldMatrix(true,false);pickInverse.copy(volume.matrixWorld).invert();pickRay.copy(raycaster.ray).applyMatrix4(pickInverse);
  let near=0,far=Infinity;
  for(const [key,extent]of [['x',102],['y',64],['z',102]]){
   const o=pickRay.origin[key],d=pickRay.direction[key];if(Math.abs(d)<1e-8){if(Math.abs(o)>extent)return;continue;}
   const a=(-extent-o)/d,b=(extent-o)/d;near=Math.max(near,Math.min(a,b));far=Math.min(far,Math.max(a,b));
  }
  if(far<=near)return;
  const step=Math.max(.9,(far-near)/160);
  for(let t=near;t<far;t+=step){pickRay.at(t,pickPoint);if(density(pickPoint.x,pickPoint.y,pickPoint.z)*uniforms.uDensityScale.value*uniforms.uFade.value<.038)continue;
   const point=pickPoint.clone().applyMatrix4(volume.matrixWorld),distance=point.distanceTo(raycaster.ray.origin);
   if(distance>=raycaster.near&&distance<=raycaster.far)intersections.push({distance,point,object:volume});return;
  }
 };

 const gasTextures=[];
 function makeIonVolume(kind,parent){
  const field=gasPixels(kind),extent=new THREE.Vector3(...field.extent),tex=new THREE.Data3DTexture(field.data,...field.dims);
  tex.format=THREE.RGBAFormat;tex.type=THREE.UnsignedByteType;tex.minFilter=tex.magFilter=THREE.LinearFilter;tex.unpackAlignment=1;tex.needsUpdate=true;gasTextures.push(tex);
  const cool=new THREE.Color(kind==='nlr'?(dark?'#55c4a7':'#197d7b'):(dark?'#8cb2cb':'#52798b'));
  const warm=new THREE.Color(kind==='nlr'?(dark?'#ee9878':'#b76151'):(dark?'#e7b981':'#b47e4e'));
  const u={uVolume:{value:tex},uExtent:{value:extent},uCamera:{value:new THREE.Vector3()},uDirection:{value:new THREE.Vector3()},uLocalToClip:{value:new THREE.Matrix4()},uOrtho:{value:0},uFade:{value:1},uGain:{value:1},uTime:{value:0},uSteps:{value:kind==='nlr'?40:32},uCool:{value:cool},uWarm:{value:warm},uMinY:{value:kind==='nlr'?18:0},uCoefficient:{value:kind==='nlr'?.014:.10}};
  const material=new THREE.ShaderMaterial({uniforms:u,transparent:true,depthTest:true,depthWrite:false,side:THREE.BackSide,
   vertexShader:`varying vec3 vLocal;void main(){vLocal=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
   fragmentShader:`uniform highp sampler3D uVolume;uniform vec3 uExtent,uCamera,uDirection,uCool,uWarm;uniform mat4 uLocalToClip;uniform float uOrtho,uFade,uGain,uTime,uSteps,uMinY,uCoefficient;varying vec3 vLocal;
    void main(){if(uGain<.002||uFade<.002)discard;vec3 rd=uOrtho>.5?uDirection:normalize(vLocal-uCamera),ro=uOrtho>.5?vLocal-rd*dot(vLocal-uCamera,rd):uCamera;
     vec3 inv=1./rd,a=(-uExtent-ro)*inv,b=(uExtent-ro)*inv,lo=min(a,b),hi=max(a,b);float start=max(0.,max(max(lo.x,lo.y),lo.z)),end=min(min(hi.x,hi.y),hi.z);if(end<=start)discard;
     if(max(abs(ro.y+rd.y*start),abs(ro.y+rd.y*end))<uMinY)discard;
     float ds=(end-start)/uSteps,alpha=0.,first=-1.;vec3 sum=vec3(0.);
     for(int i=0;i<48;i++){if(float(i)>=uSteps||alpha>.96)break;float t=start+(float(i)+.5)*ds;vec3 p=ro+rd*t;vec3 gas=texture(uVolume,p/(uExtent*2.)+.5).rgb;if(gas.r<.012)continue;
      float optical=(1.-exp(-gas.r*ds*uCoefficient*uGain))*uFade*smoothstep(2.,12.,t);if(first<0.)first=t;
      float knots=.67+.70*smoothstep(.35,.82,gas.b);vec3 color=mix(uCool,uWarm,smoothstep(.26,.83,gas.g));color*=knots*(1.+.10*sin(uTime*.24+p.y*.07));
      sum+=(1.-alpha)*optical*color;alpha+=(1.-alpha)*optical;
     }
     if(alpha<.004)discard;vec4 clip=uLocalToClip*vec4(ro+rd*(first<0.?start:first),1.);gl_FragDepth=clamp(.5*clip.z/clip.w+.5,0.,1.);gl_FragColor=vec4(sum/max(.0001,alpha),alpha);
     #include <tonemapping_fragment>
     #include <colorspace_fragment>
    }`
  });
  const mesh=new THREE.Mesh(new THREE.BoxGeometry(extent.x*2,extent.y*2,extent.z*2),material);mesh.name=kind==='nlr'?'agn_bipolar_ionization_volume':'agn_broad_line_volume';mesh.userData={agnVolumeProxy:true,ionizedVolume:kind};mesh.renderOrder=kind==='nlr'?6:7;parent.add(mesh);
  const inverse=new THREE.Matrix4(),position=new THREE.Vector3(),direction=new THREE.Vector3();
  mesh.onBeforeRender=(renderer,scene,camera)=>{mesh.updateWorldMatrix(true,false);camera.updateWorldMatrix(true,false);inverse.copy(mesh.matrixWorld).invert();camera.getWorldPosition(position);u.uCamera.value.copy(position).applyMatrix4(inverse);camera.getWorldDirection(direction);u.uDirection.value.copy(direction).transformDirection(inverse);u.uOrtho.value=camera.isOrthographicCamera?1:0;u.uLocalToClip.value.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(mesh.matrixWorld);};
  const ray=new THREE.Ray(),point=new THREE.Vector3(),invM=new THREE.Matrix4();mesh.raycast=(raycaster,hits)=>{if(!parent.visible||u.uGain.value<.01)return;mesh.updateWorldMatrix(true,false);invM.copy(mesh.matrixWorld).invert();ray.copy(raycaster.ray).applyMatrix4(invM);let near=0,far=Infinity;for(const key of ['x','y','z']){const d=ray.direction[key],o=ray.origin[key];if(Math.abs(d)<1e-8){if(Math.abs(o)>extent[key])return;continue;}const a=(-extent[key]-o)/d,b=(extent[key]-o)/d;near=Math.max(near,Math.min(a,b));far=Math.min(far,Math.max(a,b));}if(far<=near)return;const ds=Math.max(.75,(far-near)/170);for(let t=near;t<far;t+=ds){ray.at(t,point);if(ionDensity(kind,point.x,point.y,point.z)[0]*u.uFade.value*u.uGain.value<.04)continue;const worldPoint=point.clone().applyMatrix4(mesh.matrixWorld),distance=worldPoint.distanceTo(raycaster.ray.origin);if(distance>=raycaster.near&&distance<=raycaster.far)hits.push({distance,point:worldPoint,object:mesh});return;}};
  return{uniforms:u,mesh,cool,warm};
 }
 const blrVolume=makeIonVolume('blr',blrFlow),nlrVolume=makeIonVolume('nlr',nlrGas);
 const sky=createAGNSky({THREE,theme});host.add(sky.group);group.add(sky.innerGas);
 const wispMaterials=[];
 function wisp(parent,name,points,width,color,opacity){
  const curve=new THREE.CatmullRomCurve3(points),geometry=new THREE.TubeGeometry(curve,56,width,8,false),position=geometry.attributes.position;
  for(let j=0;j<=56;j++){const p=curve.getPointAt(j/56),scale=Math.pow(Math.sin(j/56*Math.PI),.62);for(let i=0;i<=8;i++){const k=j*9+i;position.setXYZ(k,p.x+(position.getX(k)-p.x)*scale,p.y+(position.getY(k)-p.y)*scale,p.z+(position.getZ(k)-p.z)*scale);}}
  geometry.computeVertexNormals();
  const uniform={uColor:{value:new THREE.Color(color)},uFade:{value:1},uTime:{value:0},uOpacity:{value:opacity}};
  const material=new THREE.ShaderMaterial({uniforms:uniform,transparent:true,depthWrite:false,depthTest:true,side:THREE.DoubleSide,
   vertexShader:`varying vec3 vNormal,vView;varying vec2 vUv;void main(){vec4 p=modelViewMatrix*vec4(position,1.);vView=-p.xyz;vNormal=normalize(normalMatrix*normal);vUv=uv;gl_Position=projectionMatrix*p;}`,
   fragmentShader:`uniform vec3 uColor;uniform float uFade,uOpacity,uTime;varying vec3 vNormal,vView;varying vec2 vUv;void main(){float face=pow(abs(dot(normalize(vNormal),normalize(vView))),1.1);float cloud=.50+.25*sin(vUv.x*19.-uTime*.35)+.25*sin(vUv.x*47.+vUv.y*4.-uTime*.20);float edge=pow(sin(vUv.x*3.14159265),.45);gl_FragColor=vec4(uColor*(.78+.35*cloud),uFade*uOpacity*face*edge*cloud);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>}`
  });
  const mesh=new THREE.Mesh(geometry,material);mesh.name=name;mesh.renderOrder=7;parent.add(mesh);wispMaterials.push({uniform,parent});return mesh;
 }
 for(let i=0;i<22;i++){
  const r=42+(i%6)*6.8,phase=i*2.399963,sweep=.65+(i%4)*.18,points=[];
  for(let j=0;j<=28;j++){const t=j/28,a=phase+t*sweep,rr=r+Math.sin(t*4+i)*2.0;points.push(new THREE.Vector3(Math.cos(a)*rr,(i%2?1:-1)*(5+(r-40)*.16)+Math.sin(a*3+rr*.1)*3.,Math.sin(a)*rr));}
  wisp(dustFlow,'agn_sheared_dust_wisp',points,.7+(i%4)*.22,r<54?(dark?'#d69e68':'#b47d4b'):(dark?'#829ba6':'#668594'),dark?.24:.16);
 }
 function update(time=0,distance=400,dustDensity=1,nlrBrightness=1,skyBrightness=1,layerDistances=null){
  const t=Number.isFinite(time)?time:0,d=Number.isFinite(distance)?Math.max(0,distance):400;
  const td=layerDistances?.torus??d,bd=(layerDistances?.blr??d)/blrScale,nd=(layerDistances?.nlr??d)/nlrScale;
  const physicalView=layerDistances!==null;
  const dustFade=Math.pow(smooth(38,100,td),1.6),blrFade=physicalView?.12+.88*smooth(8,50,bd):.035+.965*smooth(12,40,bd);
  const dust=Number.isFinite(dustDensity)?clamp(dustDensity,0,2):1,nlrGain=Number.isFinite(nlrBrightness)?clamp(nlrBrightness,0,2):1;
  uniforms.uFade.value=dustFade;uniforms.uDensityScale.value=dust;uniforms.uSteps.value=td<90?28:td<220?44:36;torus.visible=torus.userData.modelEnabled!==false&&dustFade>.002&&dust>.002&&td<15000;
  blr.visible=blr.userData.modelEnabled!==false&&bd>.15&&bd<6000;blrFlow.rotation.y=t*.020;blrVolume.uniforms.uFade.value=blrFade;blrVolume.uniforms.uGain.value=physicalView?1.25:1;blrVolume.uniforms.uTime.value=t;
  nlr.visible=nlr.userData.modelEnabled!==false&&nlrGain>.002&&nd>1&&nd<20000;nlrVolume.uniforms.uFade.value=.40+.60*smooth(35,120,nd);nlrVolume.uniforms.uGain.value=nlrGain*(physicalView?2.8:1);nlrVolume.uniforms.uTime.value=t;nlrVolume.uniforms.uSteps.value=nd<70?28:40;
  host.visible=host.userData.modelEnabled!==false;sky.update(t,skyBrightness,innerGasWeight(d,physicalView));
  for(const {uniform}of wispMaterials){uniform.uTime.value=t;uniform.uFade.value=dustFade*dust;}
 }
 // GLB gets a compact editable geometric interpretation, never the volume box.
 function dispose(){const geometries=new Set(),materials=new Set();group.traverse(o=>{if(o.geometry)geometries.add(o.geometry);if(o.material)materials.add(o.material);});for(const g of geometries)g.dispose();for(const m of materials)m.dispose();texture.dispose();for(const tex of gasTextures)tex.dispose();group.removeFromParent();}
 update(0,400);
 return{group,parts,update,dispose};
}
