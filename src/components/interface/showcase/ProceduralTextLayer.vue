<template>
  <div class="ptg-wrapper" :style="wrapperStyle" ref="wrapperEl" aria-hidden="false">
    <div class="ptg-composition" :style="compositionStyle">
      <div
        v-for="word in activeWords"
        :key="word.id"
        class="ptg-word-container ptg-word"
        :style="word.containerStyle"
        aria-hidden="true"
      >
        <span
          v-for="(letter, i) in word.letters"
          :key="`${word.id}-${i}`"
          class="ptg-letter"
          :style="mergedLetterStyle(letter)"
        >
          {{ letter.char }}
        </span>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import { useProceduralText } from './ProceduralTextGeneration.js'

const { activeWords, generateWord, stopWord, clear } = useProceduralText()
defineExpose({ generateWord, stopWord, clear, activeWords })

// Base dimensions of your design canvas – adjust to your needs
const BASE_WIDTH = 1920
const BASE_HEIGHT = 1080

const scale = ref(1)

// Wrapper fills viewport and centers the composition (optional)
const wrapperStyle = computed(() => ({
  position: 'fixed',
  top: 0,
  left: 0,
  width: '100vw',
  height: '100vh',
  overflow: 'visible',
  pointerEvents: 'none',
  zIndex: 9999,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center'
}))

// Composition has fixed base size and scales to fit viewport
const compositionStyle = computed(() => ({
  position: 'relative',
  width: BASE_WIDTH + 'px',
  height: BASE_HEIGHT + 'px',
  transform: `scale(${scale.value})`,
  transformOrigin: 'center', // keeps composition centered
  willChange: 'transform'
}))

function updateScale() {
  const scaleX = window.innerWidth / BASE_WIDTH
  const scaleY = window.innerHeight / BASE_HEIGHT
  // Use 'contain' approach: scale to fit entirely (no cropping)
  scale.value = Math.min(scaleX, scaleY)
  // If you prefer 'cover' (fill viewport, possibly crop), use Math.max
}

onMounted(() => {
  updateScale()
  window.addEventListener('resize', updateScale)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', updateScale)
  clear()
})

/*
  Build per‑letter style – unchanged from your original
*/
const mergedLetterStyle = (s = {}) => {
  const delay = s['--ptg-delay'] ?? s.animationDelay ?? s.delay ?? '0ms'
  const duration = s['--ptg-duration'] ?? s.animationDuration ?? '150ms'
  const name = (s.animationName ?? s.name ?? 'ptg-fade-in').toString()
  const timing = s.animationTimingFunction ?? s.timing ?? 'ease-in-out'
  const fill = s.animationFillMode ?? s.fill ?? 'both'
  const play = s.playState ?? s.animationPlayState ?? 'running'

  const animationShorthand = `${name} ${duration} ${timing} ${fill} ${delay}`

  return {
    display: 'inline-block',
    '--ptg-delay': delay,
    '--ptg-duration': duration,
    pointerEvents: 'none',
    ...s,
    animation: animationShorthand,
    animationPlayState: play
  }
}
</script>

<style>
@import url('https://fonts.googleapis.com/css2?family=Dancing+Script:wght@400;700&display=swap');

.ptg-wrapper {
  box-sizing: border-box;
  contain: paint;
}

/* Composition is the fixed‑size canvas where words live */
.ptg-composition {
  position: relative;
  /* Words will be positioned absolutely inside */
}

/* Word container – absolutely positioned inside composition */
.ptg-word-container {
  white-space: nowrap;
  pointer-events: none;
  user-select: none;
  position: absolute;
  transform: translate(-50%, -50%);
  z-index: 1000;
  will-change: transform, opacity;
}

