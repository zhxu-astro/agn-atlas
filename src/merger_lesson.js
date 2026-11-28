// These scenes follow the first two events in the recorded 100 kyr chain.
// The displayed separation and stellar radii are chosen for the cutaway view.
export const MERGER_STEPS = [
  {
    title: 'Two stars meet',
    text: 'The seed star has used up some of its core hydrogen. The arrow shows a hydrogen-rich star approaching it in the disk.',
    labels: ['component_poor', 'component_rich']
  },
  {
    title: 'The first merger', duration: 3.8,
    text: 'Watch the two surfaces touch. The envelopes join and settle into one star. In this fully mixed model, the remnant has about 71 solar masses.',
    labels: ['component_remnant'],
    callouts: {component_remnant: 'Remnant · 71.17 M☉'}
  },
  {
    title: 'Between mergers',
    text: 'A wind returns gas to the disk while the star continues to accrete. In this model, the combined effect over 100,000 years brings its mass from about 71 to 33 solar masses.',
    labels: ['component_merger_wind']
  },
  {
    title: 'A second star approaches',
    text: 'A second hydrogen-rich star approaches the remnant in the disk. By now, the remnant has about 33 solar masses.',
    labels: ['component_remnant', 'component_rich_2'],
    callouts: {component_remnant: 'Remnant · 33.41 M☉'}
  },
  {
    title: 'The second merger', duration: 4.0,
    text: 'The second star makes off-center contact with the remnant. Their shared envelope rounds out into a star of about 84 solar masses in this model.',
    labels: ['component_remnant'],
    callouts: {component_remnant: 'Remnant · 83.63 M☉'}
  }
];

// Put the teaching pose on a parent so the inspector continues to read and
// save just the user's local transform on each star. Capture the factory
// centers before the editor reapplies a previously saved layout.
function carrierFor(THREE, object) {
  const parent = object.parent;
  const group = new THREE.Group();
  group.name = object.name + '_encounter_pose';
  const center = object.position.clone();
  parent.add(group);
  group.add(object);
  return {
    object, group,
    // Resolve a teaching pose in the common parent's coordinates, including
    // any saved offset. Movement never writes to the inspector's object.
    centerAt(pose, out) {
      return out.copy(object.position).sub(center).multiplyScalar(pose.size).add(pose.center);
    },
    place(point, size, stretch = 0, roll = 0) {
      const transverse = size / Math.sqrt(1 + stretch);
      group.scale.set(size * (1 + stretch), transverse, transverse);
      group.rotation.z = roll;
      group.position.copy(object.position).multiply(group.scale).applyQuaternion(group.quaternion)
        .negate().add(point);
      group.visible = true;
    },
    restore() {
      parent.add(object);
      group.removeFromParent();
    }
  };
}

// The first progenitor is a cutaway with the same topology as the remnant.
// Morph its interior boundaries as well as the outer radius so the cutaway
// stays open throughout contact. The remnant takes over at the matched pose.
function matchRemnantProfile(seed, remnant) {
  const parts = [], ratio = seed.userData.radius / remnant.userData.radius;
  function match(node, target) {
    if (node.isMesh && target?.isMesh) {
      const original = node.geometry, targetShape = target.geometry;
      if (original.attributes.position.count !== targetShape.attributes.position.count) return;
      const geometry = original.clone();
      const position = targetShape.attributes.position.clone();
      for (let i = 0; i < position.count; i++)
        position.setXYZ(i,position.getX(i)*ratio,position.getY(i)*ratio,position.getZ(i)*ratio);
      geometry.morphAttributes.position = [position];
      geometry.morphAttributes.normal = [targetShape.attributes.normal];
      node.geometry = geometry;
      node.updateMorphTargets();
      const originalMaterial=node.material, blend=originalMaterial.clone();
      blend.onBeforeCompile=originalMaterial.onBeforeCompile;
      blend.customProgramCacheKey=originalMaterial.customProgramCacheKey;
      blend.transparent=true;blend.depthWrite=false;
      blend.polygonOffset=true;blend.polygonOffsetFactor=-2;blend.polygonOffsetUnits=-2;
      parts.push({node,original,geometry,originalMaterial,blend});
    }
    node.children.forEach((child,i) => match(child,target?.children[i]));
  }
  match(seed,remnant);
  return {
    set(weight) { for(const {node} of parts)node.morphTargetInfluences[0]=weight; },
    fade(progress) {
      // Once the silhouettes match, blend their interior colouring in place.
      // Only temporary copies change opacity; each edited material survives.
      for(const {node,originalMaterial,blend} of parts){
        blend.opacity=originalMaterial.opacity*(1-progress);
        node.material=progress>0?blend:originalMaterial;
      }
    },
    dispose() {
      for(const {node, original, geometry, originalMaterial, blend} of parts) {
        node.material=originalMaterial;blend.dispose();
        node.geometry=original; delete node.morphTargetDictionary; delete node.morphTargetInfluences;
        geometry.dispose();
      }
    }
  };
}

