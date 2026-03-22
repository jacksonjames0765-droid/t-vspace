<template>
  <div class="interfaces-layer">
    <BackgroundInterface :ref="interfaceRefs.background" repoUrl="/backgrounds/videos/" :pauseOnHover="false" :autoplay="true" :interval="10000" :shuffle="true" :defaultVisible="false" />
    <MusicInterface      :ref="interfaceRefs.music" repoUrl="/backgrounds/audios" :shuffle="true" repeat="on"   />
    <AnimationInterface  :ref="interfaceRefs.animation" />
    <ShowcaseInterface  :ref="interfaceRefs.showcase" />
  </div>

  <div
    class="fab-root"
    @mouseenter="open = true"
    @mouseleave="open = false"
  >
    <div class="fab-pill" :class="{ open }" role="toolbar" :aria-expanded="open">
      
      <div class="fab-glow" :class="{ open }" aria-hidden="true"></div>

      <div class="fab-side left" :aria-hidden="!open">
        <button
          v-for="(a, i) in leftActions"
          :key="'l-'+i"
          class="fab-action"
          :title="a.label"
          @click="toggleInterface(a.key)"
          @mousedown.prevent
        >
          <span class="fab-icon" aria-hidden="true" v-html="a.icon"></span>
        </button>
      </div>
      
      <button
        class="fab-center"
        :aria-pressed="open"
        :aria-label="open ? 'Close actions' : 'Open actions'"
        @click="toggleBackgroundTemplate()" 
        @mousedown.prevent
      > 
        <span class="fab-icon" aria-hidden="true">☰</span>
      </button>

      <div class="fab-side right" :aria-hidden="!open">
        <button
          v-for="(a, i) in rightActions"
          :key="'r-'+i"
          class="fab-action"
          :title="a.label"
          @click="toggleInterface(a.key)"
          @mousedown.prevent
        >
          <span class="fab-icon" aria-hidden="true" v-html="a.icon"></span>
        </button>
      </div>

    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
// Import Interfaces based on the specific folder structure
// Note: Showcase is intentionally using AnimationInterface for now per instructions
import BackgroundInterface from './interface/background/BackgroundInterface.vue'
import MusicInterface from './interface/audio/AudioInterface.vue'
import AnimationInterface from './interface/animation/AnimationInterface.vue'
import ShowcaseInterface from './interface/showcase/ShowcaseInterface.vue'

const open = ref(false)
const interfaceRefs = {
  background: ref(null),
  music: ref(null),
  animation: ref(null),
  showcase: ref(null)
};

// Track which interface is currently active to ensure only one can be open at a time
const activeInterfaceKey = ref(null)

// Action definitions with keys to match imports
// const actions = [
//   { label: 'Background', key: 'background', icon: '🖼️' },
//   { label: 'Music', key: 'music', icon: '🎶' },
//   { label: 'Animation', key: 'animation', icon: '📽️' },
//   { label: 'Showcase', key: 'showcase', icon: '🎁' }
// ]

const actions = [
  { key: 'background', icon: '🖼️' },
  { key: 'music', icon: '🎶' },
  { key: 'animation', icon: '📽️' },
  { key: 'showcase', icon: '🎁' }
]

const midpoint = Math.ceil(actions.length / 2)
const leftActions = computed(() => actions.slice(0, midpoint))
const rightActions = computed(() => actions.slice(midpoint))

// Toggles the specific interface and collapses the menu
// Ensures only one interface can be active at a time.
// If the same interface is toggled again it will close.
// If a different interface is toggled, the currently active one will be closed first.

function toggleBackgroundTemplate() {
  if (interfaceRefs.background.value && typeof interfaceRefs.background.value.toggleTemplate === 'function') {
    interfaceRefs.background.value.toggleTemplate();
    toggleMenu();
  }
}

function toggleInterface(key) {
  // If the clicked interface is already active, toggle it off
  if (activeInterfaceKey.value === key) {
    if (interfaceRefs[key]?.value && typeof interfaceRefs[key].value.toggle === 'function') {
      interfaceRefs[key].value.toggle();
    }
    activeInterfaceKey.value = null;
  } else {
    // Close previously active interface (if any)
    if (activeInterfaceKey.value && interfaceRefs[activeInterfaceKey.value]?.value && typeof interfaceRefs[activeInterfaceKey.value].value.toggle === 'function') {
      interfaceRefs[activeInterfaceKey.value].value.toggle();
    }

    // Open the newly requested interface
    if (interfaceRefs[key]?.value && typeof interfaceRefs[key].value.toggle === 'function') {
      interfaceRefs[key].value.toggle();
      activeInterfaceKey.value = key;
    } else {
      // If the ref or toggle method isn't available, ensure active key is cleared
      activeInterfaceKey.value = null;
    }
  }

  // Collapse the FAB menu after toggling an interface
  open.value = false;
}

