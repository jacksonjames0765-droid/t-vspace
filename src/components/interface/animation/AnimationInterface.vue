<template>
  <div class="animation-interface">
    <canvas ref="canvasRef" class="effect-canvas" aria-hidden="true"></canvas>

    <div class="effect-toggle-panel" :class="{ visible: isVisible }">
      <div class="bg-ui">
        <div class="ui-header">
          <h4>Screen Animations</h4>
          <span v-if="selected && (mode === 'single' ? selected.value : selected.value?.length)" class="index">
            Active
          </span>
        </div>

        <div class="list">
          <div
            v-for="effect in displayEffects"
            :key="effect.key"
            class="list-item"
            :class="{ active: isEffectActive(effect.key) }"
            :style="isEffectActive(effect.key) ? `--effect-rgb: ${effect.color}` : ''"
            @click="onClickEffect(effect.key)"
          >
            <!-- <img :src="effect.image" :alt="effect.label" /> -->
            <div class="meta">
              <div class="title">
                <span class="effect-icon" v-html="effect.icon"></span>
                {{ effect.label }}
              </div>
              <div class="sub" v-if="effect.description">{{ effect.description }}</div>
            </div>
          </div>
        </div>

        <div class="ui-footer">
          <!-- <button
            class="btn small"
            @click="onClearClick"
            :disabled="!selected || (mode === 'single' ? !selected.value : !selected.value?.length)"
          >
            Clear
          </button> -->
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, defineExpose } from "vue";
import { useEffects } from "@/components/interface/animation/useEffects.js";
import RainEffect from "@/components/effects/RainEffect";
import SnowEffect from "@/components/effects/SnowEffect";
import WindEffect from "@/components/effects/WindEffect";

const props = defineProps({
  mode: { type: String, default: "single" },
  defaultValue: { type: [String, Array] },
  showPanel: { type: Boolean, default: true },
  theme: { type: String, default: "dark" },
  effectsList: {
    type: Array,
    default: () => [
      { 
        key: "rain", 
        label: "Rain", 
        description: "Cinematic storm effect", 
        color: "120,170,255",
        icon: `<svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none"><path d="M16 13v8m-4-7v9m-4-7v8M20 16.58A5 5 0 0 0 18 7h-1.26A8 8 0 1 0 4 15.25"></path></svg>`
      },
      { 
        key: "snow", 
        label: "Snow", 
        description: "Gentle winter breeze", 
        color: "220,240,255",
        icon: `<svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none"><path d="M12 2v20M20 12H4M17.66 17.66l-11.32-11.32M17.66 6.34L6.34 17.66"></path></svg>`
      },
      { 
        key: "wind", 
        label: "Wind", 
        description: "Soft flowing wind streaks", 
        color: "180,220,255",
        icon: `<svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none"><path d="M17.7 7.7a2.5 2.5 0 1 1 1.8 4.3H2M9.6 4.6A2 2 0 1 1 11 8H2m12.6 11.4a2 2 0 1 0 1.4-3.4H2"></path></svg>`
      },
    ],
  },
});

const emit = defineEmits(["change", "started", "stopped"]);
const canvasRef = ref(null);
const isVisible = ref(false);

// Wrapper for Effect Classes
function makeWrapper(EffectClass, options = {}) {
  return class {
    constructor(canvas) {
      return new EffectClass(canvas, options);
    }
  };
}

const effectMap = {};
for (const e of props.effectsList) {
  const color = e.color;
  if (e.key === "wind") effectMap[e.key] = makeWrapper(WindEffect, { color });
  else if (e.key === "rain") effectMap[e.key] = makeWrapper(RainEffect, { color });
  else if (e.key === "snow") effectMap[e.key] = makeWrapper(SnowEffect, { color });
  else effectMap[e.key] = makeWrapper(RainEffect, { color });
}

const {
  selected,
  startEffect,
  startEffects,
  stopEffect,
  stopAll,
  resize
} = useEffects({
  canvasRef,
  effectMap,
  mode: props.mode,
  defaultValue: props.defaultValue,
});

const displayEffects = computed(() =>
  props.effectsList.map((e) => ({
    ...e,
    image: e.image ?? `data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='72' height='44'><rect width='72' height='44' fill='%232c3e50'/><text x='8' y='28' fill='white' font-family='sans-serif' font-size='12'>${encodeURIComponent(e.label)}</text></svg>`,
  }))
);

const isEffectActive = (key) => {
  if (!selected || !selected.value) return false;
  return Array.isArray(selected.value) ? selected.value.includes(key) : selected.value === key;
};