// A rounded three-dimensional neck spans the touching photospheres. Its
// cross-sections follow the two lobes; there is no bridge before contact.
function createEnvelopeNeck(THREE, parent, shellA, shellB) {
  const rows=20, sides=36, vertices=(rows+1)*(sides+1);
  const positions=new THREE.Float32BufferAttribute(new Float32Array(vertices*3),3);
  const colours=new THREE.Float32BufferAttribute(new Float32Array(vertices*4),4);
  const indices=[], tint=new THREE.Color(), heated=new THREE.Color('#e0a272');
  const geometry=new THREE.BufferGeometry();
  for(let row=0;row<=rows;row++){
    const u=row/rows;
    for(let j=0;j<=sides;j++){
      const i=row*(sides+1)+j;
      tint.copy(shellA.color).lerp(shellB.color,u)
        .lerp(heated,.10*Math.sin(Math.PI*u)**2*(.8+.2*Math.cos(2*Math.PI*j/sides+u*3)));
      colours.setXYZW(i,tint.r,tint.g,tint.b,Math.sin(Math.PI*u)**2);
      if(row<rows&&j<sides){
        const next=i+sides+1;
        indices.push(i,i+1,next, i+1,next+1,next);
      }
    }
  }
  geometry.setAttribute('position',positions);geometry.setAttribute('color',colours);geometry.setIndex(indices);
  const material=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.8,side:THREE.FrontSide,transparent:true,depthWrite:false});
  const mesh=new THREE.Mesh(geometry,material);mesh.name='common_envelope_contact';mesh.frustumCulled=false;
  mesh.visible=false;parent.add(mesh);
  const axis=new THREE.Vector3(1,0,0), direction=new THREE.Vector3();
  const section=(x,long,across)=>across*Math.sqrt(Math.max(0,1-(x/long)**2));
  function update(a,b,r1,r2,stretch1,stretch2){
    direction.subVectors(b,a);
    const d=direction.length(), first=r1*(1+stretch1), second=r2*(1+stretch2);
    const depth=first+second-d;
    mesh.visible=depth>0 && d>Math.abs(first-second) && r2>.03;
    if(!mesh.visible)return;
    material.opacity=.84*(1-THREE.MathUtils.smoothstep(depth/Math.min(first,second),.25,.85));
    if(material.opacity<.01){mesh.visible=false;return;}
    const across1=r1/Math.sqrt(1+stretch1),across2=r2/Math.sqrt(1+stretch2);
    // Locate the circle where the two ellipsoid profiles have equal radius.
    let lo=Math.max(-first,d-second),hi=Math.min(first,d+second);
    for(let i=0;i<9;i++){
      const x=(lo+hi)*.5;
      if(section(x,first,across1)>section(d-x,second,across2))lo=x;else hi=x;
    }
    const joint=(lo+hi)*.5, half=Math.min(r1,r2)*.29*Math.min(1,depth/.14);
    const softness=half*1.85;
    for(let row=0;row<=rows;row++){
      const u=row/rows, x=joint+(2*u-1)*half;
      const left=section(x,first,across1), right=section(d-x,second,across2);
      const blend=Math.max(0,1-Math.abs(left-right)/softness);
      const radius=Math.max(left,right)+softness*blend*blend*.25;
      for(let j=0;j<=sides;j++){
        const phi=2*Math.PI*j/sides, i=row*(sides+1)+j;
        positions.setXYZ(i,x,radius*Math.cos(phi),radius*Math.sin(phi));
      }
    }
    positions.needsUpdate=true;geometry.computeVertexNormals();
    mesh.position.copy(a);mesh.quaternion.setFromUnitVectors(axis,direction.normalize());
  }
  return {mesh,update,dispose(){mesh.removeFromParent();geometry.dispose();material.dispose();}};
}

