import * as THREE from 'three';
import { createDevEditor } from './dev_editor.js';
import { bindSceneLayout } from './scene_layout.js';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { createTidalOverflow } from './tidal_overflow.js';
import { buildRocheLobeContour, tidalSurfaceFactor } from './tidal_geometry.js';
import { LUMINOSITY, classFor, haloColor, haloOpacity, haloScale } from './luminosity.js';
import { enhanceStellarMaterial } from './stellar_materials.js';
import { createStellarStructure } from './stellar_structure.js';
import { createGasStream, createStellarWind } from './gas_streams.js';
import { createGrowthFuel } from './growth_fuel.js';
import { MERGER_STEPS, createMergerLesson } from './merger_lesson.js';
import { INFLATION_STEPS, createInflationLesson } from './inflation_lesson.js';
import { createTidalOrbitLesson } from './tidal_orbit_lesson.js';
import { AGN_DISK_OUTER_RS, createBHCap, createSMBHJet } from './blackhole_effects.js';
import { createAGNEnvironment } from './agn_environment.js';
import { createAGNFlight } from './agn_flight.js';
import * as physicalScales from './agn_scales.js';

let devEditor=null,overflowFlow=null;
const defaultSettings=Object.freeze({dynamo:1,wind:1,spin:1,beaming:1,jet:1,jetLength:1,dustDensity:1,nlrBrightness:1,skyBrightness:1,flowSpeed:1,keyLight:3});
const modelSettings={...defaultSettings};
const params=new URLSearchParams(location.search);
const growthSteps=[
 {title:'Gas from the disk reaches the star',text:'Follow the green stream. Hydrogen-rich gas from the disk reaches the surface and spreads through the outer layers first.',label:'component_accretion',callout:'Fresh hydrogen',site:[-.985,.115,.13],inflow:1,wind:.2},
 {title:'A wind carries gas away',text:'A stellar wind carries some surface gas away. Green traces the fresh hydrogen that stays in the envelope.',label:'component_winds',callout:'Stellar wind',site:[1.12,.18,-.15],inflow:.48,wind:1},
 {title:'Fresh hydrogen mixes inward',text:'In the cutaway, follow the green tracer as hydrogen spreads from the outer layers toward the edge of the gold core.',label:'component_fuel',callout:'Envelope mixing',site:[-.64,.12,.08],inflow:.24,wind:.22},
 {title:'How much fuel reaches the core?',text:'Adjust the mixing efficiency. With the gas supply and wind held fixed, compare how much hydrogen reaches the core over the same interval.',label:'component_fuel',callout:'Core fuel',site:[.15,.03,.44],inflow:.24,wind:.22}
];
const orbitStages=[
 {stage:'compact',labels:['component_inflation','component_smbh'],callouts:{component_inflation:'Orbiting star'}},
 {stage:'inflating',labels:['component_inflation','component_smbh'],callouts:{component_inflation:'Expanding envelope'}},
 {stage:'overflow',labels:['component_overflow','component_isco'],callouts:{component_overflow:'L1 overflow'}}
];
const sceneSteps={growth:growthSteps,merger:MERGER_STEPS,inflated:INFLATION_STEPS,
 tides:INFLATION_STEPS.map((step,i)=>({...step,...orbitStages[i]}))};
const isTidalMode=mode=>mode==='tides'||mode==='inflated';
const sceneKey=mode=>isTidalMode(mode)?'tides':mode;
const requestedMode=params.get('mode')||(params.get('poster')==='1'?'overview':'agn');
let tidalViewPreference=['star','orbit'].includes(params.get('view'))?params.get('view')
 :requestedMode==='inflated'?'star':null;
function tidalRenderMode(index){
 return (tidalViewPreference??(index===0?'orbit':'star'))==='star'?'inflated':'tides';
}
const initialGrowthMix=Number(params.get('mix')??.7);
const overflowWidthInput=document.querySelector('#overflowWidth');
const defaultOverflowWidth=Number(overflowWidthInput.defaultValue);
function displayWidth(value){
 return Number.isFinite(value)?THREE.MathUtils.clamp(Math.round(value*10)/10,Number(overflowWidthInput.min),Number(overflowWidthInput.max)):defaultOverflowWidth;
}
const linkedTidalIndex=params.has('step')?Math.max(0,Number(params.get('step'))-1):Math.max(0,orbitStages.findIndex(stage=>stage.stage===params.get('stage')));
const initialMode=isTidalMode(requestedMode)?(params.get('poster')==='1'&&!params.has('step')&&!tidalViewPreference?'tides':tidalRenderMode(linkedTidalIndex)):requestedMode;
const state={scale:params.get('scale')==='physical'?'physical':'illustrated',theme:params.get('theme')==='dark'?'dark':params.get('theme')==='light'||initialMode==='agn'?'light':'dark',labels:params.get('labels')!=='0',labelMode:params.get('detail')==='1'?'full':'poster',mode:initialMode,layout:params.get('layout')==='column'?'column':'catalog',tidalStage:['compact','inflating','overflow'].includes(params.get('stage'))?params.get('stage'):'overflow',surface:params.get('surface')!=='matte',poster:params.get('poster')==='1',luminosity:params.get('lum')!=='0',animate:params.get('flow')==='1'||(params.get('poster')!=='1'&&params.get('animate')!=='0'&&params.get('flow')!=='0'),ready:false};
if(state.poster)document.body.classList.add('poster');
const fullViews=new Set(state.poster?Object.keys(sceneSteps):[]);
const hasFullDiagram=mode=>mode==='merger'||mode==='tides'||mode==='inflated';
if(params.has('step'))fullViews.delete(sceneKey(initialMode));
if(hasFullDiagram(initialMode)&&params.get('guide')==='0')fullViews.add(sceneKey(initialMode));
state.steps=Object.fromEntries(Object.keys(sceneSteps).map(mode=>[mode,0]));
Object.defineProperty(state.steps,'inflated',{enumerable:true,get(){return this.tides;},set(index){this.tides=index;}});
const initialStep=Number(params.get('step'));
if(sceneSteps[initialMode]&&params.has('step')&&Number.isInteger(initialStep)){
 state.steps[initialMode]=THREE.MathUtils.clamp(initialStep-1,0,sceneSteps[initialMode].length-1);
}else if(isTidalMode(initialMode)&&(params.has('stage')||state.poster)){
 state.steps.tides=sceneSteps.tides.findIndex(s=>s.stage===state.tidalStage);
}
Object.defineProperty(state,'growthStep',{enumerable:true,get:()=>state.steps.growth});
state.growthMix=Number.isFinite(initialGrowthMix)?THREE.MathUtils.clamp(initialGrowthMix,0,1):.7;
state.overflowWidth=displayWidth(Number(params.get('width')||defaultOverflowWidth));
let growthFuel=null,sceneLesson=null;
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
let lessonStart=0,lessonStill=state.poster||reducedMotion.matches||!state.animate;
const lessonActive=()=>Boolean(sceneSteps[state.mode])&&!fullViews.has(sceneKey(state.mode));
const growthLesson=()=>state.mode==='growth'&&lessonActive();
const currentStep=()=>sceneSteps[state.mode][state.steps[state.mode]];
const stepAllowsLabel=id=>!lessonActive()||((!currentStep().labels||currentStep().labels.includes(id))&&sceneLesson?.allowsLabel?.(id)!==false);
const posterLabelText={immortal:'Immortal star',metamorphic:'Metamorphic star',compact:'BH / NS',rejuvenated:'Rejuvenated star',merger:'Runaway merger',smbh:'Central SMBH',tidal_process:'Runaway tidal inflation',tidal_inflated:'Inflated star',overview_bh_collision:'Star–BH collision'};
const labelShown=l=>state.labels&&stepAllowsLabel(l.id)&&!(state.mode==='tides'&&state.tidalStage!=='overflow'&&['component_overflow','component_l1'].includes(l.id))&&!(state.mode==='tides'&&state.tidalStage==='compact'&&l.id==='component_roche')&&(state.mode!=='overview'||state.labelMode==='full'||Object.hasOwn(posterLabelText,l.id));
const labelText=l=>lessonActive()&&currentStep().callouts?.[l.id]||baseLabelText(l);
const baseLabelText=l=>state.mode==='tides'&&l.id==='component_inflation'&&state.tidalStage!=='overflow'?(state.tidalStage==='compact'?'Compact star':'Inflating star'):state.mode==='overview'&&state.labelMode==='poster'?(posterLabelText[l.id]||l.text):l.text;
const palettes={light:{bg:'#f6f8fa',ink:'#14313c',soft:'#829da7',teal:'#167c8b',blue:'#378ca2',coral:'#e4936d',core:'#d7774c',arrow:'#3c6472',disk:'#a4c0c8',line:'#8aa8b3',accent:'#087e8a'},dark:{bg:'#081a24',ink:'#e6f3f6',soft:'#8fb0bd',teal:'#2a8fa0',blue:'#4a9db0',coral:'#f0a07a',core:'#f2a271',arrow:'#a9c9d5',disk:'#2a6f86',line:'#6d97a6',accent:'#7fe0dd'}};
let palette=palettes[state.theme];
const host=document.querySelector('#webgl'),stage=document.querySelector('#stage'),labelHost=document.querySelector('#labels');
const lumToggle=document.querySelector('#lumToggle'),lumLegend=document.querySelector('#lumLegend');
const scene=new THREE.Scene();
const diagramCamera=new THREE.OrthographicCamera(-17,17,11.3,-11.3,.1,120);
const agnCamera=new THREE.PerspectiveCamera(42,1,.12,2400);
let camera=state.mode==='agn'?agnCamera:diagramCamera;
const renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,powerPreference:'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setClearColor(palette.bg,1);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.0;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;host.appendChild(renderer.domElement);
const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.dampingFactor=.08;controls.minZoom=.3;controls.maxZoom=48;controls.maxPolarAngle=Math.PI-.01;controls.minPolarAngle=.01;controls.enablePan=true;
const world=new THREE.Group();scene.add(world);
const hemi=new THREE.HemisphereLight(0xf4fbff,0x617d8b,1.4);scene.add(hemi);
const key=new THREE.DirectionalLight(0xfff8f2,3.0);key.position.set(-7,17,13);key.castShadow=true;key.shadow.mapSize.set(2048,2048);Object.assign(key.shadow.camera,{left:-18,right:18,top:18,bottom:-18,near:.1,far:60});key.shadow.bias=-.0005;key.shadow.normalBias=.025;key.shadow.radius=5;scene.add(key);
const fill=new THREE.DirectionalLight(0xb7eaff,1.2);fill.position.set(12,8,-9);scene.add(fill);
const rim=new THREE.DirectionalLight(0xffffff,1.5);rim.position.set(-9,5,-12);scene.add(rim);
const objects={},labels=[],materials=[],geometries=[];let dirty=true,columnSVG=null,luminosityGroup=null;const lumHalos=new Map(),lumBindings=new Map(),stellarStructures=[],coreFields=[],gasCues=[],bhCaps=[];let artistClock=0,mixingClock=0,diskClock=0,smbhJet=null;let allArrows=new THREE.Group(),sourceGroup=new THREE.Group(),tidalGroup=new THREE.Group();world.add(allArrows,sourceGroup,tidalGroup);
controls.addEventListener('change',()=>{dirty=true});
const nucleus=new THREE.Vector3(0,.3,5.5),viewDirection=new THREE.Vector3(),diskAxis=new THREE.Vector3();
const flightToggle=document.querySelector('#flightToggle'),flightProgress=document.querySelector('#flightProgress');
const regionLabel=document.querySelector('#agnRegion'),distanceLabel=document.querySelector('#agnDistance'),inclinationLabel=document.querySelector('#agnInclination');
let agnEnvironment=null;
const getNucleus=()=>objects.smbh?.getWorldPosition(nucleus)??nucleus;
let flight;
function configureFlight(){
 flight?.dispose();
 const physical=state.scale==='physical';
 flight=createAGNFlight({THREE,camera:agnCamera,controls,getCenter:getNucleus,
  duration:physical?22:14,path:physical?physicalScales.AGN_SCALES.flightPath:{},
  onChange:()=>{dirty=true;},onStateChange:syncFlightUI});
}
configureFlight();

