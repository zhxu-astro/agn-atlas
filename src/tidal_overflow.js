// Resize each cross-section about its own centre. Keep the original vertices
// so a sequence of slider edits and resets cannot accumulate drift.
function sectionWidthControl(geometry, centres, verticesPerSection) {
 const position=geometry.getAttribute('position'), original=position.array.slice();
 let widthScale=1;
 return value=>{
  if(!Number.isFinite(value))return widthScale;
  const scale=Math.max(.5,Math.min(3,value));
  if(scale===widthScale)return widthScale;
  for(let row=0;row<centres.length;row++){
   const {x,y,z}=centres[row];
   for(let j=0;j<verticesPerSection;j++){
    const vertex=row*verticesPerSection+j, k=vertex*3;
    position.setXYZ(vertex,x+(original[k]-x)*scale,y+(original[k+1]-y)*scale,z+(original[k+2]-z)*scale);
   }
  }
  position.needsUpdate=true;
  if(geometry.hasAttribute('normal'))geometry.computeVertexNormals();
  geometry.computeBoundingBox();geometry.computeBoundingSphere();
  widthScale=scale;
  return widthScale;
 };
}

// A short stream from the L1 nozzle along the artist-authored local path.
export function createTidalOverflow(THREE, points, width, colour){
 const curve=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)));
 const strips=64,lanes=10,frames=curve.computeFrenetFrames(strips,false);
 const pos=[],rgba=[],uv=[],indices=[],centres=[],tint=new THREE.Color(colour);
 for(let i=0;i<=strips;i++){
  const t=i/strips,p=curve.getPointAt(t);
  const span=width*(.17+1.05*Math.sin(Math.PI*t*.87));
  for(let j=0;j<=lanes;j++){
   const across=j/lanes*2-1,swirl=.26*Math.sin(t*6+across*2);
   const v=p.clone().addScaledVector(frames.normals[i],across*span)
    .addScaledVector(frames.binormals[i],span*(.38*across+swirl));
   if(j===lanes/2)centres.push(v.clone());
   const edge=Math.pow(Math.max(0,1-across*across),1.65),opacity=edge*(1-Math.pow(t,1.12))*(.55+.38*Math.sin(Math.PI*t));
   pos.push(v.x,v.y,v.z);rgba.push(tint.r,tint.g,tint.b,opacity);uv.push(t,j/lanes);
   if(i<strips&&j<lanes){const a=i*(lanes+1)+j,b=a+lanes+1;indices.push(a,b,a+1,a+1,b,b+1);}
  }
 }
 const geometry=new THREE.BufferGeometry();
 geometry.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
 geometry.setAttribute('color',new THREE.Float32BufferAttribute(rgba,4));
 geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geometry.setIndex(indices);
 const material=new THREE.MeshBasicMaterial({vertexColors:true,transparent:true,side:THREE.DoubleSide,depthWrite:false});
 const clock={value:0};
 material.onBeforeCompile=shader=>{
  shader.uniforms.overflowClock=clock;
  shader.vertexShader='varying vec2 spillUV;\n'+shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nspillUV = uv;');
  shader.fragmentShader='uniform float overflowClock; varying vec2 spillUV;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
   #include <color_fragment>
   float u=spillUV.x, v=spillUV.y;
   float flow=0.5+0.5*cos(18.0*u-2.3*overflowClock+2.0*sin(v*5.0+u*4.0));
   diffuseColor.rgb*=0.7+0.55*flow;
   diffuseColor.a*=0.68+0.32*flow;`);
 };
 const mesh=new THREE.Mesh(geometry,material);mesh.name='localized_overflow';
 return {mesh,setWidthScale:sectionWidthControl(geometry,centres,lanes+1),
  update(time,strength){clock.value=time;material.opacity=Math.min(1,strength*.82);}};
}

// Close-up of the stream. Integrate through a bent gas volume so the nozzle
// has depth when orbited. Vertex colours carry a portable GLB approximation.
export function createRunawayOverflow(THREE, dark) {
 const length=2.43, source=.50, rings=72, sides=32;
 const positions=[], colours=[], indices=[], centres=[];
 const copper=new THREE.Color(dark?'#e88052':'#9d492f');
 const gold=new THREE.Color(dark?'#ffe3ad':'#edb476');
 const smoke=new THREE.Color(dark?'#9c858b':'#845f67');
 const tint=new THREE.Color();
 for(let i=0;i<=rings;i++){
  const x=source-(source+length)*i/rings, u=Math.max(0,-x/length), inlet=Math.max(0,x/source);
  const y=.26*Math.sin(u*Math.PI)-.10*u+.16*inlet;
  const z=.18*u+2.04*u*u+.68*inlet;
  centres.push(new THREE.Vector3(x,y,z));
  const radiusY=.17+.30*u+.55*Math.sqrt(inlet), radiusZ=.18+.41*u+.45*Math.sqrt(inlet);
  for(let j=0;j<=sides;j++){
   const a=j*2*Math.PI/sides, c=Math.cos(a), s=Math.sin(a);
   positions.push(x,y+radiusY*c,z+radiusZ*s);
   tint.copy(copper).lerp(gold,.24+.30*Math.cos(a+u*12)**2).lerp(smoke,.82*u);
   colours.push(tint.r,tint.g,tint.b,.78*(1-inlet)*(1-u*u));
   if(i<rings && j<sides){
    const k=i*(sides+1)+j;
    indices.push(k,k+sides+1,k+1,k+1,k+sides+1,k+sides+2);
   }
  }
 }
 const geometry=new THREE.BufferGeometry();
 geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
 geometry.setAttribute('color',new THREE.Float32BufferAttribute(colours,4));
 geometry.setIndex(indices);
 geometry.computeVertexNormals();
 geometry.computeBoundingBox();
 const resizeSections=sectionWidthControl(geometry,centres,sides+1);
 // Periodic, repeatable noise in material coordinates. Filtering is done by
 // the GPU, keeping the ray integral small even when the plume fills the view.
 const size=32, voxels=new Uint8Array(size**3);
 let seed=1999;
 for(let i=0;i<voxels.length;i++){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  voxels[i]=seed>>>24;
 }
 const noise=new THREE.Data3DTexture(voxels,size,size,size);
 noise.format=THREE.RedFormat;noise.minFilter=noise.magFilter=THREE.LinearFilter;
 noise.wrapS=noise.wrapT=noise.wrapR=THREE.RepeatWrapping;noise.needsUpdate=true;
 const uniforms={gasNoise:{value:noise},gasPhase:{value:0},gasSupply:{value:0},gasWidth:{value:1},
  gasMin:{value:geometry.boundingBox.min},gasMax:{value:geometry.boundingBox.max},
  gasCool:{value:smoke},gasCopper:{value:copper},gasHot:{value:gold}};
 const material=new THREE.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false});
 material.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,uniforms);
  shader.vertexShader='varying vec3 gasPosition,gasRay;\n'+shader.vertexShader.replace('#include <project_vertex>',`
   #include <project_vertex>
   gasPosition=position;
   gasRay=inverse(mat3(modelViewMatrix))*(isOrthographic ? vec3(0.,0.,-1.) : mvPosition.xyz);
  `);
  shader.fragmentShader=`
   varying vec3 gasPosition,gasRay;
   uniform highp sampler3D gasNoise;
   uniform float gasPhase,gasSupply,gasWidth;
   uniform vec3 gasCool,gasCopper,gasHot,gasMin,gasMax;
  `+shader.fragmentShader.replace('#include <opaque_fragment>',`
   vec3 ray=normalize(gasRay);
   vec3 safeRay=mix(vec3(-1.),vec3(1.),step(vec3(0.),ray))*max(abs(ray),vec3(.00001));
   vec3 bound=mix(gasMin-.001,gasMax+.001,step(vec3(0.),ray));
   vec3 hit=(bound-gasPosition)/safeRay;
   float travel=min(min(hit.x,hit.y),hit.z);
   float ds=max(.0001,travel/32.);
   vec3 light=vec3(0.);
   float tau=1.;
   for(int k=0;k<32;k++){
    vec3 p=gasPosition+ray*((float(k)+.5)*ds);
    float u=clamp(-p.x/2.43,0.,1.), inlet=clamp(p.x/.50,0.,1.);
    vec2 centre=vec2(.26*sin(u*3.14159)-.10*u+.16*inlet,.18*u+2.04*u*u+.68*inlet);
    vec2 yz=(p.yz-centre)/(vec2(.17,.18)+vec2(.30,.41)*u+vec2(.55,.45)*sqrt(inlet));
    yz/=gasWidth*mix(.49,1.,gasSupply);
    float r2=dot(yz,yz);
    if(r2>=1.)continue;
    float adv=-p.x*2.4-gasPhase;
    vec3 coords=vec3(adv,yz*(.85+u));
    float n=texture(gasNoise,coords*.11+vec3(.1,.28,.47)).r;
    float detail=texture(gasNoise,coords*.24+vec3(.37,n*.11,.2)).r;
    float knot=.66*n+.34*detail;
    float offset=yz.x-.34*sin(adv*2.2+yz.y*3.+n*2.);
    float peel=exp(-11.*offset*offset);
    float edge=1.-smoothstep(.20,1.,r2);
    float taper=(1.-smoothstep(.42,1.,inlet))*(1.-smoothstep(.60,1.,u));
    float density=edge*taper*(.13+1.62*smoothstep(.25,.80,knot)+.56*peel);
    float absorb=1.-exp(-ds*density*mix(2.7,8.2,gasSupply));
    vec3 local=mix(gasCopper,gasHot,smoothstep(.33,.81,knot)*(.52+.35*peel));
    local=mix(local,gasCool,.73*u*u);
    light+=tau*absorb*local;tau*=1.-absorb;
    if(tau<.014)break;
   }
   float alpha=1.-tau;
   if(alpha<.006)discard;
   gl_FragColor=vec4(light/alpha,alpha);
  `);
 };
 const mesh=new THREE.Mesh(geometry,material);mesh.name='localized_overflow';mesh.renderOrder=3;
 function setWidthScale(scale){uniforms.gasWidth.value=resizeSections(scale);}
 function update(phase,supply){
  uniforms.gasPhase.value=phase;uniforms.gasSupply.value=supply;
  material.opacity=.35+.61*supply;
 }
 function dispose(){geometry.dispose();material.dispose();noise.dispose();}
 return {mesh,setWidthScale,update,dispose};
}
