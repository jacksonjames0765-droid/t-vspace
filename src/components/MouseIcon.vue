<template>
  <slot />
</template>

<script setup>
import { onMounted } from 'vue';
import { mouseEffects } from './mouseEffects.js';

const props = defineProps({
  mode: { type: String, default: "canvas" },
  sparkleSize: { type: Number, default: 5 },
  density: { type: Number, default: 1.8 },
  enabled: { type: Boolean, default: true },
  maxNodes: { type: Number, default: 20 }
});

onMounted(() => {
  mouseEffects.init({
    mode: props.mode,
    sparkleSize: props.sparkleSize,
    density: props.density,
    enabled: props.enabled,
    maxNodes: props.maxNodes
  });
});
</script>

<style>
/* --- Global Styles for Singleton Elements --- */

.fairy-dust-canvas-singleton {
  position: fixed;
  top: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  pointer-events: none;
  z-index: 9999;
}

.neon-sparkle {
  width: var(--size);
  height: var(--size);
  position: fixed;
  transform: translate(-50%, -50%);
  pointer-events: none;
  mix-blend-mode: screen;
  background: radial-gradient(circle, #ffffff 0%, rgba(255,255,255,0.9) 50%, transparent 80%),
              linear-gradient(#ffffff, #ffffff),
              linear-gradient(#ffffff, #ffffff),
              linear-gradient(45deg, #ffffff, #ffffff),
              linear-gradient(-45deg, #ffffff, #ffffff);
  background-size: 100% 100%, 100% 1px, 1px 100%, 100% 1px, 100% 1px;
  background-position: center;
  background-repeat: no-repeat;
  box-shadow: 0 0 6px #ffffff, 0 0 12px #ffffff, 0 0 24px #ffffff, 0 0 48px #ffffff, 0 0 90px rgba(255,255,255,0.8);
  z-index: 9998;
}

@keyframes sparkle-life {
  0% { transform: translate(-50%, -50%) scale(0.2) rotate(0deg); opacity: 0; }
  20% { opacity: 1; transform: translate(-50%, -50%) scale(1.2) rotate(calc(var(--rot) * 0.4)); }
  100% { 
    transform: translate(calc(-50% + var(--dx) * 1.6), calc(-50% + var(--dy) * 1.6)) scale(0.1) rotate(calc(var(--rot) * 1.5)); 
    opacity: 0; 
  }
}
</style>