function wipeCanvas() {
  const c = canvasRef.value;
  if (!c) return;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, c.width, c.height);
}

function onClickEffect(key) {
  if (props.mode === "single") {
    if (selected && selected.value === key) {
      stopEffect();
      selected.value = "";
      wipeCanvas();
      emit("stopped", { key });
      return;
    }
    wipeCanvas();
    selected.value = key;
    startEffect(key);
    emit("started", { key });
  } else {
    const arr = new Set(selected.value || []);
    if (arr.has(key)) arr.delete(key);
    else arr.add(key);
    selected.value = [...arr];
    startEffects(selected.value);
    wipeCanvas();
  }
  emit("change", { selected: selected.value });
}

function onClearClick() {
  props.mode === "single" ? stopEffect() : stopAll();
  selected.value = props.mode === "single" ? "" : [];
  wipeCanvas();
  emit("change", { selected: selected.value });
}

let onResizeWindow;
onMounted(() => {
  const c = canvasRef.value;
  if (!c) return;
  onResizeWindow = () => {
    c.style.width = window.innerWidth + "px";
    c.style.height = window.innerHeight + "px";
    resize();
  };
  window.addEventListener("resize", onResizeWindow);
  onResizeWindow();
});

onBeforeUnmount(() => {
  window.removeEventListener("resize", onResizeWindow);
  stopAll();
});

defineExpose({
  startEffect, stopEffect, stopAll, resize, selected,
  clearCurrent: onClearClick,
  toggle: () => { isVisible.value = !isVisible.value; },
});
</script>

<style scoped>
.effect-canvas {
  position: fixed;
  top: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  pointer-events: none;
  z-index: -1;
}

.effect-toggle-panel {
  --panel-bg: rgba(18, 18, 18, 0.95);
  --accent: #4cd964;
  --text-dim: rgba(255, 255, 255, 0.6);
  position: fixed;
  left: 50%;
  bottom: 110px;
  transform: translateX(-50%) translateY(20px);
  opacity: 0;
  transition: opacity 0.28s ease, transform 0.28s cubic-bezier(0.2, 0.9, 0.2, 1);
  pointer-events: none;
  min-width: 300px;
  max-width: 420px;
  width: min(92vw, 380px);
  padding: 14px 18px;
  border-radius: 18px;
  backdrop-filter: blur(18px) saturate(120%);
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.55);
  border: 1px solid rgba(255, 255, 255, 0.06);
  background: var(--panel-bg);
  color: #fff;
  z-index: 2147483646;
}

.effect-toggle-panel.visible {
  opacity: 1;
  transform: translateX(-50%) translateY(0px);
  pointer-events: auto;
  animation: floatUp 3s ease-in-out infinite alternate;
}

@keyframes floatUp {
  from { transform: translateX(-50%) translateY(0px); }
  to   { transform: translateX(-50%) translateY(-4px); }
}

.bg-ui {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ui-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 8px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.04);
}

.list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 34vh;
  overflow: auto;
}

.list-item {
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 8px;
  border-radius: 12px;
  cursor: pointer;
  transition: all 0.2s ease;
  border: 1px solid transparent;
}

.list-item:hover {
  background: rgba(255, 255, 255, 0.03);
}

/* Dynamic Active State */
.list-item.active {
  /* Uses the --effect-rgb variable passed via :style */
  background: linear-gradient(90deg, rgba(var(--effect-rgb), 0.12), rgba(var(--effect-rgb), 0.02));
  border-color: rgba(var(--effect-rgb), 0.3);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
}

.list-item.active .title {
  color: rgb(var(--effect-rgb));
}

.list-item img {
  width: 72px;
  height: 44px;
  object-fit: cover;
  border-radius: 8px;
}

.title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  font-size: 14px;
}

.effect-icon {
  display: inline-flex;
  opacity: 0.9;
}

.sub {
  font-size: 12px;
  color: var(--text-dim);
}

.ui-footer {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid rgba(255, 255, 255, 0.04);
  display: flex;
  justify-content: center;
}

.btn {
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.04);
  color: #fff;
  padding: 8px 16px;
  border-radius: 10px;
  cursor: pointer;
  font-weight: 600;
  transition: all 0.2s ease;
}

.btn:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.1);
}

.btn:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}

.index {
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--accent);
  background: rgba(76, 217, 100, 0.1);
  padding: 2px 8px;
  border-radius: 20px;
}
</style>