function syncFlightUI(){
 if(state.mode!=='agn'||!flight)return;
 const {playing,progress}=flight.getState();
 const caption=playing?'Pause flight':progress>=1?'Fly again':progress>0?'Continue inward':'Fly inward';
 if(flightToggle.textContent!==caption)flightToggle.textContent=caption;
 const step=String(Math.round(progress*1000));
 if(flightProgress.value!==step)flightProgress.value=step;
 const description=Math.round(progress*100)+'% of the path to the core';
 if(flightProgress.getAttribute('aria-valuetext')!==description)flightProgress.setAttribute('aria-valuetext',description);
}
function updateAGNView(){
 if(!agnEnvironment)return;
 const center=getNucleus(),distance=camera.position.distanceTo(center);
 const physical=state.scale==='physical';
 const levels=physical?physicalScales.updatePhysicalView({camera,environment:agnEnvironment,distance}):null;
 agnEnvironment.update(artistClock,distance,modelSettings.dustDensity,modelSettings.nlrBrightness,modelSettings.skyBrightness,levels);
 viewDirection.subVectors(camera.position,center).normalize();
 const axis=diskAxis.set(0,1,0).transformDirection(objects.smbh.matrixWorld);
 const inclination=THREE.MathUtils.radToDeg(Math.acos(Math.min(1,Math.abs(viewDirection.dot(axis)))));
 const reference=physical?physicalScales.describePhysicalRadius(distance):physicalScales.describeIllustratedView(distance,inclination);
 const region=reference.region;
 const distanceText=physical?'Camera distance '+reference.distanceText:reference.distanceText;
 const angle=Math.round(inclination)+'° from the disk axis';
 if(regionLabel.textContent!==region)regionLabel.textContent=region;
 if(distanceLabel.textContent!==distanceText)distanceLabel.textContent=distanceText;
 if(inclinationLabel.textContent!==angle)inclinationLabel.textContent=angle;
 syncFlightUI();
}
function startAutomaticFlight(){
 if(state.mode==='agn'&&params.get('fly')==='1'&&!state.poster&&!devEditor?.enabled)flight.play({automatic:true});
}
function enterView(){
 if(state.mode!=='agn'){posterCamera();return;}
 flight.setProgress(0);
 if(state.ready)startAutomaticFlight();
}
const mat=(color,extra={})=>{const m=new THREE.MeshPhysicalMaterial({color,metalness:.03,roughness:.68,specularIntensity:.35,clearcoat:.06,clearcoatRoughness:.5,...extra});materials.push(m);return m};
function stellarDetail(material,strength=.68,core=false){
 if(!state.surface)return material;
 return enhanceStellarMaterial(material,{THREE,strength,core,theme:state.theme});
}
const V=(x,y,z)=>new THREE.Vector3(x,y,z);
function sphere(radius,material,segments=56){const g=new THREE.SphereGeometry(radius,segments,40);geometries.push(g);const m=new THREE.Mesh(g,material);m.castShadow=true;m.receiveShadow=true;return m}
function ring(radius,colour,{height=.035,dashed=false,opacity=.5,parent=world,center=[0,0,5.5],width=1}={}){const ps=[];for(let i=0;i<=160;i++){const a=i/160*Math.PI*2;ps.push(V(Math.cos(a)*radius,height,Math.sin(a)*radius));}const geo=new THREE.BufferGeometry().setFromPoints(ps);const material=dashed?new THREE.LineDashedMaterial({color:colour,transparent:true,opacity,dashSize:.12,gapSize:.10}):new THREE.LineBasicMaterial({color:colour,transparent:true,opacity,linewidth:width});const l=new THREE.Line(geo,material);l.computeLineDistances();l.position.set(...center);parent.add(l);return l}
function cutFace(r,ri,phi,material){const vertices=[];for(let i=0;i<64;i++){const a=i/64*Math.PI,b=(i+1)/64*Math.PI;const f=(rad,t)=>[-rad*Math.cos(phi)*Math.sin(t),rad*Math.cos(t),rad*Math.sin(phi)*Math.sin(t)];const A=f(r,a),B=f(r,b),C=f(ri,b),D=f(ri,a);vertices.push(...A,...B,...D,...B,...C,...D)}const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));g.computeVertexNormals();const mesh=new THREE.Mesh(g,material);mesh.castShadow=true;return mesh}
function star(name,position,radius,{core=.43,colour=palette.blue,coreColour=palette.coral,cut=true,mixing=false,mixingColour=palette.accent,coreFlat=false,diffuse=false,group=sourceGroup}={}){
 const g=new THREE.Group();g.name=name;g.position.set(...position);g.userData={kind:'star',name,radius,core,units:'schematic world units, not a physical scale'};
 const shellMat=mat(colour,{roughness:diffuse?.83:.72,metalness:.03,clearcoat:diffuse?.02:.07,clearcoatRoughness:.4,transparent:diffuse,opacity:diffuse?.13:1,depthWrite:!diffuse});
 stellarDetail(shellMat,.68);
 const coreMat=['#020609','#03070b'].includes(coreColour)?new THREE.MeshBasicMaterial({color:coreColour}):stellarDetail(mat(coreColour,{roughness:.72,emissive:coreColour,emissiveIntensity:.025,metalness:0}),.42,true);
 if(cut){const phi=.96*Math.PI,len=1.08*Math.PI;const shell=new THREE.Mesh(new THREE.SphereGeometry(radius,64,48,phi,len),shellMat);shell.name='stellar_envelope';shell.castShadow=true;shell.receiveShadow=true;g.add(shell);const faceMat=mat(colour,{roughness:.68,metalness:0,side:THREE.DoubleSide,transparent:diffuse,opacity:diffuse?.24:1,depthWrite:!diffuse});g.add(cutFace(radius,radius*core,phi,faceMat),cutFace(radius,radius*core,phi+len,faceMat));const c=sphere(radius*core,coreMat);c.name='stellar_core';g.add(c);}
 else {const envelope=sphere(radius,shellMat);envelope.name='stellar_envelope';g.add(envelope);if(diffuse){const c=sphere(radius*core,coreMat);c.name='stellar_core';g.add(c);}}
 if(diffuse){const haze=new THREE.Mesh(new THREE.SphereGeometry(radius*1.035,64,48),new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.FrontSide,uniforms:{col:{value:new THREE.Color(colour)}},vertexShader:'varying vec3 vN;varying vec3 vV;void main(){vec4 p=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=normalize(-p.xyz);gl_Position=projectionMatrix*p;}',fragmentShader:'varying vec3 vN;varying vec3 vV;uniform vec3 col;void main(){float f=pow(1.-abs(dot(normalize(vN),normalize(vV))),2.3);gl_FragColor=vec4(col,.045+.42*f);}'}));haze.name='envelope_haze';g.add(haze);}
 if(diffuse)g.traverse(o=>{if(o.isMesh){o.castShadow=false;o.receiveShadow=false;}});
 if(['asset_bh_envelope','low_mass_bh_bound'].includes(name)){
  const shadow=g.getObjectByName('stellar_core');shadow.visible=false;shadow.userData.shadowProxy=true;
  attachBHCap(g,radius*core);
 }
 if(cut&&coreMat.userData.stellarSurfaceUniforms?.uStellarDynamo)coreFields.push(coreMat.userData.stellarSurfaceUniforms);
 if(state.surface&&cut&&!diffuse)stellarStructures.push(createStellarStructure({THREE,star:g,radius,core,colour,coreColour,theme:state.theme}));
 group.add(g);objects[name]=g;return g;
}
function tubeCurve(name,points,{colour=palette.arrow,width=.032,head=true,dashed=false,dashedTube=false,opacity=.9,parent=allArrows}={}){
 if(state.mode==='overview'&&parent===allArrows){
  width*=.70;opacity*=.59;
 }
 const curve=new THREE.CatmullRomCurve3(points.map(p=>V(...p)),false,'centripetal');const g=new THREE.Group();g.name=name;
 if(dashed&&dashedTube){for(let i=0;i<5;i++){const start=i/5,end=Math.min(1,start+.13),pts=[];for(let j=0;j<=8;j++)pts.push(curve.getPoint(start+(end-start)*j/8));const segment=new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),12,width,8,false),mat(colour,{roughness:.8,transparent:true,opacity,metalness:0}));g.add(segment)}}
 else if(dashed){const geo=new THREE.BufferGeometry().setFromPoints(curve.getPoints(100));const m=new THREE.LineDashedMaterial({color:colour,dashSize:.16,gapSize:.12,transparent:true,opacity});const l=new THREE.Line(geo,m);l.computeLineDistances();g.add(l)}else{const mesh=new THREE.Mesh(new THREE.TubeGeometry(curve,70,width,8,false),mat(colour,{roughness:.5,transparent:true,opacity,metalness:0}));g.add(mesh)}
 if(head){const end=curve.getPoint(1),dir=curve.getTangent(1).normalize();const cone=new THREE.Mesh(new THREE.ConeGeometry(width*3.7,width*9.5,12),mat(colour,{roughness:.4,transparent:true,opacity}));cone.position.copy(end);cone.quaternion.setFromUnitVectors(V(0,1,0),dir);g.add(cone)}g.userData.curve=curve;parent.add(g);return g;
}
function glowSprite(rgb,size,position,opacity=.3){
 const c=document.createElement('canvas');c.width=c.height=256;const x=c.getContext('2d');
 const g=x.createRadialGradient(128,128,0,128,128,128);
 g.addColorStop(0,'rgba('+rgb[0]+','+rgb[1]+','+rgb[2]+','+opacity+')');
 g.addColorStop(.45,'rgba('+rgb[0]+','+rgb[1]+','+rgb[2]+','+opacity*.38+')');
 g.addColorStop(1,'rgba('+rgb[0]+','+rgb[1]+','+rgb[2]+',0)');
 x.fillStyle=g;x.fillRect(0,0,256,256);
 const tex=new THREE.CanvasTexture(c);tex.needsUpdate=true;
 const mat=new THREE.SpriteMaterial({map:tex,transparent:true,depthWrite:false,depthTest:true,blending:THREE.AdditiveBlending,opacity:1});
 const sp=new THREE.Sprite(mat);sp.scale.set(size,size,1);sp.position.set(...position);sp.renderOrder=-20;sp.userData.glowTexture=tex;world.add(sp);return sp;
}
function addLabel(id,text,position,{small='',type='',dx=0,dy=0,anchor='center',scope='all'}={}){const el=document.createElement('div');el.className='label '+type;el.dataset.id=id;el.innerHTML=text+(small?'<small>'+small+'</small>':'');labelHost.appendChild(el);labels.push({id,text,small,position:V(...position),dx,dy,anchor,el,type,scope});return el}
function attachBHCap(parent,radius,outerRs=12){
 const cap=createBHCap({THREE,radius,theme:state.theme,outerRs});
 parent.add(cap.group);bhCaps.push(cap);return cap;
}
function shadowProxy(radius,name){
 const mesh=sphere(radius,new THREE.MeshBasicMaterial({color:'#020408'}));
 mesh.name=name;mesh.userData.shadowProxy=true;mesh.visible=false;return mesh;
}
function updateBlackholeEffects(){
 const t=diskClock;
 for(const cap of bhCaps){cap.setParameters({beaming:modelSettings.beaming});cap.faceCamera(camera);cap.update(t);}
 if(smbhJet){smbhJet.setParameters({length:modelSettings.jetLength});smbhJet.update(artistClock,modelSettings.jet);}
}
function buildDiskAssembly(){
 const bh=new THREE.Group();
 bh.name='central_smbh';bh.position.set(0,.3,5.5);bh.userData.radius=1.45;
 bh.add(shadowProxy(1.05,'central_shadow'));
 world.add(bh);objects.smbh=bh;attachBHCap(bh,1.05,state.mode==='agn'?AGN_DISK_OUTER_RS:28);
 smbhJet=createSMBHJet({THREE,radius:1.05,theme:state.theme,extended:state.mode==='agn'});bh.add(smbhJet.group);
 if(state.mode==='overview')bh.traverse(o=>o.layers.set(1));
 if(state.mode==='overview')addLabel('smbh','Central SMBH',bh.position.toArray(),{dy:58});
}
function buildOverviewBHCollision(){
 // Compact, integrated side branch: stellar-mass BH collisions are distinct from the central SMBH TDE channel.
 const junction=[10.0,.55,2.35];
 tubeCurve('star_bh_collision_branch',[[7.75,.50,1.15],[8.45,.48,1.72],[9.10,.50,1.98],junction],{colour:palette.accent,width:.036,opacity:.95});
 const left=[10.55,-1.05,4.12],right=[12.65,-1.05,4.12];
 tubeCurve('star_bh_bound_branch',[junction,[10.05,.20,2.65],[10.65,-.45,3.30],left],{colour:palette.accent,width:.029,opacity:.82});
 tubeCurve('star_bh_unstable_branch',[junction,[11.45,.25,2.48],[12.85,-.35,3.15],right],{colour:palette.coral,width:.029,opacity:.88});
 // Bound BH-star envelope: translucent outer envelope, compact embedded BH and a restrained inner-flow torus.
 const bound=new THREE.Group();bound.position.set(...left);bound.name='overview_bhstar_bound';bound.userData.radius=.82;
 const envMat=mat(palette.blue,{roughness:.32,metalness:.02,transparent:true,opacity:.20,depthWrite:false,clearcoat:.5,clearcoatRoughness:.2,side:THREE.DoubleSide});
 const env=new THREE.Mesh(new THREE.SphereGeometry(.82,72,56),envMat);env.name='bound_envelope_volume';env.scale.set(1.08,.86,.94);bound.add(env);
 const haze=new THREE.Mesh(new THREE.SphereGeometry(.86,64,48),new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.FrontSide,uniforms:{col:{value:new THREE.Color(palette.blue)}},vertexShader:'varying vec3 vN;varying vec3 vV;void main(){vec4 p=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=normalize(-p.xyz);gl_Position=projectionMatrix*p;}',fragmentShader:'varying vec3 vN;varying vec3 vV;uniform vec3 col;void main(){float f=pow(1.-abs(dot(normalize(vN),normalize(vV))),2.4);gl_FragColor=vec4(col,.025+.28*f);}'}));haze.scale.copy(env.scale);bound.add(haze);
 const bh=shadowProxy(.13,'embedded_stellar_mass_bh');
 bound.add(bh);attachBHCap(bound,.13);
 sourceGroup.add(bound);objects.overview_bhstar_bound=bound;
 // Shock-heated branch: distorted envelope, curved shock cap and asymmetric wake.
 const unstable=new THREE.Group();unstable.position.set(...right);unstable.name='overview_bhstar_unstable';unstable.userData.radius=.86;
 const shellMat=mat(palette.blue,{roughness:.48,metalness:.01,transparent:true,opacity:.19,depthWrite:false,side:THREE.DoubleSide});
 const shell=new THREE.Mesh(new THREE.SphereGeometry(.86,72,56),shellMat);shell.scale.set(1.16,.78,.88);shell.rotation.z=-.18;unstable.add(shell);
 const core=sphere(.22,mat(palette.core,{roughness:.45,emissive:palette.core,emissiveIntensity:.12}));core.position.set(-.06,.02,.0);unstable.add(core);
 const bh2=sphere(.115,new THREE.MeshBasicMaterial({color:'#020609'}));bh2.position.set(-.04,.03,.02);unstable.add(bh2);
 const shockPts=[];for(let i=0;i<=70;i++){const a=-Math.PI*.62+i/70*Math.PI*1.23;shockPts.push(V(.05+Math.cos(a)*.91,.10+.04*Math.sin(a*2),Math.sin(a)*.73));}
 const shock=new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(shockPts),120,.038,10,false),mat(palette.coral,{roughness:.35,emissive:palette.coral,emissiveIntensity:.25,metalness:.05}));shock.name='asymmetric_shock_front';unstable.add(shock);
 const shockInnerPts=shockPts.filter((_,i)=>i%2===0).map(p=>V(p.x-.04,p.y+.015,p.z-.015));
 const shockInner=new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(shockInnerPts),80,.012,8,false),new THREE.MeshBasicMaterial({color:'#ffd0a4',transparent:true,opacity:.75}));unstable.add(shockInner);
 // Asymmetric wake plume, tapered into three filaments.
 for(let k=0;k<3;k++){const pts=[];for(let i=0;i<=24;i++){const t=i/24;pts.push(V(.55+t*(.95+.18*k),.08+.18*t+.05*Math.sin(t*8+k),-.05+(k-1)*.12+t*(.20+.12*k)));}const plume=new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),48,.027-.005*k,7,false),mat(k===1?palette.coral:'#d58a68',{roughness:.7,transparent:true,opacity:.72-.12*k}));plume.name='shock_wake_'+k;unstable.add(plume)}
 // Deterministic sparse ejecta particles around the shock; deliberately not a volumetric explosion.
 for(let i=0;i<42;i++){const a=i*2.399963,rr=.88+(i%7)*.085;const dot=sphere(.012+(i%3)*.004,new THREE.MeshBasicMaterial({color:i%4===0?'#ffd0a4':palette.coral,transparent:true,opacity:.20+(i%4)*.10}),8);dot.position.set(.48+Math.cos(a)*rr,.10+(i%5)*.035,Math.sin(a)*rr*.78);dot.name='shock_ejecta_'+i;dot.userData.phase=i*2.399963;unstable.add(dot)}
 sourceGroup.add(unstable);objects.overview_bhstar_unstable=unstable;
 // Labels and branch identity; concise enough to survive the overview scale.
 addLabel('overview_bh_collision','Star–BH collision',[9.95,-.42,2.45],{dx:56,dy:-8,type:'tidal'});
 addLabel('overview_bh_bound','Bound envelope',left,{dx:-58,dy:70,type:'tidal'});
 addLabel('overview_bh_unstable','Unstable envelope',right,{dx:-24,dy:112,type:'tidal'});

 world.userData.overviewBHCollision={
  source:'Shi et al. (2026), star–BH collision study',
  stellarModelMass:100,
  lowMassBH:{upperBound:10,outcome:'extended bound BH-star envelope'},
  highMassBH:{lowerBound:30,outcome:'shock-heated dynamically unstable envelope'},
  intermediateMassRange:'not interpolated',
  longTermFate:'not established',
  schematic:true,notToScale:true,
  nodes:{junction,left,right}
 };
}

