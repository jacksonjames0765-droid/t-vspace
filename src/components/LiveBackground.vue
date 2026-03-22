<template>
  <div class="gltf-viewer" ref="container">
    <canvas ref="canvas"></canvas>

  </div>
</template>

<script setup>
import { ref, reactive, onMounted, onBeforeUnmount } from 'vue';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';

const props = defineProps({
  src: { type: String, required: true },

  // default camera transform: can supply either `lookAt` or a full quaternion rotation.
  defaultCamera: {
    type: Object,
    default: () => ({ position: [0, 2, 6], lookAt: [0, 1, 0] })
  },

  // optionally override both position and rotation explicitly
  cameraPose: {
    type: Object,
    default: () => null,
    // expected shape: { position: [x,y,z], quaternion: [x,y,z,w] }
    // when provided it takes precedence over defaultCamera
  },

  annotationNameMatch: { type: String, default: 'annotation|annot|marker|locator' },
  autoStartAtAnnotation: { type: Boolean, default: true },
  cameraFov: { type: Number, default: 50 },
  cameraNear: { type: Number, default: 0.1 },
  cameraFar: { type: Number, default: 1000 },
  useDraco: { type: Boolean, default: false },
  dracoPath: { type: String, default: '/draco/' },

  // movement speed for keyboard navigation
  moveSpeed: { type: Number, default: 0.05 },

  // optional camera bounds: { min: [x,y,z], max: [x,y,z] }
  bounds: { type: Object, default: () => null }
});

const container = ref(null);
const canvas = ref(null);

const loading = ref(true);
const error = ref(null);

const state = reactive({
  renderer: null,
  scene: null,
  camera: null,
  controls: null,
  model: null,
  mixer: null,
  actions: [],
  clips: [],
  annotations: [],
  rafId: null,
  clock: null,
  camAnimId: null,
  sky: null,
  pmrem: null
});

// keyboard movement state
const keyState = {
  forward: false,
  backward: false,
  left: false,
  right: false
};

// mouse pan / rotation state
const mouseState = {
  dragging: false,
  lastX: 0,
  lastY: 0,
  initialized: false
};

// rotation velocity for smoothing
const rotationVelocity = new THREE.Vector2(0, 0);
let lastMouseDelta = new THREE.Vector2(0, 0);
let isMouseInside = false;

// movement state
const moveIntent = new THREE.Vector3(0, 0, 0);
const movementVelocity = new THREE.Vector3(0, 0, 0);
// scratch vectors to avoid allocations each frame
const _velWorld = new THREE.Vector3();
// rotation scratch objects
const _localUp = new THREE.Vector3();
const _yawQuat = new THREE.Quaternion();
const _right = new THREE.Vector3();
const _pitchQuat = new THREE.Quaternion();
const _forward = new THREE.Vector3();
// remember initial camera pose for bounds-reset
const initialCameraPose = {
  position: new THREE.Vector3(),
  quaternion: new THREE.Quaternion()
};

// spring state for smooth return when bounds are exceeded
const springState = {
  active: false,
  targetPos: new THREE.Vector3(),
  targetQuat: new THREE.Quaternion(),
  posVel: new THREE.Vector3()
};
// quaternion to flip 180deg around world up (y axis)
const _flipQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0), Math.PI);
const SPRING_STIFFNESS = 10.0;
const SPRING_DAMPING = 4.0;
function updateSpring(dt) {
  const cam = state.camera;
  if (!springState.active || !cam) return false;

  // position spring physics
  const diff = springState.targetPos.clone().sub(cam.position);
  const accel = diff.multiplyScalar(SPRING_STIFFNESS);
  springState.posVel.add(accel.multiplyScalar(dt));
  springState.posVel.multiplyScalar(Math.exp(-SPRING_DAMPING * dt));
  cam.position.add(springState.posVel.clone().multiplyScalar(dt));
  
  // quaternion spring via slerp
  cam.quaternion.slerp(springState.targetQuat, 1 - Math.exp(-SPRING_STIFFNESS * dt));

  // Get current distance to target so OrbitControls doesn't mess up your zoom
  const dist = cam.position.distanceTo(state.controls.target) || 10;

  // Sync OrbitControls continuously while springing
  const tmpFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
  state.controls.target.copy(cam.position).add(tmpFwd.multiplyScalar(dist));
  state.controls.update();

  // check termination
  if (cam.position.distanceTo(springState.targetPos) < 0.001 &&
      cam.quaternion.angleTo(springState.targetQuat) < 0.001) {
    springState.active = false;
    
    // Force final exact position and rotation
    cam.position.copy(springState.targetPos);
    cam.quaternion.copy(springState.targetQuat);
    
    // Derive final control target strictly from the finished quaternion
    const finalFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(springState.targetQuat);
    state.controls.target.copy(cam.position).add(finalFwd.multiplyScalar(dist));
    state.controls.update();
    
    return false;
  }
  return true;
}