/* Word‑level styling – font size now set via inline style from composable */
.ptg-word {
  font-family: "Dancing Script", "Comic Sans MS", cursive;
  font-weight: 800;
  letter-spacing: 0.18em;
  line-height: 1;
  /* font-size is now provided by containerStyle (e.g., 72px) */
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;

  background: none;
  -webkit-background-clip: initial;
  background-clip: initial;
  color: inherit;

  -webkit-text-stroke: 0.015em rgba(8,8,8,0.36);
  text-shadow:
    0 0.015em 0 rgba(255,255,255,0.1),
    0 0.08em 0.3em rgba(255,215,0,0.5),
    0 0.04em 0.1em rgba(0,0,0,0.36);

  transform: translateZ(0) rotateX(0.6deg);
  will-change: transform, text-shadow, filter;
  position: relative;
  user-select: none;
}

/* Glow pseudo‑element – all values in em scale with word's font size */
.ptg-word::before {
  content: "";
  position: absolute;
  inset: -20% -8%;
  z-index: -2;
  border-radius: 6px;
  pointer-events: none;
  background:
    radial-gradient(70% 50% at 30% 40%, rgba(255,200,100,0.4), rgba(255,200,100,0) 50%),
    radial-gradient(60% 40% at 70% 60%, rgba(255,150,0,0.3), rgba(255,150,0,0) 55%);
  filter: blur(0.2em) saturate(1.2);
  mix-blend-mode: normal;
  animation: ptg-word-glow-breathe 6s ease-in-out infinite,
             ptg-word-glow-shimmer 4.5s ease-in-out infinite alternate;
  will-change: transform, opacity, filter;
  opacity: 1;
}

/* Letter styling – unchanged */
.ptg-letter {
  display: inline-block;
  will-change: transform, opacity;
  transform-origin: center;
  pointer-events: none;

  opacity: 0;

  background: linear-gradient(180deg,
    #fff9e5 0%,
    #ffe77f 25%,
    #ffc94d 50%,
    #ffb31f 75%,
    #e6a300 100%
  );
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  -webkit-text-fill-color: transparent;

  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;

  animation: ptg-fade-in var(--ptg-duration, 150ms) ease-in-out both var(--ptg-delay, 0ms);
}

/* Animations – all distances in em (relative to font size) */
@keyframes ptg-fade-in {
  0%   { opacity: 0; transform: translateY(0.08em) scale(0.99); }
  60%  { opacity: 1; transform: translateY(0.02em) scale(1.0); }
  100% { opacity: 1; transform: translateY(0) scale(1); }
}

@keyframes ptg-fade-out {
  0%   { opacity: 1; transform: translateY(0) scale(1); }
  100% { opacity: 0; transform: translateY(-0.08em) scale(0.99); }
}

@keyframes ptg-word-glow-breathe {
  0%   { transform: translateY(0) scale(1); opacity: 1; filter: blur(0.2em) saturate(1.2); }
  30%  { transform: translateY(-0.02em) scale(1.02); opacity: 1; filter: blur(0.19em) saturate(1.22); }
  60%  { transform: translateY(0.01em) scale(0.998); opacity: 1; filter: blur(0.21em) saturate(1.17); }
  100% { transform: translateY(0) scale(1); opacity: 1; filter: blur(0.2em) saturate(1.2); }
}

@keyframes ptg-word-glow-shimmer {
  0%   { transform: rotateX(0.5deg) translateX(0) scale(1); opacity: 1; filter: blur(0.18em) saturate(1.15); }
  25%  { transform: rotateX(0.6deg) translateX(0.01em) scale(1.01); opacity: 1; filter: blur(0.17em) saturate(1.2); }
  50%  { transform: rotateX(0.55deg) translateX(-0.005em) scale(0.999); opacity: 1; filter: blur(0.19em) saturate(1.18); }
  75%  { transform: rotateX(0.6deg) translateX(0.005em) scale(1.005); opacity: 1; filter: blur(0.18em) saturate(1.2); }
  100% { transform: rotateX(0.5deg) translateX(0) scale(1); opacity: 1; filter: blur(0.18em) saturate(1.15); }
}
</style>