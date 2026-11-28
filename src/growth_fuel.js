// False-colour hydrogen tracer on the existing stellar surfaces. Parcel positions
// describe an illustrative abundance field, with no assigned transport timescale.
const MAX_PARCELS = 24;
const PI = Math.PI;
const TAU = 2 * PI;
const clamp01 = value => Math.max(0, Math.min(1, value));

// The cut faces, envelope, and mantle folds all have star-local vertex positions.
// Use radius and latitude along the open cut for the mantle, and coordinates on
// the exposed sphere for the convective core. Attribute no radial meaning to a
// surface texture on the core. The same compact kernels are baked into the GLB.
const fieldDeclarations = `
varying vec3 vFuelPoint;
uniform vec4 uFuelCenters[${MAX_PARCELS}];
uniform vec3 uFuelInvWidths[${MAX_PARCELS}];
uniform int uFuelCount;
uniform float uFuelCore, uFuelTurnover, uFuelTime, uFuelFlux;
uniform vec3 uFuelColor;
float fuelAbundance(vec3 p){
  vec3 n=normalize(p);
  vec3 coord=uFuelCore>.5 ? vec3(atan(n.z,-n.x),n.y,0.)
                         : vec3(atan(n.y,-n.x),length(p),n.z);
  float dose=0.;
  for(int i=0;i<${MAX_PARCELS};i++){
    if(i>=uFuelCount)break;
    vec3 d=coord-uFuelCenters[i].xyz;
    d.x=mod(d.x+3.14159265,6.28318531)-3.14159265;
    d*=uFuelInvWidths[i];
    float w=max(0.,1.-dot(d,d));
    dose+=uFuelCenters[i].w*w*w;
  }
  return 1.-exp(-dose);
}`;

function makeField(THREE) {
  return {
    centers:Array.from({length:MAX_PARCELS},()=>new THREE.Vector4()),
    invWidths:Array.from({length:MAX_PARCELS},()=>new THREE.Vector3()),
    count:{value:0}
  };
}

function deposit(field, angle, radial, depth, angularWidth, radialWidth, depthWidth, weight) {
  const i=field.count.value++;
  field.centers[i].set(angle,radial,depth,weight);
  field.invWidths[i].set(1/angularWidth,1/radialWidth,1/depthWidth);
}