function onMouseDown(e) {
  if (e.button === 0) {
    mouseState.dragging = true;
    mouseState.lastX = e.clientX;
    mouseState.lastY = e.clientY;
    mouseState.initialized = true;
    // request pointer lock so movements continue outside window
    const canvasEl = state.renderer?.domElement;
    if (canvasEl && canvasEl.requestPointerLock) {
      canvasEl.requestPointerLock();
    }
  }
}

function onMouseUp(e) {
  if (e.button === 0) {
    mouseState.dragging = false;
    if (document.exitPointerLock) document.exitPointerLock();
  }
}

function onMouseMove(e) {
  if (!state.camera || !state.controls) return;
  const dx = e.movementX !== undefined ? e.movementX : e.clientX - mouseState.lastX;
  const dy = e.movementY !== undefined ? e.movementY : e.clientY - mouseState.lastY;
  mouseState.lastX = e.clientX;
  mouseState.lastY = e.clientY;

  // accumulate velocity only while dragging
  if (mouseState.dragging) {
    rotationVelocity.x += dx;
    rotationVelocity.y += dy;
    lastMouseDelta.set(dx, dy);
  }
}

function onKeyDown(e) {
  switch (e.code) {
    case 'KeyW':
    case 'ArrowUp':
      keyState.forward = true;
      break;
    case 'KeyS':
    case 'ArrowDown':
      keyState.backward = true;
      break;
    case 'KeyA':
    case 'ArrowLeft':
      keyState.left = true;
      break;
    case 'KeyD':
    case 'ArrowRight':
      keyState.right = true;
      break;
  }
}

function onKeyUp(e) {
  switch (e.code) {
    case 'KeyW':
    case 'ArrowUp':
      keyState.forward = false;
      break;
    case 'KeyS':
    case 'ArrowDown':
      keyState.backward = false;
      break;
    case 'KeyA':
    case 'ArrowLeft':
      keyState.left = false;
      break;
    case 'KeyD':
    case 'ArrowRight':
      keyState.right = false;
      break;
  }
}


const annotations = ref([]);
const activeIndex = ref(-1);
const clips = ref([]);
const activeClipIndex = ref(0);
const isPlaying = ref(true);
const skyPreset = ref('blue');

/* ---------- Helpers ---------- */

// clamp a vector3 to the user-specified bounds box, if provided
function enforceBounds(vec) {
  const b = props.bounds;
  if (!b) return;
  const min = b.min;
  const max = b.max;
  if (min) {
    if (min[0] !== undefined) vec.x = Math.max(vec.x, min[0]);
    if (min[1] !== undefined) vec.y = Math.max(vec.y, min[1]);
    if (min[2] !== undefined) vec.z = Math.max(vec.z, min[2]);
  }
  if (max) {
    if (max[0] !== undefined) vec.x = Math.min(vec.x, max[0]);
    if (max[1] !== undefined) vec.y = Math.min(vec.y, max[1]);
    if (max[2] !== undefined) vec.z = Math.min(vec.z, max[2]);
  }
}