function toggleMenu() {
  open.value = !open.value
}
</script>

<style scoped>
/* Interface Layer - Ensures interfaces sit below the nav but above background */
.interfaces-layer {
  position: fixed;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  z-index: 9000; /* High z-index but lower than the nav (9999) */
  pointer-events: none; /* Let clicks pass through empty areas */
}

/* --- Existing Styles Preserved Below --- */

/* Root */
.fab-root {
  position: fixed;
  bottom: 28px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 9999;
  pointer-events: auto;
}

/* Pill */
.fab-pill {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px; 
  height: 40px;
  border-radius: 999px;
  background: linear-gradient(180deg, #000000, #000000);
  padding: 0 12px;
  box-sizing: border-box;
  overflow: visible; 
  transition: width 320ms cubic-bezier(.2,.9,.2,1), box-shadow 320ms ease;
  box-shadow: 0 6px 18px rgba(0,0,0,0.25);
}

/* Expanded width */
.fab-pill.open {
  width: 420px;
}

/* Massive glow */
.fab-glow {
  position: absolute;
  width: 440px;
  height: 440px;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%) scale(0.96);
  border-radius: 50%;
  pointer-events: none;
  opacity: 0;
  transition: opacity 420ms ease, transform 420ms cubic-bezier(.2,.9,.2,1);
  filter: blur(28px);
  z-index: -1;
  background: radial-gradient(circle at center, rgba(255, 255, 255, 0.45) 0%, rgba(148, 143, 143, 0.18) 20%, rgba(153, 147, 147, 0.06) 40%, transparent 60%);
  will-change: opacity, transform;
}

.fab-glow.open {
  opacity: 1;
  transform: translate(-50%, -50%) scale(1.02);
}

/* Side containers */
.fab-side {
  display: flex;
  gap: 50px;
  align-items: center;
  z-index: 2;
  transition: opacity 220ms ease, transform 220ms ease;
  opacity: 0;
  transform: translateY(6px);
  pointer-events: none;
}

.fab-pill.open .fab-side {
  opacity: 1;
  transform: translateY(0);
  pointer-events: auto;
}

.fab-side.left {
  margin-right: auto;
  padding-left: 18px;
}

.fab-side.right {
  margin-left: auto;
  padding-right: 18px;
}

/* Center gear button */
.fab-center {
  position: relative;
  z-index: 3;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: none;
  background: transparent;
  color: white;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 22px;
  cursor: pointer;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0), 0 2px 6px rgba(0, 0, 0, 0);
  transition: transform 160ms ease, box-shadow 160ms ease;
  outline: none;
  transform-origin: center center;
  will-change: transform;
}

.fab-center:hover,
.fab-center:focus {
  transform: translateY(-3px) scale(1.03);
  box-shadow: 0 6px 18px rgba(255, 255, 255, 0), 0 2px 6px rgba(255, 255, 255, 0.25);
}

/* Action buttons */
.fab-action {
  background: transparent;
  border: none;
  color: white;
  width: 28px;
  height: 28px;
  min-width: 28px;
  min-height: 28px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 20px;
  cursor: pointer;
  transition: transform 160ms ease, box-shadow 160ms ease;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0), 0 2px 6px rgba(0, 0, 0, 0);
  z-index: 2;
  transform-origin: center center;
  will-change: transform;
  box-sizing: border-box;
}

.fab-action:hover,
.fab-action:focus {
  transform: translateY(-3px) scale(1.03);
  box-shadow: 0 6px 18px rgba(255, 255, 255, 0), 0 2px 6px rgba(255, 255, 255, 0.25);
}

.fab-action:focus-visible,
.fab-center:focus-visible {
  box-shadow: 0 0 0 4px rgba(66,184,131,0.18);
  border-radius: 12px;
}

@media (max-width: 480px) {
  .fab-pill.open {
    width: calc(100% - 48px);
  }
  .fab-glow {
    width: 320px;
    height: 320px;
    filter: blur(22px);
  }
}
</style>
