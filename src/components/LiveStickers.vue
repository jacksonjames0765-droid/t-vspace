<template>
  <div
    class="sticker-field"
    ref="field"
    @mousemove="onMouseMove"
    @mouseleave="onMouseLeave"
  >
    <div
      v-for="s in stickers"
      :key="s.id"
      class="sticker"
      :style="stickerStyle(s)"
      @mouseenter="onHover(s, true)"
      @mouseleave="onHover(s, false)"
    >
      <img :src="s.src" :alt="s.alt || 'sticker'" draggable="false" />
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, onMounted, onBeforeUnmount } from 'vue';

const props = defineProps({
  directory: { type: String, default: '' },
  manifestUrl: { type: String, default: '' },
  stickerPaths: { type: [Array, String], default: () => [] },
  manifestFilename: { type: String, default: 'manifest.json' },
  basePath: { type: String, default: '' },
  maxStickers: { type: Number, default: 20 },
  initialSpawn: { type: Number, default: 3 },
  spawnIntervalRange: { type: Array, default: () => [2000, 5000] },
  interaction: { type: String, default: 'repel' }, 
  lifetimeRange: { type: Array, default: () => [30000, 50000] },
  driftStrength: { type: Number, default: 0.5 },
  stickerSizeRange: { type: Array, default: () => [120, 220] },
  boundaryPadding: { type: Number, default: 60 }
});

const field = ref(null);
const stickers = reactive([]);
const mouse = reactive({ x: -9999, y: -9999, active: false });

// Toggle State
const isVisible = ref(true);
const globalOpacity = ref(1);

let rafId = null;
let lastTs = performance.now();
let spawnTimer = null;
let uidCounter = 0;

const resolved = ref([]);
const rand = (a, b) => Math.random() * (b - a) + a;
const randInt = (a, b) => Math.floor(rand(a, b + 1));
const uid = () => ++uidCounter;

// Expose the toggle function to the parent component
function toggle() {
  isVisible.value = !isVisible.value;
}
defineExpose({ toggle, isVisible });

// --- Data Loading Logic ---
async function loadResolved() {
  const resolveSrc = (src) => {
    if (!src) return '';
    if (/^(https?:)?\/\//.test(src) || src.startsWith('/')) return src;
    return props.basePath ? props.basePath.replace(/\/+$/, '') + '/' + src.replace(/^\/+/, '') : src;
  };

  const fetchManifest = async (url) => {
    try {
      const resp = await fetch(url, { cache: 'no-cache' });
      const data = await resp.json();
      return data.map(e => ({ src: resolveSrc(e.src), alt: e.alt || '', meta: e.meta || {} })).filter(e => e.src);
    } catch { return []; }
  };

  if (props.manifestUrl) resolved.value = await fetchManifest(props.manifestUrl);
  if (!resolved.value.length && props.directory) {
    resolved.value = await fetchManifest(`${props.directory.replace(/\/+$/, '')}/${props.manifestFilename}`);
  }
  if (!resolved.value.length) {
    resolved.value = Array.isArray(props.stickerPaths) 
      ? props.stickerPaths.map(p => ({ src: p, alt: '' })) 
      : (props.stickerPaths ? [{ src: props.stickerPaths, alt: '' }] : []);
  }
}

// --- Physics & Lifecycle ---
function createSticker(entry) {
  const rect = field.value?.getBoundingClientRect() || { width: innerWidth, height: innerHeight };
  const size = rand(props.stickerSizeRange[0], props.stickerSizeRange[1]);
  
  return {
    id: uid(),
    src: entry.src,
    alt: entry.alt || '',
    x: rand(props.boundaryPadding, rect.width - props.boundaryPadding - size),
    y: rand(props.boundaryPadding, rect.height - props.boundaryPadding - size),
    vx: rand(-0.2, 0.2),
    vy: rand(-0.2, 0.2),
    rotation: rand(-15, 15),
    vr: rand(-0.01, 0.01),
    noiseOffset: Math.random() * 1000,
    size,
    scale: 0, 
    targetScale: 1, 
    opacity: 0,
    age: 0,
    lifetime: rand(props.lifetimeRange[0], props.lifetimeRange[1]),
    isDead: false,
    hovered: false
  };
}

function stickerStyle(s) {
  return {
    transform: `translate(${s.x}px, ${s.y}px) rotate(${s.rotation}deg) scale(${s.scale})`,
    width: `${s.size}px`,
    height: `${s.size}px`,
    opacity: s.opacity * globalOpacity.value,
    pointerEvents: (s.isDead || !isVisible.value) ? 'none' : 'auto',
    zIndex: s.hovered ? 100 : 1
  };
}

function update(dt) {
  const rect = field.value?.getBoundingClientRect() || { width: innerWidth, height: innerHeight };
  const friction = 0.98;
  const time = Date.now() * 0.001;

  // Global Fade Logic based on toggle state
  const targetGlobalOp = isVisible.value ? 1 : 0;
  globalOpacity.value += (targetGlobalOp - globalOpacity.value) * (dt * 0.005);
  
  if (globalOpacity.value > 0.99) globalOpacity.value = 1;
  if (globalOpacity.value < 0.01) globalOpacity.value = 0;

  for (let i = stickers.length - 1; i >= 0; i--) {
    const s = stickers[i];
    s.age += dt;

    // 1. Life & Fade Logic
    const lifeProgress = s.age / s.lifetime;
    const fadeWindow = 0.1;

    if (lifeProgress < fadeWindow) {
      s.opacity = lifeProgress / fadeWindow;
    } else if (lifeProgress > 1 - fadeWindow) {
      s.opacity = Math.max(0, (1 - lifeProgress) / fadeWindow);
    } else {
      s.opacity = 1;
    }

    if (lifeProgress >= 1) s.isDead = true;

    // 2. Natural Drift & Repel
    s.vx += Math.sin(time + s.noiseOffset) * 0.02 * props.driftStrength;
    s.vy += Math.cos(time * 0.8 + s.noiseOffset) * 0.02 * props.driftStrength;

    if (mouse.active && !s.isDead && isVisible.value) {
      const dx = (s.x + s.size / 2) - mouse.x;
      const dy = (s.y + s.size / 2) - mouse.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < 250) {
        const force = (1 - dist / 250) * 1.5;
        const angle = Math.atan2(dy, dx);
        s.vx += Math.cos(angle) * force * 0.2;
        s.vy += Math.sin(angle) * force * 0.2;
      }
    }

    // 3. Apply Movement
    s.vx *= friction;
    s.vy *= friction;
    s.x += s.vx * (dt / 16);
    s.y += s.vy * (dt / 16);
    s.rotation += (s.vr + Math.sin(time + s.noiseOffset) * 0.05) * dt;

    // 4. Scale Handling
    s.scale += (s.targetScale - s.scale) * 0.12;

    // 5. Soft Boundaries
    const pad = props.boundaryPadding;
    if (s.x < pad) s.vx += 0.05;
    if (s.y < pad) s.vy += 0.05;
    if (s.x + s.size > rect.width - pad) s.vx -= 0.05;
    if (s.y + s.size > rect.height - pad) s.vy -= 0.05;

    // 6. Cleanup
    if (s.isDead && s.opacity <= 0.01) {
      stickers.splice(i, 1);
    }
  }
}

