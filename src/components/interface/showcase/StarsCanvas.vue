<template>
  <div class="stars-wrapper" :class="{ 'is-hidden': !isVisible }">
    <canvas ref="canvasRef"></canvas>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, type Ref } from 'vue';
import * as THREE from 'three';
import gsap from 'gsap';

const canvasRef: Ref<HTMLCanvasElement | null> = ref(null);
const isVisible = ref(false);
const isTouring = ref(false);

// Three.js core variables
let renderer: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene | null = null;
let camera: THREE.PerspectiveCamera | null = null;
let points: THREE.Points | null = null;
let cameraLight: THREE.PointLight | null = null;
let animationFrameId: number | null = null;

// Texture for the luminous star particles
let starTexture: THREE.CanvasTexture | null = null;

// Background playback interval
let backgroundInterval: number | null = null;

type ActiveImageEntry = { mesh: THREE.Mesh; baseY: number; randomOffset: number };
let activeImageMeshes: ActiveImageEntry[] = [];

// Track constellation particle systems
let constellations: THREE.Points[] = [];

// --- API ---
const toggle = () => {
  isVisible.value = !isVisible.value;
};

type TourOptions = { images?: string[]; nodeDuration?: number; transitionDuration?: number };

// --- Shaders for Rounded Corners ---
const roundedRectVertexShader = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const roundedRectFragmentShader = `
  uniform sampler2D uTexture;
  uniform float uOpacity;
  uniform float uAspect;
  uniform float uRadius;

  varying vec2 vUv;

  void main() {
    vec4 texColor = texture2D(uTexture, vUv);
    
    // Calculate distance from edges for rounded corners
    float rY = uRadius;
    float rX = rY / uAspect;

    vec2 uv = vUv;
    
    // Top Right
    if (uv.x > 1.0 - rX && uv.y > 1.0 - rY) {
      vec2 corner = vec2(1.0 - rX, 1.0 - rY);
      vec2 dist = (uv - corner) / vec2(rX, rY);
      if (length(dist) > 1.0) discard;
    }
    // Top Left
    else if (uv.x < rX && uv.y > 1.0 - rY) {
      vec2 corner = vec2(rX, 1.0 - rY);
      vec2 dist = (uv - corner) / vec2(rX, rY);
      if (length(dist) > 1.0) discard;
    }
    // Bottom Right
    else if (uv.x > 1.0 - rX && uv.y < rY) {
      vec2 corner = vec2(1.0 - rX, rY);
      vec2 dist = (uv - corner) / vec2(rX, rY);
      if (length(dist) > 1.0) discard;
    }
    // Bottom Left
    else if (uv.x < rX && uv.y < rY) {
      vec2 corner = vec2(rX, rY);
      vec2 dist = (uv - corner) / vec2(rX, rY);
      if (length(dist) > 1.0) discard;
    }

    vec3 finalColor = pow(texColor.rgb, vec3(1.0 / 2.2));
    gl_FragColor = vec4(finalColor, texColor.a * uOpacity);
  }
`;

