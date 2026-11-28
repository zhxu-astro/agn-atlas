import { TransformControls } from '../vendor/TransformControls.js';

/**
 * Developer-only artist layout editor. `getObjects` returns
 * {id,label,object,editable?:boolean,reason?:string}[], while getParameters returns
 * {id,label,min,max,step,get,set,defaultValue?,type?,unit?}[] (numbers or booleans).
 * Call refresh after every scene rebuild, even while the panel is closed. Pause
 * automatic object transforms in onEnabled; onChange should request a render.
 */
export function createDevEditor({
  THREE, scene, camera, renderer, controls,
  container = renderer?.domElement.parentElement,
  toggleButton = null,
  getContext = () => ({ mode: 'scene', layout: 'default' }),
  getObjects = () => [], getParameters = () => [],
  onChange = () => {}, onEnabled = () => {},
  storageKey = 'agn.developer.scene.v1'
} = {}) {
  if (!THREE || !scene || !camera || !renderer || !controls || !container) {
    throw new TypeError('createDevEditor requires THREE, scene, camera, renderer, controls and a container.');
  }
  if (!document.querySelector('link[data-dev-editor-style]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet'; link.href = new URL('./dev_editor.css', import.meta.url).href;
    link.dataset.devEditorStyle = ''; document.head.appendChild(link);
  }
  const canvas = renderer.domElement;
  const panel = document.createElement('aside');
  panel.className = 'dev-editor'; panel.hidden = true; panel.setAttribute('aria-label', 'Developer scene editor');
  panel.innerHTML = `
    <div class="dev-editor-heading"><div><h2>Scene editor</h2></div><button type="button" data-action="close" aria-label="Close scene editor">×</button></div>
    <div class="dev-editor-context"></div>
    <section><label class="dev-editor-label" for="devObjectSelect">Scene object <span data-role="count"></span></label><select id="devObjectSelect" aria-label="Scene object"><option value="">Select in scene…</option></select></section>
    <div class="dev-editor-tools" role="group" aria-label="Transform tool"><button type="button" data-tool="translate" title="Move · W">Move <kbd>W</kbd></button><button type="button" data-tool="rotate" title="Rotate · E">Rotate <kbd>E</kbd></button><button type="button" data-tool="scale" title="Scale · R">Scale <kbd>R</kbd></button></div>
    <div class="dev-editor-options"><button type="button" data-action="space" title="Toggle world/local axes · Q">World</button><label><input type="checkbox" data-action="snap"> Snap <kbd>⇧</kbd></label><button type="button" data-action="frame" title="Frame selected object · F">Focus <kbd>F</kbd></button></div>
    <section class="dev-editor-transform"><div class="dev-editor-section-heading"><h3>Transform</h3><span>local values</span></div><div class="dev-editor-axis-heading"><span></span><span>X</span><span>Y</span><span>Z</span></div><div data-role="transform-fields"></div><p class="dev-editor-lock" hidden></p></section>
    <section class="dev-editor-parameters"><div class="dev-editor-section-heading"><h3>Scene controls</h3></div><div data-role="parameters"></div></section>
    <div class="dev-editor-history"><button type="button" data-action="undo" title="Undo · Ctrl/Cmd Z">↶ Undo</button><button type="button" data-action="redo" title="Redo · Ctrl/Cmd Shift Z">Redo ↷</button></div>
    <div class="dev-editor-footer"><div class="dev-editor-save-row"><button type="button" data-action="save">Save layout</button><button type="button" data-action="reset">Reset this view</button></div><p class="dev-editor-status" role="status">Changes save in this browser.</p><p class="dev-editor-hint">Saved per mode and frame, in this browser.</p></div>`;
  container.appendChild(panel);
  const q = selector => panel.querySelector(selector);
  const objectSelect = q('#devObjectSelect'), status = q('.dev-editor-status');
  const transformFields = q('[data-role="transform-fields"]'), parameterFields = q('[data-role="parameters"]');
  const fields = new Map(), parameterInputs = new Map();
  let enabled = false, disposed = false, refreshing = false, context = null, contextId = '', records = [], descriptors = [];
  let selected = null, tool = 'translate', space = 'world', snap = false, dirty = false;
  let editBefore = null, undoStack = [], redoStack = [], pointerStart = null, controlsBeforeDrag = null, gizmoHideDepth = 0;
  const baselines = new Map(), defaults = new Map(), working = new Map();
  const canvasTouchAction = canvas.style.touchAction;
  const transform = new TransformControls(camera, canvas);
  transform.setSize(.82); transform.enabled = false;
  transform.disconnect(); canvas.style.touchAction = canvasTouchAction;
  const gizmo = transform.getHelper(); gizmo.name = 'developer_transform_gizmo'; gizmo.visible = false; scene.add(gizmo);
  const box = new THREE.Box3Helper(new THREE.Box3(), 0x64d7ca);
  box.name = 'developer_selection_bounds'; box.material.depthTest = false;
  box.material.transparent = true; box.material.opacity = .55; box.renderOrder = 1001; box.visible = false; scene.add(box);
  const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2();raycaster.layers.enable(1);

  function notify(reason, details = {}) {
    if (!disposed) onChange({ reason, context: context ? { ...context } : null, selectedId: selected?.id || null, ...details });
  }
  function normaliseObjects() {
    const input = getObjects() || [], seen = new Set();
    const list = Array.isArray(input) ? input : Object.entries(input).map(([id, object]) => ({ id, object }));
    return list.map((item, i) => item?.isObject3D ? { id: item.name || String(i), object: item } : item)
      .filter(item => item?.object?.isObject3D).map((item, i) => {
        let id = String(item.id || item.object.name || i); const base = id; let duplicate = 1;
        while (seen.has(id)) id = base + '#' + duplicate++;
        seen.add(id); return { ...item, id, label: String(item.label || item.object.name || id).replaceAll('_', ' ') };
      });
  }
  function getDescriptors() {
    return (getParameters() || []).filter(item => item?.id && typeof item.get === 'function' && typeof item.set === 'function');
  }
  const localKey = id => storageKey + '/' + id;
  function readSaved(id) {
    try { const data = JSON.parse(localStorage.getItem(localKey(id)) || 'null'); return data?.version === 1 ? data : null; }
    catch { return null; }
  }
  function objectSnapshot(object) {
    return { position: object.position.toArray(), quaternion: object.quaternion.toArray(), scale: object.scale.toArray() };
  }
  function snapshot() {
    const transforms = Object.fromEntries(records.filter(r => r.editable !== false).map(r => [r.id, objectSnapshot(r.object)]));
    const parameters = {};
    for (const d of descriptors) { const value = d.get(); if (typeof value === 'boolean' || Number.isFinite(value)) parameters[d.id] = value; }
    return { version: 1, transforms, parameters, selectionId: selected?.id || null, ui: { tool, space, snap } };
  }
  function validArray(value, length) { return Array.isArray(value) && value.length === length && value.every(Number.isFinite); }
  function applyTransform(record, value) {
    if (!value || record.editable === false) return;
    if (validArray(value.position, 3)) record.object.position.fromArray(value.position);
    if (validArray(value.quaternion, 4) && value.quaternion.some(v => Math.abs(v) > .000001)) record.object.quaternion.fromArray(value.quaternion).normalize();
    if (validArray(value.scale, 3) && value.scale.every(v => v > .0001 && v < 1000)) record.object.scale.fromArray(value.scale);
    record.object.updateMatrixWorld(true);
  }
  function setParameter(d, value) {
    const bool = d.type === 'boolean' || typeof d.get() === 'boolean';
    if (bool) { if (typeof value === 'boolean') d.set(value); return; }
    if (!Number.isFinite(Number(value))) return;
    const bounded = Math.min(d.max ?? Infinity, Math.max(d.min ?? -Infinity, Number(value)));
    d.set(bounded);
  }
  function applySnapshot(data, includeParameters = true) {
    if (!data) return;
    if (includeParameters) for (const d of descriptors) if (Object.hasOwn(data.parameters || {}, d.id)) setParameter(d, data.parameters[d.id]);
    // Parameter callbacks may rebuild a mode. Resolve the current object refs again.
    const current = normaliseObjects(); if (current.length) records = current;
    for (const r of records) applyTransform(r, data.transforms?.[r.id]);
    if (data.ui) {
      tool = ['translate', 'rotate', 'scale'].includes(data.ui.tool) ? data.ui.tool : tool;
      space = data.ui.space === 'local' ? 'local' : 'world'; snap = !!data.ui.snap;
    }
  }
  function updateStatus(message) {
    status.textContent = message || (dirty ? 'Unsaved changes · save to keep this view.' : readSaved(contextId) ? 'Saved in this browser.' : 'Changes save in this browser.');
    status.classList.toggle('is-dirty', dirty);
  }
  function retainWorking() { if (contextId) working.set(contextId, { data: snapshot(), dirty }); }
  function beginEdit() { if (!editBefore) editBefore = snapshot(); }
  function commitEdit() {
    if (!editBefore) return;
    const after = snapshot();
    if (JSON.stringify(editBefore) !== JSON.stringify(after)) {
      undoStack.push(editBefore); if (undoStack.length > 40) undoStack.shift(); redoStack = []; dirty = true; retainWorking();
    }
    editBefore = null; updateStatus(); syncHistory();
  }
  function syncHistory() { q('[data-action="undo"]').disabled = undoStack.length === 0; q('[data-action="redo"]').disabled = redoStack.length === 0; }
  function history(direction) {
    commitEdit(); const source = direction < 0 ? undoStack : redoStack, target = direction < 0 ? redoStack : undoStack;
    if (!source.length) return;
    target.push(snapshot()); const data = source.pop(); applySnapshot(data); dirty = true; retainWorking();
    rebuildObjectOptions(); select(data.selectionId || selected?.id, false); syncAll(); updateStatus(); notify('history');
  }
  function updateBounds() {
    if (!enabled || !selected || gizmoHideDepth > 0) { box.visible = false; return; }
    selected.object.updateWorldMatrix(true, true);
    const radius=Number(selected.object.userData.radius);
    if(radius>0){
      box.box.min.setScalar(-radius);box.box.max.setScalar(radius);box.box.applyMatrix4(selected.object.matrixWorld);
    }else box.box.setFromObject(selected.object);
    box.visible = !box.box.isEmpty();
  }
  function syncTransformFields() {
    const activeInput = document.activeElement;
    for (const [key, input] of fields) {
      const [type, axis] = key.split('.'); input.disabled = !selected || selected.editable === false;
      if (input === activeInput) continue;
      if (!selected) { input.value = ''; continue; }
      const raw = selected.object[type][axis], value = type === 'rotation' ? THREE.MathUtils.radToDeg(raw) : raw;
      input.value = String(Math.round(value * 1000) / 1000);
    }
    const locked = selected?.editable === false;
    q('.dev-editor-lock').hidden = !locked;
    q('.dev-editor-lock').textContent = locked ? selected.reason || 'This object keeps fixed geometry.' : '';
    q('[data-action="frame"]').disabled = !selected;
  }
  function syncTool() {
    transform.setMode(tool); transform.setSpace(tool === 'scale' ? 'local' : space);
    for (const b of panel.querySelectorAll('[data-tool]')) b.setAttribute('aria-pressed', String(b.dataset.tool === tool));
    q('[data-action="space"]').textContent = tool === 'scale' || space === 'local' ? 'Local' : 'World';
    q('[data-action="space"]').disabled = tool === 'scale'; q('[data-action="snap"]').checked = snap;
    transform.setTranslationSnap(snap ? .1 : null); transform.setRotationSnap(snap ? Math.PI / 12 : null); transform.setScaleSnap(snap ? .1 : null);
  }
  function syncParameters() {
    for (const d of descriptors) {
      const inputs = parameterInputs.get(d.id); if (!inputs) continue;
      const value = d.get();
      for (const input of inputs) {
        if (input === document.activeElement) continue;
        if (input.type === 'checkbox') input.checked = !!value;
        else if (Number.isFinite(value)) input.value = String(Math.round(value * 10000) / 10000);
      }
    }
  }
  function syncAll() { syncTransformFields(); syncParameters(); syncTool(); syncHistory(); updateBounds(); }
  function select(id, requestRender = true) {
    selected = records.find(r => r.id === id) || null; objectSelect.value = selected?.id || '';
    transform.detach();
    if (enabled && selected?.editable !== false && selected) transform.attach(selected.object);
    gizmo.visible = gizmoHideDepth === 0 && enabled && !!selected && selected.editable !== false;
    syncTransformFields(); updateBounds();
    if (requestRender) notify('selection');
  }
  function setTool(value) { if (!['translate', 'rotate', 'scale'].includes(value)) return; tool = value; syncTool(); retainWorking(); notify('tool'); }
  function rebuildObjectOptions() {
    objectSelect.replaceChildren(new Option('Select in scene…', ''));
    for (const r of records) objectSelect.add(new Option(r.label + (r.editable === false ? ' · fixed' : ''), r.id));
    q('[data-role="count"]').textContent = String(records.length);
  }
  function rebuildParameters() {
    parameterFields.replaceChildren(); parameterInputs.clear(); q('.dev-editor-parameters').hidden = descriptors.length === 0;
    for (const d of descriptors) {
      const row = document.createElement('div'); row.className = 'dev-editor-parameter';
      const label = document.createElement('label'); label.textContent = d.label || d.id; row.appendChild(label);
      const inputs = [], boolean = d.type === 'boolean' || typeof d.get() === 'boolean';
      const numeric = document.createElement('input'); numeric.dataset.parameter = d.id; numeric.setAttribute('aria-label', d.label || d.id);
      if (boolean) { numeric.type = 'checkbox'; row.classList.add('is-boolean'); }
      else {
        numeric.type = 'number'; numeric.step = String(d.step ?? .01);
        if (Number.isFinite(d.min)) numeric.min = String(d.min);
        if (Number.isFinite(d.max)) numeric.max = String(d.max);
        if (Number.isFinite(d.min) && Number.isFinite(d.max)) {
          const range = document.createElement('input'); range.type = 'range'; range.min = String(d.min); range.max = String(d.max); range.step = numeric.step;
          range.dataset.parameterRange = d.id; range.setAttribute('aria-label', (d.label || d.id) + ' slider'); row.appendChild(range); inputs.push(range);
        }
      }
      label.htmlFor = 'devParameter_' + d.id; numeric.id = label.htmlFor; row.appendChild(numeric); inputs.push(numeric);
      for (const input of inputs) {
        input.addEventListener('focus', beginEdit); input.addEventListener('pointerdown', beginEdit);
        input.addEventListener('input', () => {
          beginEdit(); setParameter(d, boolean ? input.checked : Number(input.value)); syncParameters();
          notify('parameter', { parameterId: d.id, value: d.get() });
        });
        input.addEventListener('change', commitEdit); input.addEventListener('blur', commitEdit);
      }
      parameterInputs.set(d.id, inputs); parameterFields.appendChild(row);
    }
    syncParameters();
  }
  for (const [type, title, step] of [['position', 'Position', .05], ['rotation', 'Rotation°', 1], ['scale', 'Scale', .01]]) {
    const row = document.createElement('div'); row.className = 'dev-editor-transform-row';
    const label = document.createElement('span'); label.textContent = title; row.appendChild(label);
    for (const axis of ['x', 'y', 'z']) {
      const input = document.createElement('input'); input.type = 'number'; input.step = String(step);
      input.dataset.transform = type; input.dataset.axis = axis; input.setAttribute('aria-label', title + ' ' + axis.toUpperCase());
      if (type === 'scale') input.min = '.01';
      input.addEventListener('focus', beginEdit);
      input.addEventListener('input', () => {
        if (!selected || selected.editable === false || input.value === '' || !Number.isFinite(Number(input.value))) return;
        beginEdit(); let value = Number(input.value); if (type === 'scale') value = Math.max(.01, Math.min(100, value));
        selected.object[type][axis] = type === 'rotation' ? THREE.MathUtils.degToRad(value) : value;
        selected.object.updateMatrixWorld(true); updateBounds(); notify('transform', { phase: 'input' });
      });
      input.addEventListener('change', commitEdit); input.addEventListener('blur', commitEdit);
      fields.set(type + '.' + axis, input); row.appendChild(input);
    }
    transformFields.appendChild(row);
  }
  function refresh() {
    if (disposed || refreshing) return;
    refreshing = true;
    try {
      const nextContext = getContext() || {}, nextId = encodeURIComponent(nextContext.mode || 'scene') + '/' + encodeURIComponent(nextContext.layout || 'default');
      const nextRecords = normaliseObjects(), rebuilt = nextId !== contextId || nextRecords.length !== records.length || nextRecords.some((r, i) => r.id !== records[i]?.id || r.object !== records[i]?.object);
      if (!rebuilt) { if (enabled) { syncTransformFields(); syncParameters(); updateBounds(); } return; }
      endPointerInteraction(); commitEdit(); const oldSelection = selected?.id;
      transform.detach(); selected = null; box.visible = false; gizmo.visible = false;
      context = { mode: nextContext.mode || 'scene', layout: nextContext.layout || 'default' }; contextId = nextId;
      records = nextRecords; descriptors = getDescriptors();
      const factoryTransforms = Object.fromEntries(records.filter(r => r.editable !== false).map(r => [r.id, objectSnapshot(r.object)]));
      baselines.set(contextId, { version: 1, transforms: factoryTransforms, parameters: {} });
      for (const d of descriptors) {
        if (!defaults.has(d.id)) defaults.set(d.id, d.defaultValue ?? d.get());
        baselines.get(contextId).parameters[d.id] = d.defaultValue ?? defaults.get(d.id);
      }
      const inMemory = working.get(contextId), data = inMemory?.data || readSaved(contextId);
      // Parameters are global controls in most scenes; restore this view's defaults
      // before its saved settings so another mode's lighting does not leak here.
      for (const d of descriptors) setParameter(d, baselines.get(contextId).parameters[d.id]);
      applySnapshot(data); dirty = !!inMemory?.dirty; undoStack = []; redoStack = [];
      rebuildObjectOptions(); rebuildParameters(); select(data?.selectionId || oldSelection, false); syncAll(); updateStatus();
      q('.dev-editor-context').textContent = context.mode.replaceAll('_', ' ') + ' / ' + context.layout;
      notify('restore');
    } finally { refreshing = false; }
  }
  function save() {
    commitEdit(); const data = snapshot();
    try { localStorage.setItem(localKey(contextId), JSON.stringify(data)); dirty = false; retainWorking(); updateStatus('Saved in this browser.'); return true; }
    catch { updateStatus('Browser storage is unavailable.'); return false; }
  }
  function reset() {
    commitEdit(); const baseline = baselines.get(contextId); if (!baseline) return;
    try { localStorage.removeItem(localKey(contextId)); } catch {}
    working.delete(contextId); applySnapshot(baseline); dirty = false; undoStack = []; redoStack = [];
    rebuildObjectOptions(); select(selected?.id, false); syncAll(); updateStatus('This view is reset.'); notify('reset');
  }
  function frameSelection() {
    if (!selected) return;
    updateBounds(); if (box.box.isEmpty()) return;
    const sphere = box.box.getBoundingSphere(new THREE.Sphere()), offset = camera.position.clone().sub(controls.target);
    const hint = Number(selected.object.userData.radius);
    if (hint > 0 && Number.isFinite(hint)) {
      const scale = selected.object.getWorldScale(new THREE.Vector3());
      sphere.radius = hint * Math.max(Math.abs(scale.x), Math.abs(scale.y), Math.abs(scale.z));
      selected.object.getWorldPosition(sphere.center);
    }
    if (offset.lengthSq() < .000001) offset.set(0, 1, 1);
    controls.target.copy(sphere.center);
    if (camera.isOrthographicCamera) {
      camera.position.copy(sphere.center).add(offset);
      camera.zoom = Math.max(controls.minZoom || .1, Math.min(controls.maxZoom || 20,
        Math.min(camera.right - camera.left, camera.top - camera.bottom) / Math.max(.01, sphere.radius * 2.7)));
    } else camera.position.copy(sphere.center).add(offset.normalize().multiplyScalar(sphere.radius * 1.3 / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2))));
    camera.updateProjectionMatrix(); controls.update(); notify('camera');
  }
  function endPointerInteraction() {
    const pointer = pointerStart; pointerStart = null;
    // Finish both controls while the pointer is still active. Disabling a
    // TransformControls mid-drag otherwise skips its native pointer-up cleanup
    // and can leave OrbitControls' wheel interaction in its old drag state.
    if (pointer && canvas.hasPointerCapture(pointer.id)) {
      canvas.dispatchEvent(new PointerEvent('pointerup', { pointerId: pointer.id,
        pointerType: pointer.type || 'mouse', button: 0, clientX: pointer.x, clientY: pointer.y, bubbles: true }));
      if (canvas.hasPointerCapture(pointer.id)) canvas.releasePointerCapture(pointer.id);
    }
    if (transform.dragging) transform.pointerUp({ button: 0 });
    if (controlsBeforeDrag !== null) { controls.enabled = controlsBeforeDrag; controlsBeforeDrag = null; }
  }
  function setEnabled(value) {
    const next = !!value; if (next === enabled || disposed) return;
    if (!next) endPointerInteraction();
    commitEdit(); enabled = next; panel.hidden = !enabled;
    if (enabled) transform.connect(canvas);
    else { transform.disconnect(); canvas.style.touchAction = canvasTouchAction; }
    document.body.classList.toggle('dev-editor-active', enabled);
    if (toggleButton) { toggleButton.setAttribute('aria-pressed', String(enabled)); toggleButton.classList.toggle('active', enabled); }
    onEnabled(enabled); refresh(); transform.enabled = enabled;
    if (enabled && selected?.editable !== false && selected) transform.attach(selected.object); else transform.detach();
    gizmo.visible = gizmoHideDepth === 0 && enabled && !!selected && selected.editable !== false; updateBounds(); notify('enabled');
  }
  function withGizmoHidden(fn) {
    const state = [gizmo.visible, box.visible]; gizmoHideDepth++; gizmo.visible = false; box.visible = false;
    const restore = () => { gizmoHideDepth--; gizmo.visible = gizmoHideDepth === 0 && enabled && state[0]; box.visible = gizmoHideDepth === 0 && enabled && state[1]; notify('export-end'); };
    try { const result = fn(); if (result && typeof result.then === 'function') return Promise.resolve(result).finally(restore); restore(); return result; }
    catch (error) { restore(); throw error; }
  }
  function onTransformChange() { if (enabled) { updateBounds(); syncTransformFields(); notify('transform', { phase: transform.dragging ? 'drag' : 'gizmo' }); } }
  function onDragging(event) {
    if (event.value) { beginEdit(); controlsBeforeDrag = controls.enabled; controls.enabled = false; }
    else { if (controlsBeforeDrag !== null) controls.enabled = controlsBeforeDrag; controlsBeforeDrag = null; commitEdit(); }
  }
  transform.addEventListener('change', onTransformChange); transform.addEventListener('dragging-changed', onDragging);
  function pickDown(event) { if (enabled && event.button === 0) pointerStart = { x: event.clientX, y: event.clientY, id: event.pointerId, type: event.pointerType, gizmo: !!transform.axis }; }
  function pickUp(event) {
    if (!enabled || !pointerStart) return;
    const start = pointerStart; pointerStart = null;
    if (start.gizmo || transform.dragging || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) return;
    const rect = canvas.getBoundingClientRect(); pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
    raycaster.setFromCamera(pointer, camera); scene.updateMatrixWorld(true);
    const map = new Map(records.map(r => [r.object, r]));
    let diskSelection=null;
    for (const hit of raycaster.intersectObjects(records.map(r => r.object), true)) {
      let visible = true; for (let parent = hit.object; parent; parent = parent.parent) if (!parent.visible) visible = false;
      if (!visible || hit.object.isSprite || hit.object.isPoints || hit.object.material?.isShadowMaterial) continue;
      if(hit.object.userData.lensedViewport){
        if(!diskSelection){
          const center=hit.object.getWorldPosition(new THREE.Vector3()),scale=hit.object.getWorldScale(new THREE.Vector3());
          let source=hit.object.parent;while(source&&!source.userData.diskSource)source=source.parent;
          if(source&&center.distanceTo(hit.point)<source.userData.diskSource.shadowRadius*3*Math.min(scale.x,scale.y)){
            for(let p=source;p;p=p.parent)if(map.has(p)){diskSelection=map.get(p);break;}
          }
        }
        continue;
      }
      for (let parent = hit.object; parent; parent = parent.parent) if (map.has(parent)) { select(map.get(parent).id); return; }
    }
    select(diskSelection?.id??null);
  }
  function onKey(event) {
    if (!enabled || event.defaultPrevented) return;
    const editable = event.target instanceof Element && event.target.closest('input,select,textarea,[contenteditable]:not([contenteditable="false"])');
    if ((event.ctrlKey || event.metaKey) && event.code === 'KeyS') { event.preventDefault(); event.stopImmediatePropagation(); save(); return; }
    if (editable) return;
    if ((event.ctrlKey || event.metaKey) && event.code === 'KeyZ') { event.preventDefault(); event.stopImmediatePropagation(); history(event.shiftKey ? 1 : -1); return; }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const actions = { KeyW: () => setTool('translate'), KeyE: () => setTool('rotate'), KeyR: () => setTool('scale'), KeyQ: () => { space = space === 'world' ? 'local' : 'world'; syncTool(); notify('space'); }, KeyF: frameSelection, Escape: () => { if (transform.dragging) transform.reset(); else select(null); } };
    if (actions[event.code]) { event.preventDefault(); event.stopImmediatePropagation(); actions[event.code](); }
    else if (event.code === 'Space' || event.code.startsWith('Arrow')) { event.preventDefault(); event.stopImmediatePropagation(); }
    if (event.key === 'Shift' && !snap) { transform.setTranslationSnap(.1); transform.setRotationSnap(Math.PI / 12); transform.setScaleSnap(.1); }
  }
  function onKeyUp(event) { if (event.key === 'Shift') syncTool(); }
  const toggle = () => setEnabled(!enabled);
  objectSelect.addEventListener('change', () => select(objectSelect.value));
  for (const button of panel.querySelectorAll('[data-tool]')) button.addEventListener('click', () => setTool(button.dataset.tool));
  q('[data-action="close"]').onclick = () => setEnabled(false);
  q('[data-action="space"]').onclick = () => { space = space === 'world' ? 'local' : 'world'; syncTool(); retainWorking(); notify('space'); };
  q('[data-action="snap"]').onchange = event => { snap = event.target.checked; syncTool(); retainWorking(); notify('snap'); };
  q('[data-action="frame"]').onclick = frameSelection; q('[data-action="save"]').onclick = save; q('[data-action="reset"]').onclick = reset;
  q('[data-action="undo"]').onclick = () => history(-1); q('[data-action="redo"]').onclick = () => history(1);
  toggleButton?.addEventListener('click', toggle);
  canvas.addEventListener('pointerdown', pickDown, true); canvas.addEventListener('pointerup', pickUp);
  window.addEventListener('keydown', onKey, true); window.addEventListener('keyup', onKeyUp, true);
  const poll = window.setInterval(() => { if (enabled && !transform.dragging) refresh(); }, 300);
  refresh(); syncAll();
  function dispose() {
    if (disposed) return; if (enabled) setEnabled(false); disposed = true; clearInterval(poll);
    toggleButton?.removeEventListener('click', toggle); canvas.removeEventListener('pointerdown', pickDown, true); canvas.removeEventListener('pointerup', pickUp);
    window.removeEventListener('keydown', onKey, true); window.removeEventListener('keyup', onKeyUp, true);
    transform.removeEventListener('change', onTransformChange); transform.removeEventListener('dragging-changed', onDragging);
    transform.dispose(); canvas.style.touchAction = canvasTouchAction; scene.remove(gizmo, box); box.geometry.dispose(); box.material.dispose(); panel.remove();
  }
  function setCamera(next) { camera = next; transform.camera = next; }
  return { setCamera, setEnabled, toggle, refresh, prepare: refresh, save, reset, select, setTool, frameSelection, withGizmoHidden, dispose,
    get enabled() { return enabled; }, get selected() { return selected?.object || null; },
    getState: () => ({ enabled, context: context ? { ...context } : null, selectedId: selected?.id || null, tool, space, snap, dirty, objectCount: records.length }) };
}