function buildOriginal(){
 const specs=[
 ['proto_left',[-10.8,.75,-5.8],.26,{cut:false,colour:'#a6c9d8'}],
 ['balance',[-8.8,.85,-2.0],.82,{cut:false,colour:palette.teal}],
 ['immortal',[-10.0,.85,2.15],.78,{core:.50,colour:'#e89a3a',coreColour:'#c46a16',cut:true,mixing:true,mixingColour:'#ffcf6a',coreFlat:false}],
 ['metamorphic',[-4.9,.9,.2],.75,{core:.72,coreColour:'#ca6f42'}],
 ['hpoor',[-.65,.8,-3.6],.48,{core:.72,coreColour:'#bc643c'}],
 ['proto_right',[10.3,.65,-5.7],.26,{cut:false,colour:'#a6c9d8'}],
 ['rejuvenated',[7.0,.95,.65],1.0,{core:.36,coreColour:'#f3c3a6'}]
 ];for(const s of specs)star(...s);
 // A slanted comb: successive incoming stars enter one smooth evolving-remnant
 // trajectory from the same side. These are schematic encounters, not tracks.
 const spine=[[.15,.45,-3.5],[2.3,.5,-3.15],[4.0,.55,-2.2],[5.35,.55,-1.15],[5.97,.55,-.32]];
 const runaway=tubeCurve('runaway_merger',spine,{colour:palette.accent,width:.045,opacity:.95});
 const mergerJoins=[.35,.59,.81],hrRadii=[.38,.40,.36];
 for(let i=0;i<mergerJoins.length;i++){
  const join=runaway.userData.curve.getPoint(mergerJoins[i]);
  const start=join.clone().add(V(-.85,.4,-2.55));
  star('runaway_hrich_'+(i+1),start.toArray(),hrRadii[i],{cut:false,colour:palette.teal});
  const hrPath=[start.clone().add(V(.10,-.06,.40)),join.clone().add(V(-.65,.16,-1.30)),join.clone().add(V(-.38,.05,-.40)),join];
  tubeCurve('runaway_hrich_path_'+(i+1),hrPath.map(p=>p.toArray()),{colour:palette.accent,width:.032,opacity:.94});
 }
 const compact=new THREE.Group();compact.position.set(.6,.28,.5);compact.rotation.x=-.34;compact.userData.radius=.46;compact.add(shadowProxy(.22,'compact_shadow'));sourceGroup.add(compact);objects.compact=compact;attachBHCap(compact,.22);
 tubeCurve('accretion_left',[[-10.3,.7,-5.7],[-9.4,.65,-4.6],[-8.8,.6,-3.0]]);
 tubeCurve('standard_mixing',[[-8.0,.55,-1.4],[-6.7,.5,-.2],[-5.85,.5,.0]]);
 tubeCurve('extra_mixing',[[-8.9,.5,-1.1],[-9.15,.4,.1],[-9.7,.4,1.05]],{colour:palette.accent,width:.035,opacity:.9});

 tubeCurve('fuel_loss',[[-4.4,.5,-.65],[-3.1,.5,-2.5],[-1.5,.5,-3.6]]);
 tubeCurve('no_merger',[[-.6,.45,-2.75],[-.3,.4,-1.2],[.2,.35,.2]],{colour:palette.accent,width:.035,opacity:.9});
 tubeCurve('accretion_right',[[9.7,.45,-5.9],[7.0,.45,-6.6],[3.85,.45,-5.35]]);

tubeCurve('post_merger',[[8.1,.5,.7],[9.4,.45,-.25],[10.8,.4,-.55],[12.7,.4,-.15]],{opacity:.55});
 addLabel('proto_left','Protostar',[-10.8,.75,-5.8],{dx:-12,dy:30});
 addLabel('balance','Accretion–feedback balance',[-8.8,.85,-2.0],{dx:-30,dy:50});
 addLabel('immortal','Immortal star',[-10.0,.85,2.15],{dx:0,dy:44});
 addLabel('metamorphic','Metamorphic star',[-4.9,.9,.2],{dx:42,dy:26});
 addLabel('mix_extra','Extra mixing',[-9.2,.4,.5],{dx:-30,dy:0,type:'process'});
 addLabel('hpoor','H-poor · He-rich',[-.65,.8,-3.6],{dx:0,dy:47});
 addLabel('no_merger','Single evolution',[-.45,.35,-1.3],{dx:0,dy:0,type:'process'});
 addLabel('hrich','H-rich · He-poor',[3.4,.95,-5.25],{dx:0,dy:-36});
 addLabel('proto_right','Protostar',[10.3,.65,-5.7],{dx:28,dy:29});
 addLabel('rejuvenated','Rejuvenated star',[7.0,.95,.65],{dx:0,dy:48});
 addLabel('compact','BH / NS',[.6,.28,.5],{dx:0,dy:24});

 addLabel('merger','Runaway merger',[3.55,.55,-2.0],{dx:-10,dy:48,type:'tidal'});

}

function addTidalDeformation(starGroup, center, bh, radius, parent=tidalGroup){
 // Quadrupolar surface distortion aligned with the SMBH direction.
 // Its amplitude is illustrative, not a solved hydrostatic tide.
 const direction=V(bh[0]-center[0],0,bh[2]-center[2]).normalize();
 starGroup.rotation.y=Math.atan2(-direction.z,direction.x);
 const envelope=starGroup.getObjectByName('stellar_envelope');
 if(envelope && envelope.geometry && envelope.geometry.isBufferGeometry){
  const geo=new THREE.SphereGeometry(radius,96,72),pos=geo.attributes.position;
  for(let i=0;i<pos.count;i++){const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i),len=Math.hypot(x,y,z)||1,mu=x/len,f=1+.115*(1.5*mu*mu-.5);pos.setXYZ(i,x*f,y*f,z*f);}
  pos.needsUpdate=true;geo.computeVertexNormals();envelope.geometry.dispose();envelope.geometry=geo;
  envelope.userData.shape='Illustrative quadrupolar tidal distortion aligned toward the SMBH';
 }
 // A normalized Roche-lobe-like contour and L1 marker; helper documents the schematic assumptions.
 const shape=buildRocheLobeContour({center,bh,radius});
 const lobeGeo=new THREE.BufferGeometry().setFromPoints(shape.contour.map(p=>V(...p))),lobeMat=new THREE.LineDashedMaterial({color:palette.accent,transparent:true,opacity:.7,dashSize:.075,gapSize:.045,depthTest:false});
 const lobe=new THREE.Line(lobeGeo,lobeMat);lobe.computeLineDistances();lobe.name='roche_lobe_reference';lobe.renderOrder=5;lobe.userData={meaning:'Schematic Roche-lobe contour, normalized to stellar radius; not a computed equipotential.'};parent.add(lobe);
 const l1=V(...shape.l1),marker=new THREE.Mesh(new THREE.SphereGeometry(.055,16,12),new THREE.MeshBasicMaterial({color:palette.coral}));
 marker.position.copy(l1);marker.name='l1_overflow_nozzle';marker.userData={meaning:'Illustrative inner Lagrange overflow point'};parent.add(marker);
 return shape;
}