export function createGrowthFuel({THREE,star,theme='dark'}) {
  const {radius,core}=star.userData;
  const mantle=makeField(THREE),center=makeField(THREE);
  const timeUniform={value:0},turnover={value:0};
  const pigment=new THREE.Color(theme==='dark'?'#a0e996':'#58a85c');
  const originals=new Map();
  const painted=[];
  const coreMesh=star.getObjectByName('stellar_core');
  const shellMesh=star.getObjectByName('stellar_envelope');
  const structure=star.getObjectByName('stellar_internal_structure');

  function attach(mesh,isCore) {
    painted.push(mesh);
    const material=mesh.material;
    if(originals.has(material))return;
    const field=isCore?center:mantle;
    const compile=material.onBeforeCompile;
    const key=material.customProgramCacheKey;
    const baseKey=key.call(material);
    originals.set(material,{compile,key});
    material.customProgramCacheKey=()=>baseKey+'|growth-fuel-'+(isCore?'core':'mantle');
    material.onBeforeCompile=function(shader,renderer){
      compile.call(this,shader,renderer);
      Object.assign(shader.uniforms,{
        uFuelCenters:{value:field.centers},uFuelInvWidths:{value:field.invWidths},
        uFuelCount:field.count,uFuelColor:{value:pigment},uFuelRadius:{value:radius},
        uFuelCore:{value:isCore?1:0},uFuelTime:timeUniform,uFuelTurnover:turnover,
        uFuelFlux:material.userData.stellarSurfaceUniforms?.uStellarDynamo??{value:0}
      });
      shader.vertexShader=shader.vertexShader
        .replace('#include <common>','#include <common>\nvarying vec3 vFuelPoint; uniform float uFuelRadius;')
        .replace('#include <begin_vertex>','#include <begin_vertex>\nvFuelPoint=position/uFuelRadius;');
      shader.fragmentShader=shader.fragmentShader
        .replace('#include <common>','#include <common>\n'+fieldDeclarations)
        .replace('#include <lights_physical_fragment>',`
          float abundance=fuelAbundance(vFuelPoint);
          vec3 flowN=normalize(vFuelPoint);
          float longitude=atan(flowN.z,-flowN.x)+uFuelTime*(.14+.06*flowN.y);
          float roll=sin(longitude*3.+flowN.y*4.+1.5*sin(flowN.y*4.2-uFuelTime*.31));
          float cells=sin(flowN.y*7.+2.7*roll+uFuelTime*.25);
          diffuseColor.rgb*=1.+uFuelCore*uFuelTurnover*.13*cells;
          // Twisted patches of composition retain the underlying relief and
          // granulation. These marks move across a broad transport front.
          vec3 sampleP=vFuelPoint*vec3(11.,15.,12.);
          float drift=uFuelTime*.44;
          float bend=1.9*sin(sampleP.y*.54+sampleP.x*.33+drift*.38)
                    +.93*sin(sampleP.z*.88-sampleP.x*.76-drift*.65);
          float fold=sin(sampleP.x*.91+sampleP.y*.76+bend+drift);
          float fibres=sin(sampleP.y*1.38+sampleP.z*1.57+2.8*fold
                          +1.3*sin(sampleP.x*.71-sampleP.z*.52)-drift);
          float granular=.5+.5*sin(sampleP.y*3.+sampleP.z*4.1+3.8*fold+fibres);
          float knots=smoothstep(-.65,.88,.65*fold+.35*fibres);
          abundance*=.53+.47*knots;
          vec3 tint=uFuelColor*(.64+.26*knots+.10*granular);
          diffuseColor.rgb=mix(diffuseColor.rgb,tint,abundance);
          totalEmissiveRadiance*=1.-.88*abundance;
          totalEmissiveRadiance+=uFuelColor*.055*abundance;
          // Intermittent field lines are a separate visual diagnostic. This
          // control has no effect on circulation speed or chemical transport.
          float fluxWave=sin(longitude*6.+flowN.y*7.+1.8*sin(flowN.y*5.+longitude)+1.5*cells);
          float fluxFilament=(1.-smoothstep(.025,.17,abs(fluxWave)))
                            *smoothstep(.17,.78,roll)*smoothstep(-.35,.72,cells);
          totalEmissiveRadiance+=vec3(.34,.11,.025)*fluxFilament*uFuelCore*uFuelFlux;
          #include <lights_physical_fragment>`);
    };
    material.needsUpdate=true;
  }
  for(const mesh of star.children){
    if(mesh===coreMesh || mesh===shellMesh || (mesh.isMesh && !mesh.name)){
      attach(mesh,mesh===coreMesh);
    }
  }
  structure?.traverse(mesh=>{if(mesh.isMesh)attach(mesh,false);});

  function update(time=0,step=0,mixing=.5) {
    const t=Number.isFinite(time)?time:0;
    const efficiency=clamp01(Number.isFinite(mixing)?mixing:.5);
    timeUniform.value=t;turnover.value=step===3?1:0;
    mantle.count.value=0;center.count.value=0;

    // The incident flow lands at direction (-.985,.115,.13). At first the
    // tracer is confined to a patch of photosphere, then spreads in the skin.
    const spread=step===0?.26:.84;
    for(let i=0;i<7;i++){
      const s=(i-3)/3;
      const angle=.115+s*spread+.035*Math.sin(t*.67+s*3);
      const radial=(step===0?.971:.937)-(step===0?.008:.025)*Math.abs(s);
      const weight=(1-.63*Math.abs(s))*(.82+.18*Math.cos(t*1.6-Math.abs(s)*5));
      deposit(mantle,angle,radial,.13,.23+.15*Math.abs(s),step===0?.099:.132,.62,weight*2.3);
    }
    if(step<2)return;

    // Overlapping regions of enhanced abundance form an uneven inward front.
    // Local drift bends the edges. No single streamline joins surface to core.
    const inner=step===2?core+.085:.81-(.81-core+.025)*efficiency;
    for(let branch=0;branch<2;branch++){
      const side=branch===0?-1:1;
      for(let i=0;i<8;i++){
        const s=i/7;
        const angle=.115+side*(.11+.47*s+.20*Math.sin(s*4.8-.30*t)*s)
                   +.10*Math.sin(t*.40+s*6.)*s;
        const r=.97+(inner-.97)*s+.016*Math.sin(t*.36+s*5.)*s;
        const weight=(1-.30*s)*(.87+.13*Math.sin(t*.70-s*8.+branch));
        deposit(mantle,angle,r,.08,.26+.34*s,.10+.035*s,.69,1.28*weight);
      }
    }
    if(step!==3)return;

    // Fuel joins rotating convective material progressively across the
    // boundary. Varying the supply changes concentration only. All turnover
    // and longitudinal drift retain the same speed at either slider extreme.
    const delivery=efficiency*efficiency;
    for(let branch=0;branch<2;branch++){
      const side=branch===0?-1:1;
      for(let i=0;i<11;i++){
        const s=i/10;
        const lon=-.05+3.35*s+.10*Math.sin(t*.26+s*3)*s;
        const lat=.08+side*(.21+.35*Math.sin(8.1*s+.38*t))
                  +.16*Math.sin(5.8*s-.31*t);
        const advected=.75+.25*Math.cos(11*s-t*.65+branch);
        deposit(center,lon,lat,0,.63,.28+.07*s,1,
          delivery*1.72*advected*(1-.28*s));
      }
    }
  }

  function dispose() {
    for(const [material,{compile,key}] of originals){
      material.onBeforeCompile=compile;material.customProgramCacheKey=key;material.needsUpdate=true;
    }
    originals.clear();painted.length=0;
  }
  update();
  return {update,dispose};
}