export function createMergerLesson({THREE, objects, world}) {
  const seed = carrierFor(THREE, objects.asset_merger_poor);
  const remnant = carrierFor(THREE, objects.asset_merger_remnant);
  const incomingStars = ['asset_merger_rich','asset_merger_rich_2','asset_merger_rich_3']
    .map(id => carrierFor(THREE, objects[id]));
  const bodies = [seed, remnant, ...incomingStars];
  const track = world.getObjectByName('merger_sequence_path');
  const diagram = [track, ...incomingStars.map((_, i) => world.getObjectByName('merge_incoming_' + i))];
  const diagramVisibility = diagram.map(node => node.visible);
  diagram.forEach(node => { node.visible = false; });

  const outflow = remnant.object.getObjectByName('stellar_surface_mass_loss');
  const windMask = carrierFor(THREE, outflow);

  // A single cue links the two currently distinct surfaces. It shares the
  // diagram's colour and follows the stars when the user edits either one.
  const colour = track.children[0].material.color;
  const positions = new THREE.Float32BufferAttribute(new Float32Array(18), 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', positions);
  const material = new THREE.LineBasicMaterial({color:colour,transparent:true,opacity:.78});
  const approach = new THREE.LineSegments(geometry, material);
  approach.name = 'current_incoming_star_approach';
  approach.frustumCulled = false;
  world.add(approach);
  let incoming = null, primary = null;
  const start = new THREE.Vector3(), end = new THREE.Vector3(), direction = new THREE.Vector3();
  const side = new THREE.Vector3(), scale = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  function update() {
    if (!incoming || !primary) return;
    incoming.object.getWorldPosition(start);
    primary.object.getWorldPosition(end);
    direction.subVectors(end,start);
    const distance = direction.length();
    direction.normalize();
    function surfaceOffset(body) {
      body.object.getWorldScale(scale);
      return body.object.userData.radius * Math.max(scale.x,scale.y,scale.z) + .10;
    }
    const fromSurface = surfaceOffset(incoming), toSurface = surfaceOffset(primary);
    const gap = distance - fromSurface - toSurface;
    approach.visible = gap > .12 && incoming.object.visible && primary.object.visible;
    if (!approach.visible) return;
    start.addScaledVector(direction,fromSurface);
    end.addScaledVector(direction,-toSurface);
    const head = Math.min(.18,gap*.28);
    // A small open V reads beside a star in both the planar and orbital views.
    side.set(0,1,0).addScaledVector(direction,-direction.y);
    if(side.lengthSq()<.001)side.set(1,0,0).addScaledVector(direction,-direction.x);
    side.normalize().multiplyScalar(head*.46);
    a.copy(end).addScaledVector(direction,-head);
    b.copy(a).sub(side);
    a.add(side);
    world.worldToLocal(start);world.worldToLocal(end);
    world.worldToLocal(a);world.worldToLocal(b);
    [start,end,end,a,end,b].forEach((p,i) => positions.setXYZ(i,p.x,p.y,p.z));
    positions.needsUpdate = true;
  }

  const pose = (x,y,z,size) => ({center:new THREE.Vector3(x,y,z),size});
  const seedPose=pose(-.45,.10,.20,1.60), endPose=pose(-.22,.10,.18,1.16);
  const entries=[pose(1.88,.16,-.30,1.50),pose(2.04,.22,-.52,1.34)];
  const firstProfile=matchRemnantProfile(seed.object,remnant.object);
  const neck=createEnvelopeNeck(THREE,seed.group.parent,seed.object.getObjectByName('stellar_envelope').material,
    incomingStars[0].object.getObjectByName('stellar_envelope').material);
  const fromA=new THREE.Vector3(),fromB=new THREE.Vector3(),target=new THREE.Vector3();
  const pointA=new THREE.Vector3(),pointB=new THREE.Vector3(),impact=new THREE.Vector3();
  const ease=p=>p*p*(3-2*p);
  const between=(p,lo,hi)=>ease(THREE.MathUtils.clamp((p-lo)/(hi-lo),0,1));
  let stage=0, lastProgress=-1;
  function show(body, position) {
    body.place(body.centerAt(position, pointA),position.size);
  }

  function sample(elapsedSeconds=0, atRest=false) {
    const duration=MERGER_STEPS[stage].duration;
    if(!duration)return;
    const p=atRest?1:THREE.MathUtils.clamp(elapsedSeconds/duration,0,1);
    // During the encounter, use live editable transforms even if paused.
    if(p===1 && lastProgress===1)return;
    lastProgress=p;
    const first=stage===1, primaryBody=first?seed:remnant;
    const intruder=incomingStars[first?0:1], initial=first?seedPose:endPose;
    const entry=entries[first?0:1];
    primaryBody.centerAt(initial,fromA); intruder.centerAt(entry,fromB);
    remnant.centerAt(endPose,target);
    const close=between(p,0,.82), absorb=between(p,.46,.83);
    // Both stars follow a grazing encounter in the disk plane. The contact
    // point migrates with their common envelope as it settles into its seat.
    impact.copy(fromA).lerp(fromB,first?.28:.23).lerp(target,between(p,.39,1));
    const bend=Math.sin(Math.PI*close);
    pointA.copy(fromA).lerp(impact,close); pointA.z-=.15*bend;
    pointB.copy(fromB).lerp(impact,close); pointB.z+=.34*bend;
    pointB.y+=.11*bend;
    // The grazing stream enters the retained mantle on the far side of the
    // cutaway. Its head stays in the envelope instead of crossing the core.
    pointB.x+=.58*absorb; pointB.z-=.91*absorb;
    const tidal=between(p,.04,.45)*(1-between(p,.55,.89));
    const wobble=p>.65 ? .075*Math.sin((p-.65)*32)*(1-between(p,.65,1)) : 0;
    const finalSize=endPose.size*remnant.object.userData.radius/primaryBody.object.userData.radius;
    const massVolume=THREE.MathUtils.lerp(initial.size**3,finalSize**3,absorb);
    const primarySize=Math.cbrt(massVolume);
    seed.group.visible=false;remnant.group.visible=false;intruder.group.visible=false;neck.mesh.visible=false;
    const resolve=first?between(p,.83,.98):0;
    if(p<1) {
      primaryBody.place(pointA,primarySize,.14*tidal+wobble,.045*bend+wobble*.45);
      if(first) {
        firstProfile.set(absorb);firstProfile.fade(resolve);
        if(resolve>0){
          remnant.place(pointA,endPose.size,.14*tidal+wobble,.045*bend+wobble*.45);
          seed.group.visible=resolve<1;
        }
      }
      if(absorb<1) {
        // The incoming material contracts only after the surfaces meet.
        // Its centre is already inside the common envelope as it disappears.
        const remaining=(1-absorb);
        const incomingSize=entry.size*Math.cbrt(remaining), elongation=.29*tidal+.66*absorb;
        intruder.place(pointB,incomingSize,elongation,.12*bend+.65*absorb);
        if(primaryBody.object.visible && intruder.object.visible){
          neck.update(pointA,pointB,primarySize*primaryBody.object.userData.radius*primaryBody.object.scale.x,
            incomingSize*intruder.object.userData.radius*intruder.object.scale.x,.14*tidal+wobble,elongation);
        }
      }
    }else{
      show(remnant,endPose);
    }
    const state=world.userData.mergerLesson;
    state.progress=p;
    state.completedEncountersShown=(first?0:1)+(absorb===1?1:0);
  }
  function allowsLabel(id) {
    return id!=='component_remnant'||!MERGER_STEPS[stage].duration||lastProgress>=1;
  }
  function apply(index) {
    if (!Number.isInteger(index) || !MERGER_STEPS[index]) return;
    stage=index;lastProgress=-1;
    bodies.forEach(body => { body.group.visible = false; });
    firstProfile.set(0);firstProfile.fade(0);neck.mesh.visible=false;
    incoming = null;primary = null;approach.visible = false;
    windMask.group.visible = index === 2 || index === 3;
    world.userData.mergerLesson = {
      step: index + 1, title: MERGER_STEPS[index].title, progress:1,
      source: 'recorded_stage_endpoints.csv · m20_4xm50_100k',
      completedEncountersShown: index === 0 ? 0 : 1
    };
    if(MERGER_STEPS[index].duration){sample(0);return;}
    primary=index===0?seed:remnant;
    show(primary,index===0?seedPose:endPose);
    if(index===0||index===3){
      const i=index===0?0:1;
      incoming=incomingStars[i];show(incoming,entries[i]);update();
    }
  }
  function dispose() {
    neck.dispose();firstProfile.dispose();windMask.restore();bodies.forEach(body => body.restore());
    diagram.forEach((node, i) => { node.visible = diagramVisibility[i]; });
    approach.removeFromParent();geometry.dispose();material.dispose();
    delete world.userData.mergerLesson;
  }
  return {apply,sample,allowsLabel,update,dispose};
}