function buildTides(){
 const bh=V(0,.3,5.5),after=V(-3.99,.9,8.84),r=Math.hypot(after.x-bh.x,after.z-bh.z);
 const inflated=star('tidal_inflated',after.toArray(),1.15,{core:.22/1.15,diffuse:true,cut:false,colour:palette.blue,coreColour:palette.coral,group:tidalGroup});
 inflated.getObjectByName('stellar_envelope').material.opacity=.27;
 const tideShape=addTidalDeformation(inflated,after.toArray(),bh.toArray(),1.15,tidalGroup);
 ring(r,palette.accent,{opacity:.38,dashed:true,parent:tidalGroup,height:.05});
 const source=objects.metamorphic;
 const path=tubeCurve('metamorphic_to_tidal_inflation',[
  source.position.clone().add(V(-.29,-.04,.78)).toArray(),
  [-5.75,.81,3.4],[-5.89,.83,5.55],[-5.15,.86,7.15],
  after.clone().add(V(-.77,0,-1.0)).toArray()
 ]);
 path.userData.from='metamorphic';path.userData.to='tidal_inflated';
 ghostRadius(inflated,.44);
 world.userData.tidalGeometry={centerBH:bh.toArray(),initialTidalRadius:1.05,ISCO:1.65,initialStar:after.toArray(),inflatedStar:after.toArray(),initialStellarRadius:.44,inflatedStellarRadius:1.15,coreRadius:.22,units:'schematic world units only',rocheLobe:'illustrative normalized contour, not a computed equipotential',surfaceShape:'illustrative quadrupolar tidal distortion'};
 const p=V(...tideShape.l1);
const stream=[p.toArray(),[-2.85,.70,7.80],[-2.60,.48,7.55],[-2.35,.28,7.25],[-2.20,.12,6.95]];
world.userData.tidalGeometry.streamPoints=stream;
buildOverflow(stream,.17,tidalGroup);
 addLabel('tidal_inflated','Inflated star',after.toArray(),{dx:0,dy:48,type:'tidal'});
 addLabel('tidal_process','Runaway tidal inflation',[-5.96,.8,5.42],{dx:-89,dy:3,type:'process'});
 addLabel('overflow','Overflow outside ISCO',[-2.55,1.05,7.65],{dx:30,dy:-30,type:'tidal'});

}