const startImageTour = async (options: TourOptions = {}) => {
  const { images = [], nodeDuration = 2, transitionDuration = 2 } = options;
  if (!images.length || isTouring.value || !scene || !camera) return;

  isTouring.value = true;
  const textureLoader = new THREE.TextureLoader();
  const loadedMeshes: THREE.Mesh[] = [];

  // Create image meshes
  for (const url of images) {
    const geometry = new THREE.PlaneGeometry(0.3, 0.3);
    
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTexture: { value: null },
        uOpacity: { value: 0 },
        uAspect: { value: 1.0 },
        uRadius: { value: 0.15 }
      },
      vertexShader: roundedRectVertexShader,
      fragmentShader: roundedRectFragmentShader,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false
    });

    const mesh = new THREE.Mesh(geometry, material);

    const radius = 0.8;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);

    mesh.position.set(
      radius * Math.sin(phi) * Math.cos(theta),
      radius * Math.sin(phi) * Math.sin(theta),
      radius * Math.cos(phi)
    );

    scene.add(mesh);
    loadedMeshes.push(mesh);

    activeImageMeshes.push({
      mesh,
      baseY: mesh.position.y,
      randomOffset: Math.random() * Math.PI * 2
    });

    try {
      const tex = await textureLoader.loadAsync(url);
      if (!mesh || !mesh.material) continue;
      
      tex.colorSpace = THREE.SRGBColorSpace;
      if (renderer) {
        tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      }

      const mat = mesh.material as THREE.ShaderMaterial;
      mat.uniforms.uTexture.value = tex;
      
      const aspect = tex.image.width / tex.image.height;
      mesh.scale.set(aspect, 1, 1);
      mat.uniforms.uAspect.value = aspect;
      mat.needsUpdate = true;
    } catch (err) {
      console.warn('Failed to load texture', url, err);
    }
  }

  const currentLookAt = new THREE.Vector3(0, 0, 0);

  const tl = gsap.timeline({
    onComplete: () => {
      loadedMeshes.forEach((m) => {
        scene?.remove(m);
        m.geometry.dispose();
        const mat = m.material as THREE.ShaderMaterial;
        if (mat.uniforms.uTexture.value) (mat.uniforms.uTexture.value as THREE.Texture).dispose();
        mat.dispose();
      });
      constellations.forEach((c) => {
        scene?.remove(c);
        c.geometry.dispose();
        (c.material as THREE.Material).dispose();
      });
      constellations = [];
      activeImageMeshes = [];
      isTouring.value = false;
    }
  });

  // Build sequence
  loadedMeshes.forEach((mesh, index) => {
    const targetCamPos = mesh.position.clone().multiplyScalar(0.6);
    let label = `node-${index}`;

    if (index > 0) {
      const prev = loadedMeshes[index - 1];
      tl.add(() => {
        createConstellation(prev.position.clone(), mesh.position.clone(), transitionDuration);
      }, label);
    }

    tl.to(camera!.position, { x: targetCamPos.x, y: targetCamPos.y, z: targetCamPos.z, duration: transitionDuration, ease: "power2.inOut" }, label);
    tl.to(currentLookAt, { x: mesh.position.x, y: mesh.position.y, z: mesh.position.z, duration: transitionDuration, ease: "power2.inOut", onUpdate: () => camera!.lookAt(currentLookAt) }, label);

    if (index > 0) {
      const prevMat = loadedMeshes[index - 1].material as THREE.ShaderMaterial;
      tl.to(prevMat.uniforms.uOpacity, { value: 0, duration: transitionDuration * 0.6 }, label);
    }

    label += "+=0.3";
    const currentMat = mesh.material as THREE.ShaderMaterial;
    tl.to(currentMat.uniforms.uOpacity, { value: 1, duration: transitionDuration * 0.8 }, label);
    tl.to({}, { duration: nodeDuration });
  });

  // Return to origin
  const endLabel = "end-sequence";
  tl.to(camera!.position, { x: 0, y: 0, z: 1, duration: transitionDuration, ease: "power2.inOut" }, endLabel);
  tl.to(currentLookAt, { x: 0, y: 0, z: 0, duration: transitionDuration, ease: "power2.inOut", onUpdate: () => camera!.lookAt(currentLookAt) }, endLabel);

  if (loadedMeshes.length > 0) {
    const lastMat = loadedMeshes[loadedMeshes.length - 1].material as THREE.ShaderMaterial;
    tl.to(lastMat.uniforms.uOpacity, { value: 0, duration: transitionDuration * 0.6 }, endLabel);
  }
};

defineExpose({ toggle, startImageTour });

// --- Configuration ---
const STAR_COUNT = 5000;
const RADIUS = 1.2;

const generateStarTexture = (): THREE.CanvasTexture => {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.15, 'rgba(255,255,255,0.8)');
  gradient.addColorStop(0.35, 'rgba(180,220,255,0.4)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  
  const texture = new THREE.CanvasTexture(canvas);
  return texture;
};

