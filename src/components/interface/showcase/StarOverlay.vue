<!-- OverlayCanvas.vue -->
<template>
  <canvas ref="canvas" class="overlay-canvas" aria-hidden="true"></canvas>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, nextTick, defineExpose } from 'vue';

const canvas = ref(null);
let ro = null;

function syncSize() {
  const el = canvas.value;
  if (!el) return;
  const parent = el.parentElement || document.body;
  const rect = parent.getBoundingClientRect();
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const cssW = Math.max(1, rect.width);
  const cssH = Math.max(1, rect.height);
  el.width = Math.round(cssW * dpr);
  el.height = Math.round(cssH * dpr);
  el.style.width = cssW + 'px';
  el.style.height = cssH + 'px';
  const ctx = el.getContext && el.getContext('2d');
  if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function debugSize() {
  const el = canvas.value;
  if (!el) return console.warn('Overlay missing');
  const rect = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  console.table({
    tag: el.tagName,
    clientW: el.clientWidth,
    clientH: el.clientHeight,
    offsetW: el.offsetWidth,
    offsetH: el.offsetHeight,
    attrWidth: el.width,
    attrHeight: el.height,
    rectW: rect.width,
    rectH: rect.height,
    cssWidth: cs.width,
    cssHeight: cs.height,
    dpr: window.devicePixelRatio
  });
  console.log('parent:', el.parentElement, 'parentRect:', el.parentElement?.getBoundingClientRect());
  console.log('2D context:', !!(el.getContext && el.getContext('2d')));
}


onMounted(async () => {
  await nextTick();
  const el = canvas.value;
  if (!(el instanceof HTMLCanvasElement)) {
    console.warn('OverlayCanvas: canvas element not found');
    return;
  }

  // Keep size in sync with parent
  ro = new ResizeObserver(syncSize);
  ro.observe(el.parentElement || document.body);
  syncSize();
});

onBeforeUnmount(() => {
  ro?.disconnect?.();
});

// Expose the raw canvas and a few helpers so parent code can use it directly
defineExpose({
  getCanvas: () => canvas.value,
  syncSize,
  debugSize,
  setPointerEvents: (v) => { if (canvas.value) canvas.value.style.pointerEvents = v ? 'auto' : 'none'; }
});
</script>

<style scoped>
.overlay-canvas {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  pointer-events: none;
  z-index: 9999;
  display: block;
  background: rgba(0, 0, 0, 0); /* temporary debug; remove later */
  opacity: 1;
}

</style>