function ghostRadius(parent,radius){
 const points=[];for(let i=0;i<=144;i++){const a=i/144*Math.PI*2;points.push(V(Math.cos(a)*radius,Math.sin(a)*radius*.83205,-Math.sin(a)*radius*.55470));}
 const geo=new THREE.BufferGeometry().setFromPoints(points),material=new THREE.LineDashedMaterial({color:palette.ink,transparent:true,opacity:.55,dashSize:.052,gapSize:.032,depthTest:false});
 const outline=new THREE.Line(geo,material);outline.computeLineDistances();outline.renderOrder=4;outline.name='initial_stellar_radius';parent.add(outline);
 const ghost=sphere(radius,new THREE.MeshBasicMaterial({color:palette.teal,transparent:true,opacity:.065,depthWrite:false}));ghost.castShadow=false;ghost.receiveShadow=false;ghost.name='compact_initial_star_ghost';parent.add(ghost);return outline;
}
function buildOverflow(path,width,parent=world){
 overflowFlow=createTidalOverflow(THREE,path,width,palette.core);parent.add(overflowFlow.mesh);
}
function componentGround(radius=4){const mesh=new THREE.Mesh(new THREE.CircleGeometry(radius,90),new THREE.ShadowMaterial({color:0x69848f,opacity:.05}));mesh.rotation.x=-Math.PI/2;mesh.position.y=-1.48;mesh.receiveShadow=true;world.add(mesh);}
function componentBlackHole(position,r=.42){const g=new THREE.Group();g.name='central_smbh';g.position.set(...position);g.userData.radius=r;g.add(shadowProxy(r,'central_shadow'));attachBHCap(g,r);world.add(g);objects.asset_bh=g;return g;}
function buildMergerSequence(){
 const seed=star('asset_merger_poor',[-3.15,.15,.65],.56,{core:.60,coreColour:'#ca6f42',group:sourceGroup});
 const path=new THREE.CatmullRomCurve3([seed.position.clone(),V(-1.7,.15,.90),V(.1,.15,1.10),V(1.65,.15,1.40),V(2.65,.15,1.70)]);
 for(let i=0;i<3;i++){
  const station=path.getPointAt([.23,.50,.76][i]);
  const start=station.clone().add(V(-.9,.10,-2.55));
  const id=i===0?'asset_merger_rich':'asset_merger_rich_'+(i+1);
  const incomingStar=star(id,start.toArray(),.47+i*.035,{core:.2,colour:palette.teal,cut:false,group:sourceGroup});
  const direction=station.clone().sub(start).normalize();
  const edge=start.clone().addScaledVector(direction,incomingStar.userData.radius*1.15);
  tubeCurve('merge_incoming_'+i,[edge.toArray(),edge.clone().lerp(station,.5).add(V(-.12,0,.12)).toArray(),station.toArray()],{colour:palette.arrow,width:.026,opacity:.84});
  addLabel('component_rich'+(i?'_'+(i+1):''),'H-rich star '+(i+1),start.toArray(),{dy:-65});
 }
 const remnant=star('asset_merger_remnant',path.getPointAt(1).toArray(),.97,{core:.35,group:sourceGroup});
 const track=path.getPoints(60).filter((_,i)=>i>5&&i<49).map(p=>p.toArray());
 tubeCurve('merger_sequence_path',track,{colour:palette.arrow,width:.034});
 componentGround(6);
 addLabel('component_poor','Seed star',seed.position.toArray(),{dy:60});
 addLabel('component_remnant','Evolving remnant',[2.65,-.7,1.7],{dy:35});
 addLabel('component_merger_wind','Wind loss',[3.65,.3,2.45],{dy:45});
 world.userData.mergerSequence={encounters:3,schematic:true,note:'Three illustrative encounters, not a MESA history or calibrated mass sequence.'};
}
function buildColumn(mode){
 if(mode==='growth'){
  star('asset_growth',[0,0,0],1.35,{core:.47,colour:palette.blue,group:sourceGroup});componentGround(5);
  tubeCurve('gas_inflow_a',[[-2.75,.55,-1.35],[-2.05,.35,-.75],[-1.68,.12,-.08],[-1.33,.155,.175]],{colour:palette.teal,width:.044});
  tubeCurve('gas_inflow_b',[[-2.8,.25,-.65],[-2.1,.18,-.16],[-1.72,.04,.13],[-1.33,.12,.16]],{colour:palette.teal,width:.044});
  addLabel('component_accretion','Accretion',[-2.2,.35,-.7],{dy:-40});
  addLabel('component_winds','Winds',[2.2,.3,1.3],{dy:20});
  addLabel('component_fuel','Internal mixing',[0,-.9,.65],{dy:45,type:'tidal'});
  return;
 }
 if(mode==='merger'){buildMergerSequence();return;}
 if(mode==='tides'){
  const bh=V(-2.1,0,1.3),center=V(1.15,.5,-.5),radius=1.35,initialRadius=.40;
  world.userData.tidalGeometry={centerBH:bh.toArray(),initialTidalRadius:.60,ISCO:1.0,initialStar:center.toArray(),inflatedStar:center.toArray(),initialStellarRadius:initialRadius,inflatedStellarRadius:radius,coreRadius:.20,units:'schematic world units only',rocheLobe:'illustrative normalized contour, not a computed equipotential',surfaceShape:'illustrative quadrupolar tidal distortion'};
  componentBlackHole(bh.toArray(),.38);
  ring(.60,palette.soft,{height:.02,dashed:true,opacity:.7,center:bh.toArray()});ring(1.0,palette.ink,{height:.02,opacity:.7,center:bh.toArray()});
  const starGroup=star('asset_tidal_inflated',center.toArray(),radius,{core:.20/radius,diffuse:true,cut:false,group:sourceGroup});ghostRadius(starGroup,initialRadius);componentGround(5);
  const tideShape=addTidalDeformation(starGroup,center.toArray(),bh.toArray(),radius,tidalGroup);
  const dir=bh.clone().sub(center).normalize(),p=V(...tideShape.l1),stream=[p.toArray(),[-.28,.18,.43],[-.40,.08,.80],[-.25,.06,1.11]];
  world.userData.tidalGeometry.streamPoints=stream;buildOverflow(stream,.096);
  addLabel('component_smbh','Central SMBH',bh.toArray(),{dy:65});
  addLabel('component_isco','ISCO',[-3.1,.02,1.3],{dx:-5,dy:12,type:'ring'});
  addLabel('component_rt','Unperturbed tidal radius',[-2.1,.02,.7],{dy:-30,type:'ring'});
  addLabel('component_stellar_radius','Initial stellar radius',[1.15,.5,-.5],{dx:70,dy:-60,type:'ring'});
  addLabel('component_inflation','Inflated star',[1.15,-.75,-.5],{dy:35,type:'tidal'});
  addLabel('component_overflow','Overflow outside ISCO',[-.28,.15,.55],{dx:65,dy:38,type:'tidal'});
  addLabel('component_l1','L1 nozzle',tideShape.l1,{dx:48,dy:-28,type:'ring'});
  addLabel('component_roche','Roche-lobe reference',[center.x+.2,center.y,center.z+2.1],{dx:50,dy:12,type:'ring'});
  return;
 }
}
function buildComponent(mode){
 if(state.layout==='column'&&['growth','merger','tides'].includes(mode)){buildColumn(mode);return}
 if(mode==='compact'){star('asset_compact',[0,0,0],1.30,{core:.50,colour:palette.teal,group:sourceGroup});componentGround();addLabel('component_compact','Compact star',[0,0,0],{dy:175});return}
 if(mode==='inflated'){const g=star('asset_inflated',[0,0,0],1.90,{core:.22/1.46,diffuse:true,cut:false,colour:palette.blue,group:sourceGroup});ghostRadius(g,1.90*.44/1.46);componentGround();addLabel('component_inflated','Inflated envelope',[0,0,0],{dy:225,type:'tidal'});return}
 if(mode==='bh_envelope'){const g=star('asset_bh_envelope',[0,0,0],1.65,{core:.22,coreColour:'#020609',colour:palette.blue,group:sourceGroup});componentGround();addLabel('component_bh','Embedded stellar-mass black hole',[0,0,.4],{dx:0,dy:30});addLabel('component_envelope','Bound stellar envelope',[0,1.55,0],{dx:0,dy:-50});return}
 if(mode==='bh_collision'){
  // Two collision regimes, represented as dynamical outcomes rather than secular fates.
  const left=star('low_mass_bh_bound',[-3.05,.05,0],1.05,{core:.14/1.05,coreColour:'#020609',colour:palette.blue,cut:false,diffuse:true,group:sourceGroup});
  const right=star('higher_mass_bh_unstable',[3.05,.05,0],1.05,{core:.30/1.05,coreColour:'#020609',colour:palette.blue,cut:false,diffuse:true,group:sourceGroup});
  left.scale.set(1.0,.94,1.0);right.scale.set(1.28,.82,.92);
  const fx=new THREE.Group();fx.position.set(3.05,0,0);fx.name='unstable_fx';sourceGroup.add(fx);
  const shockPts=[];for(let i=0;i<=48;i++){const a=-Math.PI*.62+i/48*Math.PI*1.24;shockPts.push([Math.cos(a)*1.18,.18,Math.sin(a)*1.18]);}
  tubeCurve('shock_front',shockPts,{colour:palette.coral,width:.045,head:false,opacity:.95,parent:fx});
  tubeCurve('shock_wake_a',[[-.90,.08,.55],[-1.50,.18,.92],[-2.10,.34,1.42]],{colour:palette.coral,width:.035,head:false,opacity:.68,parent:fx});
  tubeCurve('shock_wake_b',[[-.87,.05,-.52],[-1.33,.16,-1.02],[-1.93,.30,-1.48]],{colour:palette.coral,width:.03,head:false,opacity:.58,parent:fx});
  componentGround(6.5);
  addLabel('bh_bound_title','LOWER-MASS sBH',[-3.05,1.45,0],{dy:-18,type:'tidal'});
  addLabel('bh_bound_mass','≲ 10 M☉',[-3.05,1.1,0],{dy:-4,type:'ring'});
  addLabel('bh_bound_desc','Bound, extended BH-star envelope',[-3.05,-1.45,0],{dy:10,type:'process'});
  addLabel('bh_unstable_title','HIGHER-MASS sBH',[3.05,1.5,0],{dy:-18,type:'tidal'});
  addLabel('bh_unstable_mass','≳ 30 M☉',[3.05,1.15,0],{dy:-4,type:'ring'});
  addLabel('bh_unstable_desc','Shock-heated, dynamically unstable envelope',[3.05,-1.55,0],{dy:10,type:'process'});
  addLabel('bh_caveat','Dynamical outcomes; long-term remnant evolution is not established',[0,-2.5,0],{dy:12,type:'event'});
  return;
 }
 if(mode==='growth'){
  star('asset_growth',[0,0,0],1.36,{core:.47,colour:palette.blue,group:sourceGroup});componentGround(5);
  tubeCurve('gas_inflow_a',[[-3.55,.35,-.5],[-2.65,.16,-.28],[-1.82,.07,.09],[-1.34,.156,.177]],{colour:palette.teal,width:.045});
  tubeCurve('gas_inflow_b',[[-3.25,-.25,.48],[-2.5,-.14,.53],[-1.86,-.04,.36],[-1.34,.12,.16]],{colour:palette.teal,width:.045});
  addLabel('component_accretion','Accretion',[-2.65,.15,.0],{dy:-75});addLabel('component_winds','Winds',[2.6,.3,.0],{dy:-90});addLabel('component_fuel','Internal mixing',[0,-.8,.8],{dy:48,type:'tidal'});return;
 }
 if(mode==='merger'){buildMergerSequence();return;}
 if(mode==='tides'){
  const bh=V(-3.3,0,0),center=V(1.6,.6,0),radius=1.46,core=.22/radius;
  world.userData.tidalGeometry={centerBH:bh.toArray(),initialTidalRadius:.75,ISCO:1.15,initialStar:center.toArray(),inflatedStar:center.toArray(),initialStellarRadius:.44,inflatedStellarRadius:radius,coreRadius:.22,units:'schematic world units only',rocheLobe:'illustrative normalized contour, not a computed equipotential',surfaceShape:'illustrative quadrupolar tidal distortion'};
  componentBlackHole(bh.toArray(),.48);
  ring(.75,palette.soft,{height:.015,dashed:true,opacity:.6,center:bh.toArray()});ring(1.15,palette.ink,{height:.02,opacity:.65,center:bh.toArray()});
  const g=star('asset_tidal_inflated',center.toArray(),radius,{core,diffuse:true,cut:false,group:sourceGroup});ghostRadius(g,.44);componentGround(6);
  const tideShape=addTidalDeformation(g,center.toArray(),bh.toArray(),radius,tidalGroup);
  const dir=bh.clone().sub(center).normalize(),p=V(...tideShape.l1);
  world.userData.tidalGeometry.streamPoints=[p.toArray(),[-.22,.33,.12],[-.55,.16,.44],[-.62,.08,.9]];
  buildOverflow(world.userData.tidalGeometry.streamPoints,.10);
  const orbit=[];for(let i=0;i<=50;i++){const a=-.72+i/50*1.44;orbit.push([-3.3+4.9*Math.cos(a),.03,4.9*Math.sin(a)])}tubeCurve('same_orbit',orbit,{colour:palette.accent,dashed:true,head:false,opacity:.32});
  addLabel('component_smbh','Central SMBH',bh.toArray(),{dy:95});addLabel('component_isco','ISCO',[-4.45,.05,0],{dx:-18,dy:8,type:'ring'});addLabel('component_rt','Unperturbed tidal radius',[-3.3,.05,-.75],{dy:-30,type:'ring'});
  if(lessonActive())addLabel('component_stellar_radius','Initial stellar radius',center.clone().add(V(0,.28,.32)).toArray(),{type:'ring'});
  addLabel('component_inflation','Runaway tidal inflation',[1.6,-.7,0],{dy:170,type:'tidal',small:'compact initial radius shown inside expanded envelope'});
  addLabel('component_overflow','Overflow outside ISCO',[-.22,.35,.22],{dy:-80,type:'tidal'});addLabel('component_same_orbit','Same orbit',[.4,.05,3.2],{dy:0,type:'process'});return;
 }
}
const titles={
 overview:'Tidal inflation in an AGN disk',growth:'Growth & core fuel',
 merger:'Successive stellar mergers',tides:'Tidal inflation near the SMBH',
 compact:'A compact star',inflated:'An inflated stellar envelope',
 bh_envelope:'A black hole inside a stellar envelope',bh_collision:'Star–BH collision outcomes',
 disk:'The inner AGN disk',agn:'Active galactic nucleus'
};
function syncViewURL(){
 const url=new URL(location.href);
 if(lessonActive())url.searchParams.set('step',String(state.steps[state.mode]+1));else url.searchParams.delete('step');
 if(!state.poster&&fullViews.has(sceneKey(state.mode)))url.searchParams.set('guide','0');else url.searchParams.delete('guide');
 if(growthLesson()&&state.growthMix!==.7)url.searchParams.set('mix',String(state.growthMix));else url.searchParams.delete('mix');
 if(isTidalMode(state.mode)&&state.overflowWidth!==defaultOverflowWidth)url.searchParams.set('width',String(state.overflowWidth));else url.searchParams.delete('width');
 for(const [name,value] of Object.entries({mode:sceneKey(state.mode),view:isTidalMode(state.mode)?(lessonActive()?tidalViewPreference:state.mode==='inflated'?'star':'orbit'):null,layout:state.layout,theme:state.theme,scale:state.mode==='agn'&&state.scale==='physical'?'physical':null,stage:isTidalMode(state.mode)&&(!lessonActive()||tidalViewPreference==='orbit')?state.tidalStage:null,dev:devEditor?.enabled?'1':null})){
  if(value===null)url.searchParams.delete(name);else url.searchParams.set(name,value);
 }
 if(url.href!==location.href)history.replaceState(null,'',url);
}
function syncControls(){
 const span={overview:18,disk:16,merger:6,tides:7,bh_collision:8}[state.mode]??4.8;
 Object.assign(key.shadow.camera,{left:-span,right:span,top:span,bottom:-span});
 key.shadow.normalBias=state.mode==='overview'?.015:.005;
 key.shadow.camera.updateProjectionMatrix();key.shadow.needsUpdate=true;
 syncLumUI();syncFlowUI();
 document.querySelector('h1').textContent=isTidalMode(state.mode)&&lessonActive()?'Runaway tidal inflation':titles[state.mode]||titles.overview;
 syncLessonUI();
 const unified=state.mode==='agn';
 document.querySelector('#agnFlightControls').hidden=!unified;
 document.querySelector('#agnReadout').hidden=!unified;
 document.querySelector('#agnScaleControl').hidden=!unified;
 document.querySelector('#agnScale').value=state.scale;
 document.querySelector('#agnScaleNote').textContent=state.scale==='physical'?'True scale · 10⁸ M☉ model':'Compressed scale · 10⁸ M☉ model';
 document.querySelector('#illustratedView').hidden=state.scale!=='physical';
 document.querySelector('footer span:last-child').textContent=unified&&state.scale==='physical'?'FIDUCIAL MODEL · 10⁸ M☉':'SCHEMATIC · NOT TO SCALE';
 document.querySelector('#atlasSection').textContent=unified?'UNIFIED MODEL':'STELLAR EVOLUTION';
 document.querySelector('#componentSelect').value=sceneKey(state.mode);
 const frameButton=document.querySelector('#frameToggle');
 frameButton.disabled=!['growth','merger','tides'].includes(state.mode);
 frameButton.textContent=state.layout==='column'?'Catalog frame':'Column frame';
 document.querySelector('#labelToggle').textContent=!state.labels?'Labels off':state.mode!=='overview'?'Labels on':state.labelMode==='poster'?'Poster labels':'Full diagram';
 document.querySelector('#surfaceToggle').textContent=state.surface?'Matte surface':'Stellar surface';
 syncViewURL();
}
function setLayout(layout){if(state.layout===layout)return;state.layout=layout==='column'?'column':'catalog';rebuild();size();posterCamera();syncControls();}
function setActiveCamera(){
 const unified=state.mode==='agn';
 camera=unified?agnCamera:diagramCamera;
 controls.object=camera;
 controls.minDistance=unified?5:0;
 controls.maxDistance=unified?(state.scale==='physical'?physicalScales.AGN_SCALES.startDistance*2.5:800):Infinity;
 if(unified&&state.scale!=='physical'){camera.near=.12;camera.far=2400;camera.updateProjectionMatrix();}
 devEditor?.setCamera(camera);
}
function setSpatialScale(value){
 if(!['physical','illustrated'].includes(value)||value===state.scale)return;
 state.scale=value;configureFlight();
 if(state.mode==='agn'){setActiveCamera();rebuild();size();flight.setProgress(0);render();}
}
function setMode(mode){
 if(!Object.hasOwn(titles,mode))throw new Error('Unknown component: '+mode);
 if(state.mode==='agn')flight.pause();
 if(isTidalMode(mode)){
  tidalViewPreference=mode==='inflated'?'star':null;
  mode=tidalRenderMode(state.steps.tides);
 }
 state.mode=mode;document.body.dataset.mode=mode;
 startLessonSegment();
 setActiveCamera();rebuild();size();enterView();syncControls();
}
function posterCamera(){if(state.mode==='agn'){flight.setProgress(0);return;}if(state.mode==='overview'){camera.position.set(0,22,25);controls.target.set(1.0,.0,2.25)}else if(state.mode==='disk'){camera.position.set(1.2,2.75,24);controls.target.set(0,.3,5.5)}else{const x=state.mode==='tides'&&lessonActive()?(state.layout==='column'?-3.36:-5.21):state.mode==='inflated'&&lessonActive()?-1.15:state.layout==='column'?0:state.mode==='tides'?-.8:state.mode==='merger'?.35:0;if(state.mode==='growth'&&state.layout!=='column')camera.position.set(2.7,4.8,12.5);else {const z=state.mode==='tides'&&lessonActive()&&state.layout==='column'?2:0;camera.position.set(x,8,12+z);}
controls.target.set(x,0,state.mode==='tides'&&lessonActive()&&state.layout==='column'?2:0)};camera.zoom=1;camera.lookAt(controls.target);camera.updateProjectionMatrix();controls.update();controls.enableDamping=false;controls.update();controls.enableDamping=true;document.querySelector('#posterCamera').classList.add('active');document.querySelector('#threeQuarter').classList.remove('active');}
function exploreCamera(){if(state.mode==='agn'){flight.play();return;}const center=state.mode==='disk'?V(0,.12,5.5):state.mode==='overview'?V(1,0,2.25):V(0,0,0);controls.target.copy(center);camera.position.copy(center).add(state.mode==='disk'?V(7,4,18):V(10,6,18));camera.zoom=1;camera.lookAt(controls.target);camera.updateProjectionMatrix();controls.update();controls.enableDamping=false;controls.update();controls.enableDamping=true;document.querySelector('#threeQuarter').classList.add('active');document.querySelector('#posterCamera').classList.remove('active');}
const frameConfigs={overview:[18.8,28.2],growth:[3.8,8.8],merger:[5.4,8.9],tides:[4.3,10.7],compact:[3.65,3.65],inflated:[4.5,4.5],bh_envelope:[4.1,4.1],bh_collision:[7.2,4.5],disk:[8.5,15.2]};
const columnFrames={growth:[5.0,6.8],merger:[6.5,8.5],tides:[5.55,7.4]};
function frameSpan(aspect){
 if(state.mode==='inflated'&&lessonActive())return Math.max(4.85,7.8/aspect);
 if(state.mode==='tides'&&lessonActive())return state.layout==='column'?Math.max(8.8,13.6/aspect):Math.max(11,16/aspect);
 if(state.mode==='merger'&&lessonActive())return Math.max(3.65,6.3/aspect);
 if(growthLesson()){
  const width=THREE.MathUtils.lerp(5.5,8.4,THREE.MathUtils.clamp(aspect-1,0,1));
  return Math.max(3.8,width/aspect);
 }
 const [h,w]=state.layout==='column'&&columnFrames[state.mode]?columnFrames[state.mode]:(frameConfigs[state.mode]||frameConfigs.overview);return Math.max(h,w/aspect)}