const initStars = () => {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
  camera.position.z = 1;

  const ambientLight = new THREE.AmbientLight(0xffffff, 0.3);
  scene.add(ambientLight);

  cameraLight = new THREE.PointLight(0xffffff, 1.5, 3);
  camera.add(cameraLight);
  scene.add(camera); 

  const canvas = canvasRef.value;
  if (!canvas) throw new Error('Canvas ref is not available during initStars.');
  
  renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
  });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  starTexture = generateStarTexture();

  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(STAR_COUNT * 3);

  for (let i = 0; i < STAR_COUNT; i++) {
    const theta = 2 * Math.PI * Math.random();
    const phi = Math.acos(2 * Math.random() - 1);
    const r = RADIUS * Math.cbrt(Math.random());

    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
    positions[i * 3 + 2] = r * Math.cos(phi);
  }

  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const material = new THREE.PointsMaterial({
    color: 0xffffff,
    size: 0.001,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });

  points = new THREE.Points(geometry, material);
  points.rotation.z = Math.PI / 4;
  scene.add(points);
};

const createConstellation = (prevPos: THREE.Vector3, nextPos: THREE.Vector3, duration = 2) => {
  if (!scene || !starTexture) return;

  const particleCount = 150;
  const positions = new Float32Array(particleCount * 3);
  const randoms = new Float32Array(particleCount);
  const offsets = new Float32Array(particleCount);

  const dir = new THREE.Vector3().subVectors(nextPos, prevPos);
  dir.normalize();

  for (let i = 0; i < particleCount; i++) {
    const t = Math.random(); 
    offsets[i] = t; 

    const pos = new THREE.Vector3().lerpVectors(prevPos, nextPos, t);

    const radialOffset = 0.02 * (Math.random() - 0.5); 
    const angle = Math.random() * Math.PI * 2;
    
    pos.x += Math.cos(angle) * radialOffset;
    pos.y += Math.sin(angle) * radialOffset;
    pos.z += (Math.random() - 0.5) * 0.02;

    positions[i * 3] = pos.x;
    positions[i * 3 + 1] = pos.y;
    positions[i * 3 + 2] = pos.z;
    
    randoms[i] = Math.random();
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aOffset', new THREE.BufferAttribute(offsets, 1));
  geometry.setAttribute('aRandom', new THREE.BufferAttribute(randoms, 1));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uTexture: { value: starTexture },
      uColor: { value: new THREE.Color(0.8, 0.9, 1.0) },
      uHeadColor: { value: new THREE.Color(1.0, 1.0, 1.0) }
    },
    vertexShader: `
      attribute float aOffset;
      attribute float aRandom;
      
      uniform float uTime;
      uniform float uProgress;
      
      varying float vAlpha;
      varying float vIsHead;
      
      void main() {
        float trailLength = 0.4;
        float headPos = uProgress;
        float dist = headPos - aOffset;
        
        vAlpha = 0.0;
        vIsHead = 0.0;
        
        if (dist > 0.0 && dist < trailLength) {
            float fade = 1.0 - (dist / trailLength);
            vAlpha = fade; 
            
            if (dist < 0.05) {
                vIsHead = 1.0;
                vAlpha = 1.0;
            }
            vAlpha *= 0.7 + 0.3 * sin(uTime * 10.0 + aRandom * 100.0);
        }
        
        vec3 pos = position;
        pos.y += sin(uTime * 2.0 + aOffset * 10.0) * 0.002;
        
        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        
        float sizeFactor = 15.0 + aRandom * 10.0;
        if(vIsHead > 0.5) sizeFactor *= 2.0;
        
        gl_PointSize = sizeFactor * (1.0 / -mvPosition.z);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform sampler2D uTexture;
      uniform vec3 uColor;
      uniform vec3 uHeadColor;
      
      varying float vAlpha;
      varying float vIsHead;
      
      void main() {
        if (vAlpha < 0.01) discard;
        vec4 texColor = texture2D(uTexture, gl_PointCoord);
        vec3 finalColor = mix(uColor, uHeadColor, vIsHead);
        gl_FragColor = vec4(finalColor, texColor.a * vAlpha);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });

  const particleSystem = new THREE.Points(geometry, material);
  (particleSystem.userData as any).createdAt = performance.now();
  
  scene.add(particleSystem);
  constellations.push(particleSystem);

  gsap.fromTo(material.uniforms.uProgress, 
    { value: 0 }, 
    { 
      value: 1.2,
      duration: duration * 1.2,
      ease: "power1.inOut",
      onComplete: () => {
        const idx = constellations.indexOf(particleSystem);
        if (idx !== -1) constellations.splice(idx, 1);
        scene?.remove(particleSystem);
        geometry.dispose();
        material.dispose();
      }
    }
  );
};

const animate = () => {
  animationFrameId = requestAnimationFrame(animate);
  const time = performance.now() * 0.001;

  if (points && isVisible.value && renderer && camera) {
    points.rotation.x -= 0.0005;
    points.rotation.y -= 0.0003;

    activeImageMeshes.forEach((item) => {
      item.mesh.position.y = item.baseY + Math.sin(time * 1.5 + item.randomOffset) * 0.03;
      item.mesh.lookAt(camera!.position);
      item.mesh.rotateZ(Math.sin(time * 0.8 + item.randomOffset) * 0.05);
    });

    constellations.forEach((ps) => {
      const mat = ps.material as THREE.ShaderMaterial;
      if (mat.uniforms && mat.uniforms.uTime) {
        mat.uniforms.uTime.value = time;
      }
    });

    renderer.render(scene!, camera!);
  }
};

const handleResize = () => {
  if (!camera || !renderer) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
};

/**
 * Handles tab visibility changes.
 * Ensures the GSAP timeline continues to update even when the tab is hidden,
 * preventing the tour from freezing.
 */
const handleVisibilityChange = () => {
  if (document.hidden) {
    // When hidden, requestAnimationFrame stops. We use setInterval to drive GSAP's ticker manually.
    backgroundInterval = window.setInterval(() => {
      gsap.ticker.tick();
    }, 16); // Approx 60fps
  } else {
    // When visible again, clear the interval and let rAF take over.
    if (backgroundInterval) {
      clearInterval(backgroundInterval);
      backgroundInterval = null;
    }
  }
};

onMounted(() => {
  initStars();
  animate();
  window.addEventListener('resize', handleResize);
  document.addEventListener('visibilitychange', handleVisibilityChange);
});

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleResize);
  document.removeEventListener('visibilitychange', handleVisibilityChange);
  
  if (backgroundInterval) clearInterval(backgroundInterval);
  if (animationFrameId !== null) cancelAnimationFrame(animationFrameId);

  if (renderer) {
    renderer.dispose();
    renderer.forceContextLoss?.();
    renderer = null;
  }

  if (scene) {
    if (points) {
      points.geometry.dispose();
      (points.material as THREE.PointsMaterial).dispose();
      points = null;
    }

    activeImageMeshes.forEach((entry) => {
      const m = entry.mesh;
      scene?.remove(m);
      m.geometry.dispose();
      (m.material as THREE.ShaderMaterial).dispose();
    });
    activeImageMeshes = [];

    constellations.forEach((c) => {
      scene?.remove(c);
      c.geometry.dispose();
      (c.material as THREE.Material).dispose();
    });
    constellations = [];

    if (cameraLight && camera) {
      camera.remove(cameraLight);
      cameraLight = null;
    }
    scene = null;
  }
  
  if (starTexture) starTexture.dispose();
});
</script>

<style scoped>
.stars-wrapper {
  position: fixed;
  top: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  z-index: 200;
  background: radial-gradient(circle at center, #ffffff13 0%, #fffd990c 100%);
  background-color: #000000;
  pointer-events: auto;
  transition: opacity 0.3s ease;
}

.is-hidden {
  opacity: 0;
  pointer-events: none;
}

canvas {
  display: block;
  filter: blur(.75px) brightness(1) contrast(1.2);
  width: 100%;
  height: 100%;
}
</style>