function isOutsideBounds(vec) {
  const b = props.bounds;
  if (!b) return false;
  const min = b.min;
  const max = b.max;
  if (min) {
    if (min[0] !== undefined && vec.x < min[0]) return true;
    if (min[1] !== undefined && vec.y < min[1]) return true;
    if (min[2] !== undefined && vec.z < min[2]) return true;
  }
  if (max) {
    if (max[0] !== undefined && vec.x > max[0]) return true;
    if (max[1] !== undefined && vec.y > max[1]) return true;
    if (max[2] !== undefined && vec.z > max[2]) return true;
  }
  return false;
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function animateCameraTo(targetPos, targetQuat, duration = 1200, onComplete) {
  const cam = state.camera;
  const controls = state.controls;
  if (!cam) return;

  const startPos = cam.position.clone();
  const startQuat = cam.quaternion.clone();
  const endPos = targetPos.clone();
  const endQuat = targetQuat.clone();
  const startTime = performance.now();

  if (state.camAnimId) cancelAnimationFrame(state.camAnimId);

  function step(now) {
    const elapsed = now - startTime;
    const t = Math.min(1, elapsed / duration);
    const eased = easeInOutCubic(t);

    cam.position.lerpVectors(startPos, endPos, eased);
    THREE.Quaternion.slerp(startQuat, endQuat, cam.quaternion, eased);

    if (controls) controls.update();

    if (t < 1) {
      state.camAnimId = requestAnimationFrame(step);
    } else {
      if (onComplete) onComplete();
    }
  }

  state.camAnimId = requestAnimationFrame(step);
}

/* Robust annotation extraction:
   - name matches regex
   - userData.annotation or userData.type === 'annotation'
   - extras are mapped to userData by GLTFLoader, so covered
*/
function extractAnnotations(root) {
  const list = [];
  const nameRegex = new RegExp(props.annotationNameMatch, 'i');

  root.traverse((node) => {
    if (!node.isObject3D) return;
    const hasUserAnnotation = node.userData && (node.userData.annotation || node.userData.type === 'annotation' || node.userData.label);
    const nameMatches = node.name && nameRegex.test(node.name);
    if (hasUserAnnotation || nameMatches) {
      const worldPos = new THREE.Vector3();
      const worldQuat = new THREE.Quaternion();
      node.getWorldPosition(worldPos);
      node.getWorldQuaternion(worldQuat);
      list.push({
        id: node.uuid,
        name: node.name || '',
        label: node.userData && (node.userData.label || node.userData.annotation) || node.name || '',
        node,
        position: worldPos,
        quaternion: worldQuat
      });
    }
  });

  // sort by name for deterministic order if desired
  list.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  return list;
}

/* Move camera to annotation index */
function goToAnnotation(index, opts = { duration: 1200 }) {
  if (!state.camera || !state.controls) return;
  const ann = state.annotations[index];
  if (!ann) return;

  activeIndex.value = index;

  const targetPos = ann.position.clone();
  const targetQuat = ann.quaternion.clone();

  const identity = new THREE.Quaternion();
  if (targetQuat.equals(identity)) {
    const offset = new THREE.Vector3(0, 0, 1.8);
    offset.applyQuaternion(ann.quaternion);
    const camPos = ann.position.clone().add(offset);
    const lookAtMatrix = new THREE.Matrix4();
    lookAtMatrix.lookAt(camPos, ann.position, new THREE.Vector3(0, 1, 0));
    const lookQuat = new THREE.Quaternion().setFromRotationMatrix(lookAtMatrix);

    animateCameraTo(camPos, lookQuat, opts.duration, () => {
      state.controls.target.copy(ann.position);
      state.controls.update();
    });
  } else {
    animateCameraTo(targetPos, targetQuat, opts.duration, () => {
      state.controls.target.copy(ann.position);
      state.controls.update();
    });
  }
}

/* ---------- Animation helpers ---------- */

function playClip(index = 0) {
  if (!state.mixer || !state.clips.length) return;
  state.actions.forEach(a => a.stop());
  state.actions.length = 0;

  const clip = state.clips[index];
  if (!clip) return;

  const action = state.mixer.clipAction(clip);
  action.reset();
  action.play();
  state.actions.push(action);

  activeClipIndex.value = index;
  isPlaying.value = true;
}

function playAllClips() {
  if (!state.mixer || !state.clips.length) return;
  state.actions.forEach(a => a.stop());
  state.actions.length = 0;

  state.clips.forEach((clip) => {
    const action = state.mixer.clipAction(clip);
    action.reset();
    action.play();
    state.actions.push(action);
  });
  isPlaying.value = true;
}

function togglePlay() {
  if (!state.mixer) return;
  if (isPlaying.value) {
    state.mixer.timeScale = 0;
    isPlaying.value = false;
  } else {
    state.mixer.timeScale = 1;
    isPlaying.value = true;
  }
}

/* ---------- Sky helpers ---------- */

function applySky(preset = 'blue') {
  // remove previous sky object if any
  if (state.sky) {
    try { state.scene.remove(state.sky); } catch (e) {}
    state.sky = null;
  }
  if (state.pmrem) {
    try { state.pmrem.dispose(); } catch (e) {}
    state.pmrem = null;
  }

  const renderer = state.renderer;
  if (!renderer) return;

  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileEquirectangularShader();

  if (preset === 'none') {
    state.scene.background = new THREE.Color(0x000000);
    state.scene.environment = null;
    return;
  }

  // Use Sky object for natural sky
  const sky = new Sky();
  sky.scale.setScalar(450000);
  state.scene.add(sky);
  state.sky = sky;

  const uniforms = sky.material.uniforms;

  if (preset === 'blue') {
    uniforms['turbidity'].value = 2;
    uniforms['rayleigh'].value = 2;
    uniforms['mieCoefficient'].value = 0.005;
    uniforms['mieDirectionalG'].value = 0.8;
    // sun position: elevation, azimuth
    const sun = new THREE.Vector3();
    const phi = THREE.MathUtils.degToRad(90 - 45); // elevation
    const theta = THREE.MathUtils.degToRad(180); // azimuth
    sun.setFromSphericalCoords(1, phi, theta);
    uniforms['sunPosition'].value.copy(sun);
  } else if (preset === 'sunset') {
    uniforms['turbidity'].value = 10;
    uniforms['rayleigh'].value = 1;
    uniforms['mieCoefficient'].value = 0.02;
    uniforms['mieDirectionalG'].value = 0.8;
    const sun = new THREE.Vector3();
    const phi = THREE.MathUtils.degToRad(90 - 10);
    const theta = THREE.MathUtils.degToRad(200);
    sun.setFromSphericalCoords(1, phi, theta);
    uniforms['sunPosition'].value.copy(sun);
  } else if (preset === 'neutral') {
    uniforms['turbidity'].value = 4;
    uniforms['rayleigh'].value = 1.5;
    uniforms['mieCoefficient'].value = 0.01;
    uniforms['mieDirectionalG'].value = 0.7;
    const sun = new THREE.Vector3();
    const phi = THREE.MathUtils.degToRad(90 - 60);
    const theta = THREE.MathUtils.degToRad(180);
    sun.setFromSphericalCoords(1, phi, theta);
    uniforms['sunPosition'].value.copy(sun);
  }

  // generate environment map from sky
  state.pmrem = pmremGenerator.fromScene(sky);
  state.scene.background = state.pmrem.texture;
  state.scene.environment = state.pmrem.texture;
}

/* ---------- Initialization ---------- */

async function init() {
  const width = window.innerWidth;
  const height = window.innerHeight;

  const renderer = new THREE.WebGLRenderer({ canvas: canvas.value, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(width, height, false);
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(props.cameraFov, width / height, props.cameraNear, props.cameraFar);

  // helper to apply whichever transform prop is provided
  function applyCameraTransform(cam) {
    if (props.cameraPose && props.cameraPose.position) {
      cam.position.fromArray(props.cameraPose.position);
      if (props.cameraPose.quaternion) {
        cam.quaternion.fromArray(props.cameraPose.quaternion);
      }
    } else {
      cam.position.fromArray(props.defaultCamera.position);
      if (props.cameraPose && props.cameraPose.rotation) {
        // legacy: euler rotation
        cam.rotation.fromArray(props.cameraPose.rotation);
      } else if (props.defaultCamera.lookAt) {
        cam.lookAt(new THREE.Vector3().fromArray(props.defaultCamera.lookAt));
      }
    }
  }
  applyCameraTransform(camera);
  // remember pose for resets
  initialCameraPose.position.copy(camera.position);
  initialCameraPose.quaternion.copy(camera.quaternion);
  // make sure initial position respects any bounds
  enforceBounds(camera.position);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;

  // lights
  const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 0.8);
  scene.add(hemi);
  const dir = new THREE.DirectionalLight(0xffffff, 0.6);
  dir.position.set(5, 10, 7.5);
  scene.add(dir);

  state.renderer = renderer;
  state.scene = scene;
  state.camera = camera;
  state.controls = controls;
  state.clock = new THREE.Clock();

  // apply default sky
  applySky(skyPreset.value);

  // loader
  const loader = new GLTFLoader();
  if (props.useDraco) {
    const draco = new DRACOLoader();
    draco.setDecoderPath(props.dracoPath);
    loader.setDRACOLoader(draco);
  }

  loading.value = true;
  error.value = null;

  loader.load(
    props.src,
    (gltf) => {
      try {
        const model = gltf.scene || gltf.scenes[0];
        if (!model) {
          error.value = 'No scene found in GLTF';
          loading.value = false;
          return;
        }

        // add model
        scene.add(model);
        state.model = model;
        // (collision meshes removed – movement no longer raycasts)

        // animations
        if (gltf.animations && gltf.animations.length) {
          state.mixer = new THREE.AnimationMixer(model);
          state.clips = gltf.animations.slice();
          clips.value = state.clips;
          if (state.clips.length === 1) {
            playClip(0);
          } else {
            playAllClips();
          }
        } else {
          state.mixer = null;
          state.clips = [];
          clips.value = [];
        }

        // annotations (run after model added so world transforms are correct)
        const found = extractAnnotations(model);
        state.annotations = found;
        annotations.value = found;

        // if annotations exist and autoStartAtAnnotation, go to first
        if (found.length && props.autoStartAtAnnotation) {
          setTimeout(() => goToAnnotation(0, { duration: 900 }), 120);
        } else {
          const box = new THREE.Box3().setFromObject(model);
          const center = new THREE.Vector3();
          box.getCenter(center);
          controls.target.copy(center);
          controls.update();
        }

        loading.value = false;
      } catch (e) {
        console.error('Error processing gltf', e);
        error.value = 'Error processing model';
        loading.value = false;
      }
    },
    undefined,
    (err) => {
      console.error('GLTF load error', err);
      error.value = 'Failed to load model';
      loading.value = false;
    }
  );

  // Resize handling
  function onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }
  window.addEventListener('resize', onResize);

  // keyboard listeners
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  // mouse pan/rotation listeners (use renderer dom element to avoid interfering with other UI)
  const canvasEl = renderer.domElement;
  canvasEl.addEventListener('mousedown', onMouseDown);
  canvasEl.addEventListener('mouseenter', () => { isMouseInside = true; });
  canvasEl.addEventListener('mouseleave', () => { isMouseInside = false; });
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('mousemove', onMouseMove);
  // pointer lock change (unlock on exit)
  function onPointerLockChange() {
    if (document.pointerLockElement !== canvasEl) {
      mouseState.dragging = false;
    }
  }
  document.addEventListener('pointerlockchange', onPointerLockChange);

  // Render loop
  function renderLoop() {
    state.rafId = requestAnimationFrame(renderLoop);

    const delta = state.clock.getDelta();

    if (state.mixer && isPlaying.value) {
      state.mixer.update(delta);
    }

    // if a spring return is active, update it and skip normal movement/rotation
    if (updateSpring(delta)) {
      renderer.render(scene, state.camera);
      return;
    }


    // apply rotation velocity smoothing
    if (rotationVelocity.lengthSq() > 0.000001) {
      const rotationSpeed = 0.0005; // base speed for velocity
      const cam = state.camera;

      const yaw = -rotationVelocity.x * rotationSpeed;
      const pitch = -rotationVelocity.y * rotationSpeed;
      rotationVelocity.multiplyScalar(0.94); // decay

      // yaw local up
      _localUp.copy(cam.up).normalize();
      _yawQuat.setFromAxisAngle(_localUp, yaw);
      cam.quaternion.premultiply(_yawQuat);
      // pitch local right
      _right.set(1, 0, 0).applyQuaternion(cam.quaternion).normalize();
      _pitchQuat.setFromAxisAngle(_right, pitch);
      cam.quaternion.premultiply(_pitchQuat);

      _forward.set(0, 0, -1).applyQuaternion(cam.quaternion);
      state.controls.target.copy(cam.position).add(_forward);
    }

    // handle camera movement based on key state with smoothing
    moveIntent.set(0, 0, 0);
    if (keyState.forward) moveIntent.z -= 1;
    if (keyState.backward) moveIntent.z += 1;
    if (keyState.left) moveIntent.x -= 1;
    if (keyState.right) moveIntent.x += 1;
    if (moveIntent.lengthSq() > 0) moveIntent.normalize().multiplyScalar(props.moveSpeed);

    // smooth velocity towards intent
    movementVelocity.lerp(moveIntent, 0.12);
    if (movementVelocity.lengthSq() > 0.000001) {
      // transform velocity to world direction using camera orientation
      const velWorld = _velWorld.copy(movementVelocity).applyQuaternion(camera.quaternion);
      camera.position.add(velWorld);
      // if out of bounds, start spring return to initial pose
      if (isOutsideBounds(camera.position)) {
        // cancel ongoing movement and fire spring
        movementVelocity.set(0,0,0);
        moveIntent.set(0,0,0);
        springState.active = true;
        springState.targetPos.copy(initialCameraPose.position);
        
        // flip orientation 180 degrees from default
        springState.targetQuat.copy(initialCameraPose.quaternion).multiply(_flipQuat);
        springState.posVel.set(0,0,0);
      } else {
        enforceBounds(camera.position);
        // if target is following forward movement, keep it relative to cam
        controls.target.add(velWorld);
        controls.update();
      }
    }

    controls.update();
    renderer.render(scene, camera);
  }
  renderLoop();

  // cleanup on unmount
  onBeforeUnmount(() => {
    if (state.rafId) cancelAnimationFrame(state.rafId);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    renderer.domElement.removeEventListener('mousedown', onMouseDown);
    window.removeEventListener('mouseup', onMouseUp);
    window.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('pointerlockchange', onPointerLockChange);
      state.actions.forEach(a => { try { a.stop(); } catch (e) {} });
      state.actions.length = 0;
      try { state.mixer.uncacheRoot(state.model); } catch (e) {}
      state.mixer = null;

    if (state.model) {
      state.model.traverse((n) => {
        if (n.isMesh) {
          if (n.geometry) n.geometry.dispose();
          if (n.material) {
            if (Array.isArray(n.material)) {
              n.material.forEach(m => { if (m.map) m.map.dispose(); m.dispose(); });
            } else {
              if (n.material.map) n.material.map.dispose();
              n.material.dispose();
            }
          }
        }
      });
    }

    // dispose sky and pmrem
    if (state.sky) {
      try { state.scene.remove(state.sky); } catch (e) {}
      state.sky = null;
    }
    if (state.pmrem) {
      try { state.pmrem.dispose(); } catch (e) {}
      state.pmrem = null;
    }
  });
  // end init
}

/* ---------- Lifecycle ---------- */
onMounted(() => {
  if (!container.value) return;
  init().catch(err => {
    console.error(err);
    error.value = 'Initialization error';
    loading.value = false;
  });
});

/* Expose small API to template */
function applySkyPreset(p) { skyPreset.value = p; applySky(p); }
</script>

<style scoped>
.gltf-viewer {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  margin: 0;
  padding: 0;
  background: #87ceeb; /* fallback sky-blue */
  overflow: hidden;
  z-index: 0;
}
canvas { width: 100%; height: 100%; display: block; }

/* Sky selector */
.sky-ui {
  position: absolute;
  left: 12px;
  top: 12px;
  z-index: 60;
  display: flex;
  gap: 8px;
  align-items: center;
}
.sky-ui select { padding: 6px; border-radius: 6px; }

/* annotation UI */
.annotation-ui {
  position: absolute;
  right: 12px;
  top: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  z-index: 60;
}
.annotation-ui button {
  background: rgba(255,255,255,0.06);
  color: #fff;
  border: 1px solid rgba(255,255,255,0.08);
  padding: 8px 12px;
  border-radius: 999px;
  cursor: pointer;
  font-size: 13px;
}
.annotation-ui button.active {
  background: linear-gradient(90deg, rgba(255,255,255,0.12), rgba(255,255,255,0.06));
  box-shadow: 0 6px 18px rgba(0,0,0,0.45);
}

/* animation UI */
.anim-ui {
  position: absolute;
  left: 12px;
  bottom: 12px;
  z-index: 60;
  display: flex;
  gap: 8px;
  align-items: center;
}
.anim-ui .controls { display:flex; gap:8px; align-items:center; }
.anim-ui button { background: rgba(255,255,255,0.06); color:#fff; border:1px solid rgba(255,255,255,0.08); padding:6px 10px; border-radius:8px; cursor:pointer; }
.anim-ui select { background: rgba(0,0,0,0.4); color:#fff; border:1px solid rgba(255,255,255,0.06); padding:6px; border-radius:6px; }

/* status */
.status {
  position: absolute;
  left: 12px;
  bottom: 12px;
  color: #fff;
  background: rgba(0,0,0,0.45);
  padding: 8px 10px;
  border-radius: 8px;
  font-size: 13px;
  z-index: 60;
}
.status.error { background: rgba(180,40,40,0.9); }
</style>