function setProjection(aspect){
 if(camera.isPerspectiveCamera){
  camera.aspect=aspect;
  // Keep the outer torus in frame on a portrait display as well.
  camera.fov=THREE.MathUtils.radToDeg(2*Math.atan(Math.tan(THREE.MathUtils.degToRad(21))/Math.min(1,aspect)));
 }else{
  const span=frameSpan(aspect);
  camera.left=-span*aspect/2;camera.right=span*aspect/2;camera.top=span/2;camera.bottom=-span/2;
 }
 camera.updateProjectionMatrix();
}
function size(){
 const w=Math.max(1,host.clientWidth),h=Math.max(1,host.clientHeight);renderer.setSize(w,h);
 setProjection(w/Math.max(h,1));dirty=true;
}
function labelOffsets(l,width,height,scale=1){
 const ids={component_poor:'asset_merger_poor',component_remnant:'asset_merger_remnant',component_rich:'asset_merger_rich',component_rich_2:'asset_merger_rich_2',component_rich_3:'asset_merger_rich_3'};
 const obj=state.mode==='merger'?objects[ids[l.id]]:null;
 if(obj){const radius=obj.userData.radius*obj.scale.x;return{dx:0,dy:(l.id.startsWith('component_rich')?-1:1)*(radius*height*camera.zoom/(camera.top-camera.bottom)+18*scale)};}
 return{dx:l.dx*scale,dy:l.dy*scale};
}
function placeLabels(){const w=host.clientWidth,h=host.clientHeight;
 if(lessonActive()||state.layout==='column'&&columnFrames[state.mode]){for(const l of labels)l.el.style.display='none';if(!columnSVG){columnSVG=document.createElementNS('http://www.w3.org/2000/svg','svg');columnSVG.style.cssText='position:absolute;inset:0;width:100%;height:100%;overflow:visible';labelHost.appendChild(columnSVG)}columnSVG.style.display=state.labels?'block':'none';if(!state.labels)return;const data=lessonActive()?lessonOverlayData(w,h):columnOverlayData({width:w,height:h});columnSVG.setAttribute('viewBox',`0 0 ${w} ${h}`);const color=role=>role==='tides'?palette.accent:palette.ink;const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');const markup=(data.leaders||[]).map(l=>`<path d="M${l.from[0]*w},${l.from[1]*h} L${l.to[0]*w},${l.to[1]*h}" fill="none" stroke="${color(l.role)}" stroke-width="1.1" opacity=".65"/>`).join('')+data.labels.map(l=>`<text data-id="${l.id}" opacity="${l.opacity??1}" x="${l.x*w}" y="${l.y*h}" fill="${color(l.role)}" text-anchor="middle" dominant-baseline="hanging" font-family="Arial, sans-serif" font-size="${l.fontSize}" font-weight="${l.fontWeight}">${escape(l.text)}</text>`).join('');if(columnSVG._lastMarkup!==markup){columnSVG.innerHTML=markup;columnSVG._lastMarkup=markup;}return;}
 if(columnSVG)columnSVG.style.display='none';
 for(const l of labels){const p=l.position.clone().project(camera);const visible=labelShown(l)&&p.z>-1&&p.z<1&&Math.abs(p.x)<1.15&&Math.abs(p.y)<1.1;l.el.style.display=visible?'block':'none';l.el.innerHTML=labelText(l)+(l.small?'<small>'+l.small+'</small>':'');const offset=labelOffsets(l,w,h);l.screen={x:(p.x*.5+.5)*w+offset.dx,y:(-.5*p.y+.5)*h+offset.dy};l.el.style.left=l.screen.x+'px';l.el.style.top=l.screen.y+'px';}}
function applyDiagramDetail(){
 document.body.dataset.labelDetail=state.labelMode;
 if(state.mode!=='overview')return;
 const full=state.labelMode==='full'||devEditor?.enabled;
 for(const id of ['proto_left','proto_right'])if(objects[id])objects[id].visible=full;for(const child of allArrows.children)if(child.name==='accretion_left')child.visible=full;
 for(const child of allArrows.children)if(['post_merger','accretion_right'].includes(child.name))child.visible=full;
 const downstream=tidalGroup.getObjectByName('possible_downstream');if(downstream)downstream.visible=full;
}
function applyTidalStage(){
 if(state.mode!=='tides')return;
 const data=world.userData.tidalGeometry,starGroup=objects.asset_tidal_inflated;if(!data||!starGroup)return;
 const radius=state.tidalStage==='compact'?data.initialStellarRadius:state.tidalStage==='inflating'?(data.initialStellarRadius+data.inflatedStellarRadius)/2:data.inflatedStellarRadius;
 const ratio=radius/data.inflatedStellarRadius;
 for(const name of ['stellar_envelope','envelope_haze'])starGroup.getObjectByName(name)?.scale.setScalar(ratio);
 world.traverse(o=>{if(o.name==='localized_overflow')o.visible=state.tidalStage==='overflow'});
 starGroup.userData.activeEnvelopeRadius=radius;data.activeStellarRadius=radius;data.artistStage=state.tidalStage;data.streamVisible=state.tidalStage==='overflow';
 const lobe=world.getObjectByName('roche_lobe_reference'),l1=world.getObjectByName('l1_overflow_nozzle');
 if(lobe)lobe.visible=state.tidalStage!=='compact';if(l1)l1.visible=state.tidalStage==='overflow';
}
function setTidalStage(stage){
 if(!['compact','inflating','overflow'].includes(stage))throw new Error('Unknown schematic stage: '+stage);
 const index=orbitStages.findIndex(s=>s.stage===stage);
 if(isTidalMode(state.mode)&&lessonActive()){setSceneStep(index);return;}
 state.tidalStage=stage;state.steps.tides=index;applyTidalStage();syncControls();render();
}
function syncGrowthMix(){
 const slider=document.querySelector('#growthMix'),value=Math.round(state.growthMix*100);
 const strength=value<=33?'Low':value>=67?'High':'Moderate';
 slider.value=String(value);
 slider.setAttribute('aria-valuetext',strength+' ('+value+'% on the mixing scale)');
 document.querySelector('#growthMixValue').textContent=strength;
}
function syncOverflowWidth(){
 const text=state.overflowWidth.toFixed(1)+'×';
 overflowWidthInput.value=String(state.overflowWidth);
 overflowWidthInput.setAttribute('aria-valuetext',state.overflowWidth+' times the reference stream width');
 document.querySelector('#overflowWidthValue').value=text;
}
function applyOverflowWidth(){
 if(!isTidalMode(state.mode)||!lessonActive())return;
 const flow=state.mode==='tides'?overflowFlow:sceneLesson;
 flow?.setWidthScale?.(state.overflowWidth);
}
function setOverflowWidth(value,commit=true){
 if(!Number.isFinite(value))return;
 state.overflowWidth=displayWidth(value);
 applyOverflowWidth();syncOverflowWidth();
 if(commit)syncViewURL();
 render();
}
function syncLessonUI(){
 const active=lessonActive(),section=document.querySelector('#lessonSteps'),index=state.steps[state.mode];
 section.hidden=!active||state.poster;
 document.body.classList.toggle('guided',!section.hidden);
 document.querySelector('#lessonToggle').textContent=active?'Full diagram':'Step through';
 document.querySelector('#lessonToggle').hidden=!hasFullDiagram(state.mode)||state.poster;
 const showTidalViews=active&&isTidalMode(state.mode);
 document.querySelector('#overflowWidthControl').hidden=!showTidalViews||index!==2||state.poster;
 if(showTidalViews&&index===2)syncOverflowWidth();
 document.querySelector('#tidalViews').hidden=!showTidalViews;
 if(showTidalViews){
  for(const button of document.querySelectorAll('#tidalViews button'))button.setAttribute('aria-pressed',String((button.value==='star')===(state.mode==='inflated')));
 }
 document.querySelector('#lessonReplay').hidden=!active||!currentStep().duration;
 if(section.hidden)return;
 const steps=sceneSteps[state.mode],step=steps[index];
 document.querySelector('#lessonCount').textContent='Step '+(index+1)+' of '+steps.length;
 document.querySelector('#lessonTitle').textContent=step.title;
 document.querySelector('#lessonText').textContent=step.text;
 document.querySelector('#lessonPrev').disabled=index===0;
 document.querySelector('#lessonNext').disabled=index===steps.length-1;
 document.querySelector('#growthMixControl').hidden=state.mode!=='growth'||index!==steps.length-1;
 if(state.mode==='growth')syncGrowthMix();
}
function applyLessonStep(){
 if(!lessonActive())return;
 if(isTidalMode(state.mode)){
  state.tidalStage=orbitStages[state.steps.tides].stage;applyTidalStage();
 }
 sceneLesson?.apply(state.steps[state.mode]);anchorsDirty=true;
}
function startLessonSegment(replay=false){
 lessonStart=artistClock;
 lessonStill=state.poster||(!replay&&(reducedMotion.matches||!state.animate));
}
function switchTidalView(mode){
 state.mode=mode;document.body.dataset.mode=mode;
 rebuild();size();posterCamera();render();
}
function setTidalView(view){
 if(!isTidalMode(state.mode)||!['star','orbit'].includes(view))return;
 tidalViewPreference=view;
 const mode=tidalRenderMode(state.steps.tides);
 if(state.mode!==mode)switchTidalView(mode);else syncControls();
}
function setSceneStep(index){
 const steps=sceneSteps[state.mode];
 if(!steps||!Number.isInteger(index))return;
 state.steps[state.mode]=THREE.MathUtils.clamp(index,0,steps.length-1);
 if(!lessonActive()){setLessonEnabled(true);return;}
 startLessonSegment();
 if(isTidalMode(state.mode)&&state.mode!==tidalRenderMode(state.steps.tides)){switchTidalView(tidalRenderMode(state.steps.tides));return;}
 applyLessonStep();
 syncLessonUI();syncViewURL();render();
}
function setLessonEnabled(enabled){
 if(!sceneSteps[state.mode]||Boolean(enabled)===lessonActive())return;
 if(enabled)fullViews.delete(sceneKey(state.mode));else fullViews.add(sceneKey(state.mode));
 if(enabled)startLessonSegment();
 if(isTidalMode(state.mode)){
  if(!enabled)state.tidalStage='overflow';
  switchTidalView(enabled?tidalRenderMode(state.steps.tides):'tides');return;
 }
 rebuild();size();posterCamera();render();
}
function setGrowthStep(index){
 if(!Number.isInteger(index))return;
 if(state.mode==='growth')setSceneStep(index);
 else state.steps.growth=THREE.MathUtils.clamp(index,0,growthSteps.length-1);
}
function setGrowthMix(value,commit=true){
 if(!Number.isFinite(value))return;
 state.growthMix=THREE.MathUtils.clamp(value,0,1);
 syncGrowthMix();
 if(commit)syncViewURL();
 render();
}
function sceneCredit(){return state.mode==='agn'?(state.scale==='physical'?'Reference nucleus · Hβ broad-line radius 0.03 pc · Outer torus 1 pc · Narrow-line extent 100 pc':'AGN unified model · Compressed nuclear scales'):state.mode==='overview'?'Stellar evolution in AGN disks · Xu et al. / Shi et al.':state.mode==='bh_envelope'||state.mode==='bh_collision'?'Artist schematic accompanying Shi et al., arXiv:2608.27596v2; outcome depends on the computed model.':state.mode==='merger'?'Stellar mergers and wind loss: Xu et al., this work. Artist schematic.':state.mode==='disk'?'Artist schematic of an AGN disk and central black hole.':state.mode==='tides'||state.mode==='inflated'?'Tidal inflation: Xu et al., this work. Artist schematic.':'Stellar growth and internal mixing: Xu et al., this work. Artist schematic.'}
function applyTheme(theme){hemi.intensity=theme==='dark'?.78:1.4;fill.intensity=theme==='dark'?.72:1.2;rim.intensity=theme==='dark'?2.0:1.5;state.theme=theme;palette=palettes[theme];document.body.dataset.theme=theme;renderer.setClearColor(sceneBackground(),1);scene.background=new THREE.Color(sceneBackground());document.querySelector('#themeToggle').textContent=theme==='light'?'Ink theme':'Light theme';document.documentElement.style.setProperty('color-scheme',theme==='light'?'light':'dark');}
function disposeWorld(){sceneLesson?.dispose?.();sceneLesson=null;growthFuel?.dispose();growthFuel=null;agnEnvironment?.dispose?.();agnEnvironment=null;overflowFlow=null;coreFields.length=0;stellarStructures.length=0;gasCues.length=0;bhCaps.length=0;smbhJet=null;world.traverse(o=>{if(o.geometry)o.geometry.dispose();if(o.material){const ms=Array.isArray(o.material)?o.material:[o.material];for(const m of ms)m.dispose();}if(o.userData&&o.userData.glowTexture)o.userData.glowTexture.dispose();});world.clear();luminosityGroup=null;lumHalos.clear();lumBindings.clear();world.userData={};materials.length=0;geometries.length=0;labelHost.replaceChildren();columnSVG=null;labels.length=0;for(const k of Object.keys(objects))delete objects[k];allArrows=new THREE.Group();sourceGroup=new THREE.Group();tidalGroup=new THREE.Group();world.add(allArrows,sourceGroup,tidalGroup);}
let lumEmissive=[];
function buildLuminosity(){
 lumEmissive=[];
 if(luminosityGroup){world.remove(luminosityGroup);luminosityGroup=null;}
 lumHalos.clear();lumBindings.clear();luminosityGroup=new THREE.Group();luminosityGroup.name='luminosity_halos';world.add(luminosityGroup);
 for(const [id,meta] of Object.entries(LUMINOSITY)){
  const aliases={bound_envelope:'overview_bhstar_bound',unstable_envelope:'overview_bhstar_unstable'};
  let obj=objects[id]||world.getObjectByName(id);
  if(!obj&&aliases[id])obj=objects[aliases[id]]||world.getObjectByName(aliases[id]);
  if(!obj)continue;
  if(id==='smbh_disk'||id==='compact')continue;
  const pos=new THREE.Vector3();obj.getWorldPosition(pos);
  const radius=obj.userData.radius??.4;
  const rgb=haloColor(meta);
  const isMini=meta.kind==='bh_disk';const sp=glowSprite(rgb,isMini?Math.min(2.0,haloScale(meta,radius)*.55):haloScale(meta,radius),pos.toArray(),isMini?Math.min(.12,haloOpacity(meta)*.6):haloOpacity(meta));
  sp.name='lum_'+id;sp.userData={id,meta,class:classFor(meta)};luminosityGroup.add(sp);lumHalos.set(id,sp);lumBindings.set(id,{object:obj,scale:sp.scale.clone(),objectScale:obj.getWorldScale(new THREE.Vector3()).length(),envelopeOpacity:obj.getObjectByName('stellar_envelope')?.material?.opacity??1});
  const cls=classFor(meta);
  const emissive=cls==='near'?.055:cls==='sub'?.022:cls==='negligible'?.008:.035;
  obj.traverse(o=>{if(o.material&&o.material.emissive&&o.name==='stellar_envelope'){const m=o.material;if(m.userData.lumBase===undefined)m.userData.lumBase=m.emissive.getHex()===0?0:m.emissiveIntensity;m.userData.lumTarget=emissive;m.emissive=new THREE.Color().setRGB(rgb[0]/255,rgb[1]/255,rgb[2]/255);m.emissiveIntensity=state.luminosity?emissive:m.userData.lumBase;lumEmissive.push(m);}});
 }
 luminosityGroup.visible=state.luminosity;
 for(const m of lumEmissive)m.emissiveIntensity=state.luminosity?(m.userData.lumTarget||0):(m.userData.lumBase||0);
 document.body.classList.toggle('lum-off',!state.luminosity);
 if(lumLegend)lumLegend.hidden=!state.luminosity;
}
function updateLuminosityPositions(){
 for(const [id,binding] of lumBindings){
  const sp=lumHalos.get(id),obj=binding.object;if(!sp||!obj)continue;
  let visible=true;for(let parent=obj;parent;parent=parent.parent)if(!parent.visible){visible=false;break;}
  sp.visible=visible;obj.getWorldPosition(sp.position);
  sp.scale.copy(binding.scale).multiplyScalar(obj.getWorldScale(new THREE.Vector3()).length()/binding.objectScale);
  const envelope=obj.getObjectByName('stellar_envelope');
  sp.material.opacity=envelope?Math.min(1,(envelope.material.opacity??1)/binding.envelopeOpacity):1;
 }
}
function syncLumUI(){if(lumToggle)lumToggle.textContent=state.luminosity?'Brightness: on':'Brightness: off';if(lumLegend)lumLegend.hidden=!state.luminosity;document.body.classList.toggle('lum-off',!state.luminosity);if(luminosityGroup)luminosityGroup.visible=state.luminosity;for(const m of lumEmissive)m.emissiveIntensity=state.luminosity?(m.userData.lumTarget||0):(m.userData.lumBase||0);}
function buildArtistGas(){
 // All existing mass-loss tubes/arrows are removed at construction. The fresh
 // surface wind belongs to the stellar root in every layout and editor pose.
 for(const source of allArrows.children){
  if(!source.name.startsWith('gas_inflow')||!source.userData.curve)continue;
  const cue=createGasStream({THREE,curve:source.userData.curve,colour:palette.accent,kind:'inflow',radius:.15,growth:growthLesson(),theme:state.theme});
  for(const child of source.children){child.geometry?.dispose();child.material?.dispose();}source.clear();
  source.add(cue.group);gasCues.push({cue,source,wind:false});
 }
 const strengths={balance:.28,immortal:.22,metamorphic:1,hpoor:.42,rejuvenated:.78,asset_growth:1,asset_merger_remnant:.95};
 for(const [id,strength] of Object.entries(strengths)){
  const star=objects[id];if(!star)continue;
  const cue=createStellarWind({THREE,star,radius:star.userData.radius,colour:palette.coral,theme:state.theme,strength,extent:id==='metamorphic'?2.5:2.0,growth:id==='asset_growth'&&growthLesson()});
  gasCues.push({cue,source:star,wind:true,strength});
 }
}
function updateArtistDetails(){
 const t=artistClock,focus=growthLesson()?growthSteps[state.growthStep]:null;
 growthFuel?.update(t,state.growthStep,state.growthMix);
 for(const structure of stellarStructures)structure.update(t);
 for(const item of gasCues){
  if(item.wind){const opacity=item.source.getObjectByName('stellar_envelope')?.material?.opacity??1;item.cue.update(t,{strength:item.strength*modelSettings.wind*opacity,speed:1,emphasis:focus?.wind??1});}
  else item.cue.update(t,{emphasis:focus?.inflow??1});
 }
 for(const field of coreFields){field.uStellarTime.value=growthLesson()?t:mixingClock;field.uStellarDynamo.value=modelSettings.dynamo;}
}
function syncFlowUI(){
 document.querySelector('#flowToggle').textContent=state.animate?'Flow: on':'Flow: off';
 document.querySelector('#flowToggle').setAttribute('aria-pressed',String(state.animate));

}
let sceneLayout=null;
function prepareEditableScene(){
 sceneLayout=bindSceneLayout({THREE,world,objects,labels,arrows:allArrows,tidalGroup,mode:state.mode,layout:state.layout});
}
function updateSceneAnchors(){if(anchorsDirty){sceneLesson?.update?.();sceneLayout?.update();anchorsDirty=false;}}
let anchorsDirty=true;
function initializeEditor(){
 const control=(id,label,max,step=.05,min=0)=>({id,label,min,max,step,defaultValue:defaultSettings[id],get:()=>modelSettings[id],set:value=>{
  modelSettings[id]=value;if(id==='keyLight')key.intensity=value;dirty=true;
 }});
 devEditor=createDevEditor({
  THREE,scene,camera,renderer,controls,container:stage,toggleButton:document.querySelector('#devToggle'),
  getContext:()=>({mode:state.mode==='agn'&&state.scale==='physical'?'agn_physical':state.mode,layout:state.layout}),
  getObjects:()=>sceneLayout?.items||[],
  getParameters:()=>[
   control('flowSpeed','Flow speed',3),...(agnEnvironment?[]:[control('keyLight','Key light',6)]),
   ...(agnEnvironment?[
    control('dustDensity','Dust density',2),control('nlrBrightness','Narrow-line gas emission',2),
    control('skyBrightness','Stars and galaxies',2)
   ]:[]),
   ...(coreFields.length?[control('dynamo',state.mode==='growth'?'Dynamo texture':'Core mixing · dynamo',2)]:[]),
   ...(['overview','growth','merger','tides'].includes(state.mode)?[control('wind',state.mode==='tides'?'L1 overflow':'Mass loss',2)]:[]),
   ...(bhCaps.length?[control('spin','Disk rotation',2),control('beaming','Doppler contrast',2)]:[]),
   ...(smbhJet?[control('jet','Jet strength',2),control('jetLength','Jet length',2,.05,.25)]:[])
  ],
  onChange:()=>{anchorsDirty=true;dirty=true;},onEnabled:enabled=>{if(enabled&&state.mode==='agn')flight.pause();syncViewURL();dirty=true;}
 });
}
function rebuild(){
 disposeWorld();
 applyTheme(state.theme);
 if(state.mode==='overview'){
  buildDiskAssembly();buildOriginal();buildOverviewBHCollision();buildTides();
 }else if(state.mode==='agn'){
  buildDiskAssembly();
  agnEnvironment=createAGNEnvironment({THREE,theme:state.theme,center:objects.smbh.position,illustrated:state.scale!=='physical'});
  if(state.scale==='physical')physicalScales.calibrateAGNEnvironment(agnEnvironment);
  world.add(agnEnvironment.group);Object.assign(objects,agnEnvironment.parts);
 }else if(state.mode==='disk')buildDiskAssembly();
 else buildComponent(state.mode);
 if(state.mode==='tides')applyTidalStage();
 if(growthLesson())growthFuel=createGrowthFuel({THREE,star:objects.asset_growth,theme:state.theme});
 buildLuminosity();buildArtistGas();
 Object.assign(modelSettings,defaultSettings);key.intensity=modelSettings.keyLight;
 prepareEditableScene();
 if(state.mode==='merger'&&lessonActive())sceneLesson=createMergerLesson({THREE,objects,world});
 if(state.mode==='inflated'&&lessonActive())sceneLesson=createInflationLesson({THREE,star:objects.asset_inflated,theme:state.theme});
 if(state.mode==='tides'&&lessonActive())sceneLesson=createTidalOrbitLesson({
  THREE,world,star:objects.asset_tidal_inflated,hole:objects.asset_bh,theme:state.theme,steps:INFLATION_STEPS
 });
 devEditor?.refresh();applyLessonStep();applyOverflowWidth();syncControls();anchorsDirty=true;
 document.querySelector('footer span').textContent=sceneCredit();dirty=true;
}
function sceneBackground(){return state.theme==='dark'&&(state.mode==='disk'||state.mode==='agn')?'#030507':palette.bg;}
function drawScene(){
 if(state.mode!=='overview'){renderer.render(scene,camera);return;}
 // The inner AGN is the background of the diagram. Its internal depth resolves
 // the jet against the disk. The scientific diagram has its own depth buffer.
 const mask=camera.layers.mask,autoClear=renderer.autoClear,background=scene.background;
 try{
  camera.layers.set(1);renderer.render(scene,camera);renderer.state.buffers.depth.setMask(true);renderer.clearDepth();
  renderer.autoClear=false;scene.background=null;camera.layers.set(0);renderer.render(scene,camera);
 }finally{camera.layers.mask=mask;renderer.autoClear=autoClear;scene.background=background;}
}
function render(){
 controls.update();applyDiagramDetail();
 sceneLesson?.sample?.(artistClock-lessonStart,lessonStill);
 updateSceneAnchors();updateLuminosityPositions();
 overflowFlow?.update(artistClock,modelSettings.wind);
 updateArtistDetails();updateAGNView();updateBlackholeEffects();placeLabels();
 drawScene();dirty=false;
}
let lastFrameTime=null;
const observationArchive=document.querySelector('#observationArchive');
document.addEventListener('visibilitychange',()=>{lastFrameTime=null;});
reducedMotion.addEventListener('change',event=>{
 if(event.matches&&lessonActive()&&currentStep().duration){lessonStill=true;dirty=true;}
});
function frame(now){
 requestAnimationFrame(frame);
 const elapsed=lastFrameTime===null?0:Math.min((now-lastFrameTime)/1000,.25);lastFrameTime=now;
 if(document.hidden||observationArchive.open)return;
 if(state.mode==='agn'&&flight.update(now))dirty=true;
 if(state.animate&&modelSettings.flowSpeed>0){
  const dt=elapsed*modelSettings.flowSpeed;artistClock+=dt;diskClock+=dt*modelSettings.spin;mixingClock+=dt*modelSettings.dynamo;
  dirty=true;
 }
 if(controls.update()||dirty)render();
}
function growthOverlayData(width,height){
 const index=state.growthStep,step=growthSteps[index],star=objects.asset_growth;
 const data={width,height,aspect:width/height,theme:state.theme,mode:'growth',layout:state.layout,
  growthStep:index+1,mixingEfficiency:state.growthMix,labels:[],leaders:[],credit:sceneCredit(),
  note:'Green marks newly accreted hydrogen. Mixing efficiency uses a relative scale.'};
 const anchor=star.localToWorld(V(...step.site).multiplyScalar(star.userData.radius)).project(camera);
 if(Math.abs(anchor.x)>1||Math.abs(anchor.y)>1||Math.abs(anchor.z)>1)return data;
 const ax=(anchor.x+1)/2,ay=(1-anchor.y)/2;
 const fontSize=Math.max(11,Math.min(width,height)*.028);
 const side=index===1||index===3?1:-1;
 const half=step.callout.length*.29*fontSize/width;
 const x=THREE.MathUtils.clamp(ax+side*(half+.095),half+.025,1-half-.025);
 const y=THREE.MathUtils.clamp(ay-(index===3?.24:.12),.035,.91);
 data.labels.push({id:step.label,text:step.callout,x,y,fontSize,fontWeight:600,role:'ink',anchor:'center'});
 data.leaders.push({id:step.label,from:[x,y+1.2*fontSize/height],to:[ax,ay],role:'ink'});
 return data;
}
// Place the active lesson's callouts in the same projection for live, PNG and
// overlay exports. Limit label size and resolve vertical collisions on phones.
function lessonOverlayData(width,height){
 if(growthLesson())return growthOverlayData(width,height);
 const data={width,height,aspect:width/height,mode:state.mode,layout:state.layout,theme:state.theme,
  lessonStep:state.steps[state.mode]+1,lessonTitle:currentStep().title,credit:sceneCredit(),
  labels:[],leaders:[],note:'Schematic, not to physical scale.'};
 const actorIDs={component_poor:'asset_merger_poor',component_remnant:'asset_merger_remnant',
  component_rich:'asset_merger_rich',component_rich_2:'asset_merger_rich_2'};
 const unit=Math.min(width,height),fontSize=Math.max(10,unit*.027);
 const clamp=THREE.MathUtils.clamp;
 for(const l of labels){
  if(!stepAllowsLabel(l.id))continue;
  const obj=objects[actorIDs[l.id]];
  const feature=sceneLesson?.anchor?.(l.id,new THREE.Vector3());
  const point=feature||(obj?obj.getWorldPosition(new THREE.Vector3()):l.position.clone());
  point.project(camera);
  if(Math.abs(point.x)>1.03||Math.abs(point.y)>1.03||Math.abs(point.z)>1)continue;
  const ax=(1+point.x)/2,ay=(1-point.y)/2,text=labelText(l);
  const above=l.id.startsWith('component_rich');
  let dx=clamp(l.dx*.0009,-.09,.09),dy=clamp(l.dy*.0012,-.13,.13);
  if(feature){
   const center=(objects.asset_inflated||objects.asset_tidal_inflated).getWorldPosition(new THREE.Vector3()).project(camera);
   dx=point.x>=center.x?.075:-.075;
   dy=point.y>=center.y?-.08:.08;
  }else if(obj){
   const extent=(obj.userData.radius??1)*obj.getWorldScale(new THREE.Vector3()).length()/Math.sqrt(3);
   const offset=extent*camera.zoom/(camera.top-camera.bottom);
   dx=0;dy=above?-offset-1.55*fontSize/height:offset+.4*fontSize/height;
  }
  const half=Math.min(.45,text.length*fontSize*.27/width+.012);
  const x=clamp(ax+dx,half,1-half),minY=.015,maxY=1-1.5*fontSize/height;
  const row=1.55*fontSize/height;
  let y=clamp(ay+dy,minY,maxY);
  for(const prior of data.labels){
   const overlap=Math.abs(x-prior.x)<half+prior.text.length*fontSize*.27/width;
   if(overlap&&Math.abs(y-prior.y)<row)y=prior.y+row<=maxY?prior.y+row:prior.y-row;
  }
  data.labels.push({id:l.id,text,x,y,fontSize,fontWeight:600,anchor:'center',role:'ink'});
  if(!obj&&Math.hypot(dx,dy)>.055)data.leaders.push({id:l.id,from:[x,y+(ay>y?fontSize/height:0)],to:[ax,ay],role:'ink'});
 }
 return data;
}
function columnOverlayData({width=1800,height=1350}={}){
 const scale=width/1800,role=state.mode==='tides'?'tides':state.mode==='merger'?'merger':'growth',label=(id,text,x,y,fontSize=46)=>({id,text,x,y,anchor:'center',fontSize:fontSize*scale,fontWeight:600,role});
 const sets={
  growth:[label('component_accretion','Accretion',.17,.18),label('component_winds','Winds',.84,.77),label('component_fuel','Internal mixing',.46,.86)],
  merger:[],
  tides:[label('component_smbh','Central SMBH',.216,.79),label('component_isco','ISCO',.08,.735,44),label('component_rt','Unperturbed tidal radius',.20,.44,44),label('component_stellar_radius','Initial stellar radius',.655,.21,44),label('component_inflation','Inflated star',.755,.70),label('component_overflow','Overflow outside ISCO',.53,.74)]
 };
 if(state.mode==='tides'){
  const main=sets.tides.find(l=>l.id==='component_inflation');main.text=state.tidalStage==='compact'?'Compact star':state.tidalStage==='inflating'?'Inflating star':'Inflated star';
  if(state.tidalStage!=='overflow')sets.tides=sets.tides.filter(l=>l.id!=='component_overflow');
 }
 const project=xyz=>{const p=V(...xyz).project(camera);return[(p.x+1)/2,(1-p.y)/2]},leaders=[];
 if(state.mode==='merger'){
  sets.merger=labels.map(l=>{
   const [x,y]=project(l.position.toArray());
   const dy=l.id.startsWith('component_rich')?-.11:l.id==='component_remnant'?.15:.10;
   const item=label(l.id,l.text,x,y+dy,42);
   const half=item.text.length*item.fontSize/width*.27+.015;
   item.x=Math.max(half,Math.min(1-half,item.x));item.opacity=l.opacity??1;
   return item;
  });
 }

 if(state.mode==='growth'){const point=V(-.63,.40,.78);if(objects.asset_growth){objects.asset_growth.updateWorldMatrix(true,false);objects.asset_growth.localToWorld(point);}leaders.push({id:'component_fuel',from:[.46,.825],to:project(point.toArray()),role:'ink'});}
 if(state.mode==='tides'){
  leaders.push({id:'component_rt',from:[.20,.475],to:project(sceneLayout.moveReferencePoint('component_rt',[-2.7,.02,1.3]).toArray()),role:'ink'});
  leaders.push({id:'component_isco',from:[.08,.705],to:project(sceneLayout.moveReferencePoint('component_isco',[-3.1,.02,1.3]).toArray()),role:'ink'});
  leaders.push({id:'component_stellar_radius',from:[.655,.245],to:project(sceneLayout.moveReferencePoint('component_stellar_radius',[1.15,.5+.4*.83205,-.5-.4*.55470]).toArray()),role:'ink'});
  if(state.tidalStage==='overflow')leaders.push({id:'component_overflow',from:[.53,.705],to:project(sceneLayout.moveReferencePoint('component_overflow',[-.28,.18,.43]).toArray()),role:'tides'});
 }
 if(sceneLayout&&state.mode!=='merger'){
  for(const item of sets[state.mode]||[]){
   const [dx,dy]=sceneLayout.labelShift(item.id,camera);
   item.x+=dx;item.y+=dy;
   const leader=leaders.find(l=>l.id===item.id);
   if(leader){leader.from[0]+=dx;leader.from[1]+=dy;}
  }
 }
 return{width,height,aspect:width/height,theme:state.theme,mode:state.mode,layout:'column',fontSizeUnits:'output-pixels',labelMode:'poster',labels:sets[state.mode]||[],leaders,credit:sceneCredit(),note:'Schematic, not to physical scale.',...(state.mode==='tides'?{artistStage:state.tidalStage,externalCaption:'Stellar size increases at fixed orbital radius.'}:{})};
}
document.querySelector('#lessonPrev').onclick=()=>{
 setSceneStep(state.steps[state.mode]-1);
 if(state.steps[state.mode]===0)document.querySelector('#lessonNext').focus();
};
document.querySelector('#tidalViews').onclick=event=>{const button=event.target.closest('button');if(button)setTidalView(button.value);};
document.querySelector('#lessonReplay').onclick=()=>{
 startLessonSegment(true);
 if(!state.animate)setFlowAnimation(true);
 else render();
};
document.querySelector('#lessonNext').onclick=()=>{
 setSceneStep(state.steps[state.mode]+1);
 if(state.steps[state.mode]===sceneSteps[state.mode].length-1)
  document.querySelector(state.mode==='growth'?'#growthMix':'#lessonPrev').focus();
};
document.querySelector('#lessonToggle').onclick=event=>{
 const menu=event.currentTarget.closest('details');menu.open=false;
 setLessonEnabled(!lessonActive());menu.querySelector('summary').focus();
};
document.querySelector('#growthMix').oninput=event=>setGrowthMix(Number(event.target.value)/100,false);
document.querySelector('#growthMix').onchange=syncViewURL;
overflowWidthInput.oninput=()=>setOverflowWidth(overflowWidthInput.valueAsNumber,false);
overflowWidthInput.onchange=syncViewURL;
document.querySelector('#agnScale').onchange=event=>{
 setSpatialScale(event.target.value);
 const menu=event.target.closest('details');
 menu.open=false;menu.querySelector('summary').focus();
};
document.querySelector('#illustratedView').onclick=()=>{
 setSpatialScale('illustrated');flightToggle.focus();
};
flightToggle.onclick=()=>{
 const {playing,progress}=flight.getState();
 if(playing)flight.pause();
 else if(progress>=1)flight.replay();
 else flight.play();
};
flightProgress.oninput=()=>flight.setProgress(Number(flightProgress.value)/1000);
document.querySelector('#componentSelect').onchange=e=>setMode(e.target.value);
document.querySelector('#posterCamera').onclick=posterCamera;document.querySelector('#threeQuarter').onclick=exploreCamera;
document.querySelector('#flowToggle').onclick=()=>setFlowAnimation(!state.animate);
document.querySelector('#themeToggle').onclick=()=>{state.theme=state.theme==='light'?'dark':'light';rebuild()};
lumToggle.onclick=()=>{state.luminosity=!state.luminosity;syncLumUI();dirty=true;render()};
document.querySelector('#labelToggle').textContent='Poster labels';
document.querySelector('#labelToggle').onclick=()=>{if(state.mode!=='overview'){state.labels=!state.labels;syncControls();render();return}if(!state.labels){state.labels=true;state.labelMode='poster'}else if(state.labelMode==='poster'){state.labelMode='full'}else{state.labels=false}document.querySelector('#labelToggle').textContent=!state.labels?'Labels off':state.labelMode==='poster'?'Poster labels':'Full diagram';render()};
document.querySelector('#frameToggle').onclick=()=>setLayout(state.layout==='column'?'catalog':'column');
document.querySelector('#surfaceToggle').onclick=()=>{state.surface=!state.surface;document.querySelector('#surfaceToggle').textContent=state.surface?'Matte surface':'Stellar surface';rebuild();render()};
function setFlowAnimation(enabled){state.animate=Boolean(enabled);lastFrameTime=null;syncFlowUI();render();}
new ResizeObserver(size).observe(host);
window.addEventListener('resize',size);
document.body.dataset.mode=state.mode;
initializeEditor();setActiveCamera();rebuild();size();enterView();
window.agnScene={get flight(){return flight;},state};
if(params.get("dev")==="1")devEditor.setEnabled(true);
requestAnimationFrame(frame);
requestAnimationFrame(()=>{render();state.ready=true;window.__SCENE_READY__=true;document.querySelector('#loading').classList.add('hidden');
 startAutomaticFlight();});
