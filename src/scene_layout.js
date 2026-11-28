// Bind explanatory geometry to the editable model transforms. Baseline transforms belong
// to this construction of the scene and never enter exported GLB userData.
export function bindSceneLayout({THREE,world,objects,labels,arrows,tidalGroup,mode,layout}){
 const byName=name=>world.getObjectByName(name);
 const star=objects.tidal_inflated||objects.asset_tidal_inflated;
 const hole=objects.smbh||objects.asset_bh;
 if(star){
  for(const child of [...tidalGroup.children]){
   if(child===star)continue;
   if(child.isLine&&!child.name&&hole)hole.attach(child);
   else star.attach(child);
  }
  if(mode==='tides'){
   for(const child of [...world.children]){
    if(child.name==='localized_overflow')star.attach(child);
    else if(hole&&child.isLine)hole.attach(child);
   }
   const orbit=byName('same_orbit');if(orbit&&hole)hole.attach(orbit);
  }
 }
 const growth=objects.asset_growth;
 if(growth)for(const child of [...arrows.children])if(child.name.startsWith('gas_inflow')||child.name.startsWith('core_'))growth.attach(child);
 if(objects.higher_mass_bh_unstable){
  const fx=byName('unstable_fx');if(fx)objects.higher_mass_bh_unstable.attach(fx);
 }
 world.updateMatrixWorld(true);
 const named={
  agn_host:'Host stars and background galaxies',agn_blr:'Broad-line gas',agn_nlr:'Polar narrow-line gas',agn_torus:'Dusty torus',
  compact:'Stellar-mass compact object',smbh:'Central SMBH and disk',asset_bh:'Central SMBH',
  tidal_inflated:'Tidally inflated star',metamorphic:'Metamorphic star',immortal:'Immortal star',
  hpoor:'H-poor seed',balance:'Accreting star',rejuvenated:'Rejuvenated star',
  asset_tidal_inflated:'Tidally inflated star',asset_growth:'Accreting star',
  asset_merger_poor:'Merger seed',asset_merger_remnant:'Merger remnant',
  overview_bhstar_bound:'Bound envelope',overview_bhstar_unstable:'Unstable envelope',
  asset_compact:'Compact star',asset_bh_envelope:'BH envelope',asset_inflated:'Inflated envelope',
  low_mass_bh_bound:'Lower-mass BH outcome',higher_mass_bh_unstable:'Higher-mass BH outcome'
 };
 const items=Object.entries(objects).filter(([id,o])=>named[id]||o.userData.kind==='star')
  .map(([id,object])=>({id,object,label:named[id]||id.replace('runaway_hrich_','H-rich star ').replace(/asset_merger_rich(?:_(\d))?/,(_,n)=>'H-rich star '+(n||1)).replaceAll('_',' ')}));
 const originalMatrices=new Map(items.map(({id,object})=>[id,object.matrixWorld.clone()]));
 const base=new Map([...originalMatrices].map(([id,m])=>[id,m.clone().invert()]));
 const aliases={tidal_inflated:'tidal_inflated',smbh:hole===objects.asset_bh?'asset_bh':'smbh',
  overview_bh_bound:'overview_bhstar_bound',overview_bh_unstable:'overview_bhstar_unstable',
  component_accretion:'asset_growth',component_winds:'asset_growth',component_fuel:'asset_growth',
  component_poor:'asset_merger_poor',component_remnant:'asset_merger_remnant',component_merger_wind:'asset_merger_remnant',
  component_rich:'asset_merger_rich',component_rich_2:'asset_merger_rich_2',component_rich_3:'asset_merger_rich_3',
  component_compact:'asset_compact',component_inflated:'asset_inflated',component_bh:'asset_bh_envelope',component_envelope:'asset_bh_envelope',
  component_smbh:'asset_bh',isco:'smbh',initial_rt:'smbh',component_isco:'asset_bh',component_rt:'asset_bh',
  overflow:'tidal_inflated',component_stellar_radius:'asset_tidal_inflated',component_roche:'asset_tidal_inflated',
  component_l1:'asset_tidal_inflated',component_overflow:'asset_tidal_inflated',component_inflation:'asset_tidal_inflated',hrich:'runaway_hrich_2'
 };
 const anchored=[];
 for(const label of labels){
  const id=aliases[label.id]||(label.id.startsWith('bh_bound_')?'low_mass_bh_bound':label.id.startsWith('bh_unstable_')?'higher_mass_bh_unstable':label.id);
  if(base.has(id))anchored.push({label,object:objects[id],initial:label.position.clone(),local:label.position.clone().applyMatrix4(base.get(id))});
 }
 const between=(from,to,t)=>[[from,1-t],[to,t]];
 const seed='hpoor',remnant='rejuvenated',mseed='asset_merger_poor',mremnant='asset_merger_remnant';
 const edges={
  metamorphic_to_tidal_inflation:['metamorphic','tidal_inflated'],accretion_left:['proto_left','balance'],
  standard_mixing:['balance','metamorphic'],extra_mixing:['balance','immortal'],fuel_loss:['metamorphic',seed],
  no_merger:[seed,'compact'],runaway_merger:[seed,remnant],merger_sequence_path:[mseed,mremnant],
  star_bh_collision_branch:[remnant,null],star_bh_bound_branch:[null,'overview_bhstar_bound'],
  star_bh_unstable_branch:[null,'overview_bhstar_unstable'],post_merger:[remnant,null],accretion_right:['proto_right','runaway_hrich_3']
 };
 for(let i=0;i<3;i++){
  edges['runaway_hrich_path_'+(i+1)]=['runaway_hrich_'+(i+1),between(seed,remnant,[.35,.59,.81][i])];
  edges['merge_incoming_'+i]=[i?'asset_merger_rich_'+(i+1):'asset_merger_rich',between(mseed,mremnant,[.23,.50,.76][i])];
 }
 const vec=new THREE.Vector3();
 const transform=(p,descriptor)=>{
  const result=p.clone();
  for(const [id,weight] of (Array.isArray(descriptor)?descriptor:[[descriptor,1]])){
   if(base.has(id))result.addScaledVector(vec.copy(p).applyMatrix4(base.get(id)).applyMatrix4(objects[id].matrixWorld).sub(p),weight);
  }
  return result;
 };
 const links=[...arrows.children].filter(o=>edges[o.name]&&o.userData.curve).map(group=>{
  const curve=group.userData.curve,body=group.children.find(o=>o.geometry?.type==='TubeGeometry'),head=group.children.find(o=>o.geometry?.type==='ConeGeometry');
  return {group,curve,original:curve.points.map(p=>p.clone()),body,head};
 });
 const midpointLabels={metamorphic_to_tidal_inflation:'tidal_process',runaway_merger:'merger',no_merger:'no_merger',extra_mixing:'mix_extra'};
 for(const link of links){
  link.label=labels.find(l=>l.id===midpointLabels[link.group.name]);
  if(link.label)link.labelOffset=link.label.position.clone().sub(link.curve.getPoint(.5));
 }
 function update(){
  world.updateMatrixWorld(true);
  for(const {label,local,object} of anchored)label.position.copy(local).applyMatrix4(object.matrixWorld);
  for(const link of links){
   const {group,body,head,original,curve}=link,[from,to]=edges[group.name];
   const next=original.map((p,i)=>transform(p,from).lerp(transform(p,to),i/(original.length-1)));
   if(next.every((p,i)=>p.distanceToSquared(curve.points[i])<1e-14))continue;
   curve.points=next;curve.updateArcLengths();
   if(body){const old=body.geometry,{tubularSegments,radius,radialSegments}=old.parameters;
    body.geometry=new THREE.TubeGeometry(curve,tubularSegments,radius,radialSegments,false);old.dispose();}
   if(head){head.position.copy(curve.getPoint(1));head.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),curve.getTangent(1).normalize());}
   if(link.label)link.label.position.copy(curve.getPoint(.5)).add(link.labelOffset);
  }
 }
 const labelAnchors=new Map(anchored.map(a=>[a.label.id,a]));
 function labelShift(id,camera){
  const a=labelAnchors.get(id);if(!a)return [0,0];
  const old=a.initial.clone().project(camera),now=a.label.position.clone().project(camera);
  return [(now.x-old.x)/2,(old.y-now.y)/2];
 }
 function moveReferencePoint(id,coordinates){
  const a=labelAnchors.get(id),point=new THREE.Vector3(...coordinates);
  return a?point.applyMatrix4(base.get(aliases[id])).applyMatrix4(a.object.matrixWorld):point;
 }
 function transformsEdited(ids){
  return ids.some(id=>{
   if(!base.has(id))return false;
   const o=objects[id];o.updateWorldMatrix(true,false);
   return originalMatrices.get(id).elements.some((n,i)=>Math.abs(n-o.matrixWorld.elements[i])>1e-7);
  });
 }
 return {items,update,labelShift,moveReferencePoint,transformsEdited};
}