function loop(ts) {
  const dt = Math.min(32, ts - lastTs);
  update(dt);
  lastTs = ts;
  rafId = requestAnimationFrame(loop);
}

function spawnRandom(count = 1) {
  if (!resolved.value.length) return;
  for (let i = 0; i < count; i++) {
    if (stickers.filter(s => !s.isDead).length >= props.maxStickers) {
      const oldest = stickers.find(s => !s.isDead);
      if (oldest) oldest.age = oldest.lifetime * 0.9; 
    }
    stickers.push(createSticker(resolved.value[randInt(0, resolved.value.length - 1)]));
  }
}

function scheduleSpawn() {
  spawnTimer = setTimeout(() => {
    if (!document.hidden && isVisible.value) {
      spawnRandom(1);
    }
    scheduleSpawn();
  }, rand(props.spawnIntervalRange[0], props.spawnIntervalRange[1]));
}

function onMouseMove(e) {
  const r = field.value.getBoundingClientRect();
  mouse.x = e.clientX - r.left;
  mouse.y = e.clientY - r.top;
  mouse.active = true;
}

function onHover(s, enter) {
  if (s.isDead) return;
  s.hovered = enter;
  s.targetScale = enter ? 1.25 : 1.0;
}

onMounted(async () => {
  await loadResolved();
  for (let i = 0; i < props.initialSpawn; i++) spawnRandom(1);
  scheduleSpawn();
  lastTs = performance.now();
  rafId = requestAnimationFrame(loop);
});

onBeforeUnmount(() => {
  cancelAnimationFrame(rafId);
  clearTimeout(spawnTimer);
});
</script>

<style scoped>
.sticker-field {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  z-index: -10;
  /* Prevent background highlighting */
  -webkit-user-select: none;
  user-select: none; 
}
.sticker {
  position: absolute;
  will-change: transform, opacity;
  display: flex;
  align-items: center;
  justify-content: center;
  /* Prevent object highlighting */
  -webkit-user-select: none;
  user-select: none; 
}
.sticker img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  filter: drop-shadow(0 10px 20px rgba(0,0,0,0.12));
  -webkit-user-drag: none;
}
</style>