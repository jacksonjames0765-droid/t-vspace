<template>
  <div
    class="bg-root"
    :aria-live="autoplay ? 'polite' : 'off'"
    @mouseenter="pauseOnHover && stopSlideshow()"
    @mouseleave="pauseOnHover && startSlideshow()"
    ref = "rootEl"
  >

  <div id="app-wrapper">

    <!-- Centered Header -->
    <div class="header" :class="{ hidden: !headerVisible }">

      <div class="glass-bg">
        <Header 
          text="Ty & V's Gallery"
          fontFamily="Dancing Script, cursive"
          :fontSize="150"
          :width="900"
          :height="900"
          strokeColor="#ffffff"
          :strokeWidth="5"
          :speed="3"
          :filled="true"
        />
      </div> 

      <StickerField
        ref="stickerRef"
        directory="/backgrounds/stickers"
        :maxStickers="20"
        :initialSpawn="2"
        :spawnIntervalRange="[1000, 3000]"
        interaction="repel"
      />

    </div>
    
  </div>

    <div class="bg-stage" :class="{ 'is-playing': state.isPlaying }" role="img" :aria-label="currentAlt">
      <!-- two-layer crossfade wrappers -->
      <div class="layer layerA" :class="{ active: activeLayer === 0 }" :aria-hidden="activeLayer !== 0">
        <video
          ref="videoA"
          class="bg-video"
          autoplay
          muted
          loop
          playsinline
          webkit-playsinline
          disablepictureinpicture
          disableRemotePlayback
          preload="auto"
          v-if="layerIsVideo[0] && layerIndex[0] !== null"
        ></video>
        <div
          v-else-if="layerIndex[0] !== null"
          class="bg-item"
          :style="layerBgStyle(layerIndex[0])"
        ></div>
      </div>
      <div class="layer layerB" :class="{ active: activeLayer === 1 }" :aria-hidden="activeLayer !== 1">
        <video
          ref="videoB"
          class="bg-video"
          autoplay
          muted
          loop
          playsinline
          webkit-playsinline
          disablepictureinpicture
          disableRemotePlayback
          preload="auto"
          v-if="layerIsVideo[1] && layerIndex[1] !== null"
        ></video>
        <div
          v-else-if="layerIndex[1] !== null"
          class="bg-item"
          :style="layerBgStyle(layerIndex[1])"
        ></div>
      </div>
    </div>
    <!-- offscreen pool for preloaded videos -->
    <div ref="preloadPool" style="position:absolute;visibility:hidden;width:0;height:0;overflow:hidden;pointer-events:none;"></div>

    <div 
      class="bg-ui-wrapper effect-toggle-panel" 
      :class="{ visible: uiVisible }" 
      :inert="!uiVisible"
      role="region" 
      aria-label="Background interface"
    >
      <div class="bg-ui">
        <header class="ui-header">
          <h4>Backgrounds</h4>
        </header>

        <div class="controls">
          <button class="btn" @click="toggleFullscreen" :aria-pressed="isFullscreen">
            {{ isFullscreen ? 'Exit Fullscreen' : 'Fullscreen' }}
          </button>

          <button class="btn" @click="toggleHeaderStickers" :aria-pressed="!headerVisible">
            {{ headerVisible ? 'Hide Header' : 'Show Header' }}
          </button>

          <div class="bg-list-toggle-wrapper">
            <button class="btn" @click="showList = !showList" :aria-expanded="showList">
              Browse
            </button>

            <div v-show="showList" class="bg-list-dropdown">
              <div
                v-for="(item, i) in state.items"
                :key="item.id || item.key"
                class="bg-list-item"
                :class="{ active: i === state.index }"
                @click="showBackground(i); showList = false"
              >
                <template v-if="item.isVideo">
                  <div
                    class="thumb video-thumb"
                    :style="{
                      backgroundImage: item.meta?.thumb ? `url(${item.meta.thumb})` : 'none'
                    }"
                  >
                    <span class="video-icon">▶︎</span>
                  </div>
                </template>
                <img v-else :src="item.src" alt="" class="thumb" />
                
                <span class="title">{{ item.meta?.title || item.title || `Background ${i+1}` }}</span>
              </div>
            </div>
          </div>
        </div>

        <footer class="ui-footer">
          <button
            class="btn small"
            @click="prevSlide"
            :disabled="itemsLength <= 1"
            :class="{ pulse: prevPulse }"
            aria-label="Previous background"
          >
            <span class="btn-label">Prev</span>
          </button>

          <button
            class="btn small play-btn"
            @click="toggleSlideshow"
            :aria-pressed="state.isPlaying"
          >
            {{ state.isPlaying ? 'Stop' : 'Play' }}
          </button>

          <button
            class="btn small"
            @click="nextSlide"
            :disabled="itemsLength <= 1"
            :class="{ pulse: nextPulse }"
            aria-label="Next background"
          >
            <span class="btn-label">Next</span>
          </button>
        </footer>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch, onBeforeUnmount, getCurrentInstance, nextTick } from 'vue'
import Header from '@/components/CursiveTraceHeader.vue';
import StickerField from '@/components/LiveStickers.vue';

/* --- Combined Props --- */
const props = defineProps({
  repoUrl: { type: String, required: true },
  interval: { type: Number, default: 8000 },
  autoplay: { type: Boolean, default: true },
  pauseOnHover: { type: Boolean, default: true },
  preloadCount: { type: Number, default: 2 },
  shuffle: { type: Boolean, default: false },
  defaultVisible: { type: Boolean, default: false }
})

/* --- Emits --- */
const emit = defineEmits(['loaded', 'error', 'change', 'play', 'pause'])

/* --- Reactive State --- */
const state = reactive({
  items: [],            // normalized items: { src, alt, meta, key, isVideo, _preloaded }
  index: 0,
  prevIndex: null,
  isPlaying: false,
  timerId: null,
  loading: false,
  error: null,
  abortController: null
})

// Interface specific refs
const uiVisible = ref(props.defaultVisible)
const isFullscreen = ref(false)
const showList = ref(false)
const prevPulse = ref(false)
const nextPulse = ref(false)

const rootEl = ref(null);
const fadeState = ref(1); // 1 = visible, 0 = hidden

// header & sticker toggling
const headerVisible = ref(true);
const stickerRef = ref(null);

// pool used for storing preloaded video elements off‑screen
const preloadPool = ref(null)

// two fixed layers for cross‑fade
const videoA = ref(null)
const videoB = ref(null)
const activeLayer = ref(0)  // 0 = A visible, 1 = B visible
// keep track of which item index is assigned to each layer
const layerIndex = ref([null, null])
const layerIsVideo = ref([false, false])
// dynamic background style for image layers
function layerBgStyle(idx) {
  const item = state.items[idx]
  if (!item) return {}
  const safe = String(item.src).replace(/"/g, '\\"')
  return {
    backgroundImage: `url("${safe}")`,
    backgroundSize: 'cover',
    backgroundPosition: 'center center',
    backgroundRepeat: 'no-repeat'
  }
}

/* --- Computed Properties --- */
const currentItem = computed(() => state.items[state.index] || null)
const currentAlt = computed(() => (currentItem.value && currentItem.value.alt) || 'Background')
const itemsLength = computed(() => state.items.length)


/* --- Core Utilities --- */
function makeKey(src) {
  return `${src}::${Date.now().toString(36)}::${Math.random().toString(36).slice(2, 8)}`
}

function safeEncodeSrc(src) {
  try {
    const url = new URL(src, 'http://example.com')
    const pathname = url.pathname.split('/').map(seg => encodeURIComponent(decodeURIComponent(seg))).join('/')
    return (url.origin === 'http://example.com' ? '' : `${url.origin}`) + pathname + (url.search || '') + (url.hash || '')
  } catch (e) {
    return src.split('/').map(s => encodeURIComponent(decodeURIComponent(s))).join('/')
  }
}

// Utility to check if a source is a video
function isVideoSrc(src) {
  // common container extensions; some browsers may accept more
  return /\.(mp4|webm|ogg|mov|m4v|avi|mkv)$/i.test(src)
}

// cross‑fade helpers --------------------------------------------------
function getVideoEl(layer) {
  return layer === 0 ? videoA.value : videoB.value
}

function waitForReady(el) {
  return new Promise(r => {
    if (!el) return r()
    if (el.readyState >= 3) return r() // HAVE_FUTURE_DATA or better
    const onCan = () => { cleanup(); r() }
    const cleanup = () => {
      el.removeEventListener('canplaythrough', onCan)
      el.removeEventListener('loadeddata', onCan)
    }
    el.addEventListener('canplaythrough', onCan)
    el.addEventListener('loadeddata', onCan)
    // timeout fallback
    setTimeout(() => { cleanup(); r() }, 500)
  })
}

async function prepareLayerForIndex(layer, idx) {
  const item = state.items[idx]
  if (!item) return false
  layerIndex.value[layer] = idx
  layerIsVideo.value[layer] = !!item.isVideo

  if (item.isVideo) {
    const el = getVideoEl(layer)
    if (!el) return false
    if (el.src !== item.src) {
      el.src = item.src
      el.load()
    }
    try {
      await waitForReady(el)
      await el.play()
      return true
    } catch (e) {
      layerIsVideo.value[layer] = false
      console.warn('play failed', e)
      return false
    }
  } else {
    // preload image if not already
    if (!item._preloaded) {
      try { await preloadAsset(item) } catch {}// ignore
    }
    // pause video layer if it was playing
    const el = getVideoEl(layer)
    if (el && !el.paused) {
      el.pause()
      el.currentTime = 0
    }
    return true
  }
}

async function changeTo(idx) {
  if (idx === state.index) return
  const nextLayer = 1 - activeLayer.value
  const item = state.items[idx]
  const success = await prepareLayerForIndex(nextLayer, idx)
  if (!success && item && item.isVideo) {
    console.warn('video failed to start, skipping', item.src)
    // try next slide once
    const altIdx = (idx + 1) % state.items.length
    if (altIdx !== idx) {
      return changeTo(altIdx)
    }
    // fallback: show black background and continue
  }
  // fade
  activeLayer.value = nextLayer
  // pause old after a short delay to let transition complete
  const old = getVideoEl(1 - nextLayer)
  setTimeout(() => {
    if (old && !old.paused) {
      old.pause()
      old.currentTime = 0
    }
  }, 800)
  state.prevIndex = state.index
  state.index = idx
  emit('change', { index: state.index, item: state.items[state.index] })
  preloadRange(state.index + 1, props.preloadCount)
}


async function fetchManifest(url) {
  if (state.abortController) {
    try { state.abortController.abort() } catch (e) {}
  }
  state.abortController = new AbortController()
  const signal = state.abortController.signal

  const res = await fetch(url, { cache: 'no-cache', signal })
  if (!res.ok) throw new Error(`Manifest fetch failed: ${res.status} ${res.statusText}`)
  const json = await res.json()
  if (!Array.isArray(json)) {
    if (json && typeof json === 'object' && Array.isArray(json.images)) {
      return json.images
    }
    throw new Error('Manifest must be a top-level JSON array')
  }
  return json
}

function normalizeList(list) {
  if (!Array.isArray(list)) return []
  return list
    .map(i => {
      if (typeof i === 'string') return { src: i, alt: '', meta: {}, key: makeKey(i) }
      return {
        src: i.src || '',
        alt: i.alt || '',
        meta: i.meta || {},
        key: makeKey(i.src || JSON.stringify(i))
      }
    })
    .filter(i => i.src)
    .map(i => {
      i.src = safeEncodeSrc(i.src)
      i.isVideo = isVideoSrc(i.src) // Flag video items
      i._preloaded = false
      return i
    })
}

/* --- Preload Handlers --- */
function preloadAsset(item) {
  return new Promise((resolve, reject) => {
    if (item.isVideo) {
      const vid = document.createElement('video')
      vid.className = 'bg-item bg-video'
      vid.preload = 'auto'
      vid.muted = true
      vid.playsInline = true
      vid.loop = true
      vid.setAttribute('playsinline', '')
      vid.setAttribute('muted', '')

      const finish = () => {
        item._preloaded = true
        item._element = vid
        if (preloadPool.value) preloadPool.value.appendChild(vid)
        resolve(item.src)
      }

      vid.onloadeddata = finish
      vid.onerror = (e) => reject({ src: item.src, error: e })
      vid.src = item.src
      vid.load()
    } else {
      const img = new Image()
      img.onload = () => resolve(item.src)
      img.onerror = (e) => reject({ src: item.src, error: e })
      img.src = item.src
    }
  })
}

function schedulePreload(tasks) {
  if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
    requestIdleCallback(() => tasks.forEach(fn => fn()))
  } else {
    setTimeout(() => tasks.forEach(fn => fn()), 50)
  }
}

function preloadRange(startIndex, count) {
  if (!state.items.length || count <= 0) return
  const tasks = []
  for (let i = 0; i < count; i++) {
    const idx = (startIndex + i) % state.items.length
    const item = state.items[idx]
    if (item && !item._preloaded) {
      tasks.push(async () => {
        try {
          await preloadAsset(item)
          item._preloaded = true
          // if this is the slide immediately after current, keep it playing
          const nextIdx = (state.index + 1) % state.items.length
          if (idx === nextIdx && item._element) {
            item._element.play().catch(() => {})
          }
        } catch (err) {
          item._preloaded = false
          console.error('Asset preload failed:', err)
        }
      })
    }
  }
  schedulePreload(tasks)
}



/* --- Loading Assets --- */
async function loadAssetsFromRepo(url) {
  if (!url || typeof url !== 'string') throw new Error('Invalid repo URL')

  state.loading = true
  state.error = null

  try {
    const base = url.replace(/\/+$/, '')
    let list = []

    try {
      list = await fetchManifest(`${base}/manifest.json`)
    } catch (errManifest) {
      try {
        list = await fetchManifest(`${base}/index.json`)
      } catch (errIndex) {
        try {
          const maybe = JSON.parse(url)
          if (Array.isArray(maybe)) list = maybe
          else throw new Error('No manifest/index found and repoUrl is not a JSON array')
        } catch (errParse) {
          throw new Error('No manifest found at repo; provide manifest.json or pass an explicit list via setRepo')
        }
      }
    }

    let normalized = normalizeList(list || [])
    if (!Array.isArray(normalized)) normalized = []

    if (props.shuffle) {
      const shuffled = shuffleArray(normalized)
      normalized = Array.isArray(shuffled) && shuffled.length ? shuffled : normalized
    }

    // remove any preloaded elements from previous list
    if (preloadPool.value) preloadPool.value.innerHTML = ''
    state.items.forEach(it => { delete it._element; it._preloaded = false })

    state.items = normalized
    state.index = 0
    state.prevIndex = null
    activeLayer.value = 0

    // set initial source into active layer (use same helper to ensure play)
    if (state.items.length) {
      layerIndex.value[activeLayer.value] = 0
      layerIsVideo.value[activeLayer.value] = !!state.items[0].isVideo
      let ok = await prepareLayerForIndex(activeLayer.value, 0)
      if (!ok && state.items[0].isVideo && state.items.length > 1) {
        // try the next slide as fallback
        await changeTo(1)
      }
    }
    // also prepare the next slide in the hidden layer
    if (state.items.length > 1) {
      prepareLayerForIndex(1 - activeLayer.value, 1)
    }

    emit('loaded', { count: state.items.length })

    const preloadCount = Math.max(0, Math.min(props.preloadCount, Math.max(0, state.items.length - 1)))
    preloadRange(0, preloadCount)

    if (props.autoplay && state.items.length && !state.isPlaying) {
      startSlideshow()
    }
  } catch (err) {
    state.error = err && err.message ? err.message : String(err)
    emit('error', state.error)
    state.items = []
  } finally {
    state.loading = false
  }
}

/* --- Slideshow API --- */
function startSlideshow() {
  if (!state.items.length) return
  if (state.timerId) clearTimeout(state.timerId)
  state.isPlaying = true

  // use recursive timeout so we can await the async slide change before scheduling next
  const scheduleNext = async () => {
    if (!state.isPlaying) return
    await nextSlide()
    state.timerId = setTimeout(scheduleNext, Math.max(1000, props.interval))
  }

  scheduleNext()
}

function stopSlideshow() {
  if (state.timerId) {
    clearTimeout(state.timerId)
    state.timerId = null
  }
  state.isPlaying = false
  emit('pause')
}

function toggleSlideshow() {
  if (state.isPlaying) stopSlideshow()
  else startSlideshow()
}

// Fade to a specific opacity
function fadeTo(opacity = 1, duration = 600) {
  const el = rootEl.value;
  if (!el) return;

  el.style.transition = `opacity ${duration}ms ease`;
  el.style.opacity = opacity;

  fadeState.value = opacity;
}

async function toggleTemplate(duration = 600) {
  console.log('Toggling background interface visibility');
  const el = rootEl.value;
  
  if (!el) return;

  const target = fadeState.value === 1 ? 0 : 1;

  // ensure visibility when fading in
  if (target === 1) {
    el.style.visibility = '';
    el.style.pointerEvents = 'auto';
  }

  await fadeTo(target, duration); 

  // hide after transition completes when opacity reaches 0
  if (target === 0) {
    setTimeout(() => {
      if (el.style.opacity === '0' || fadeState.value === 0) {
        el.style.visibility = 'hidden';
        el.style.pointerEvents = 'none';
      }
    }, duration);
  }
}

// toggle header element and the live stickers together
function toggleHeaderStickers() {
  headerVisible.value = !headerVisible.value;
  if (stickerRef.value && typeof stickerRef.value.toggle === 'function') {
    stickerRef.value.toggle();
  }
}

async function showBackground(indexOrSrc) {
  if (!state.items.length) return
  let idx = -1
  if (typeof indexOrSrc === 'number') {
    idx = ((indexOrSrc % state.items.length) + state.items.length) % state.items.length
  } else {
    idx = state.items.findIndex(i => i.src === indexOrSrc)
  }
  if (idx === -1) return
  await changeTo(idx)
}

async function nextSlide() {
  if (!state.items.length) return
  const newIndex = (state.index + 1) % state.items.length
  await changeTo(newIndex)
}

async function prevSlide() {
  if (!state.items.length) return
  const newIndex = (state.index - 1 + state.items.length) % state.items.length
  await changeTo(newIndex)
}

async function setRepo(newRepoUrlOrList) {
  if (Array.isArray(newRepoUrlOrList)) {
    // clear any preloaded videos from previous repo
    if (preloadPool.value) preloadPool.value.innerHTML = ''
    state.items.forEach(it => { delete it._element; it._preloaded = false })

    const normalized = newRepoUrlOrList.map(i => {
      if (typeof i === 'string') return { src: i, alt: '', meta: {}, key: makeKey(i) }
      return { src: i.src || '', alt: i.alt || '', meta: i.meta || {}, key: makeKey(i.src || JSON.stringify(i)) }
    }).filter(i => i.src)
    state.items = props.shuffle ? shuffleArray(normalized) : normalized
    state.index = 0
    state.prevIndex = null
    activeLayer.value = 0
    if (state.items.length) {
      const first = state.items[0]
      layerIndex.value[activeLayer.value] = 0
      layerIsVideo.value[activeLayer.value] = !!first.isVideo
      let ok =  prepareLayerForIndex(activeLayer.value, 0)
      if (!ok && first.isVideo && state.items.length > 1) {
         changeTo(1)
      }
    }
    if (state.items.length > 1) {
      prepareLayerForIndex(1 - activeLayer.value, 1)
    }
    emit('loaded', { count: state.items.length })
    preloadRange(0, Math.min(props.preloadCount, state.items.length - 1))
    return
  }

  if (typeof newRepoUrlOrList === 'string' && newRepoUrlOrList.trim().length > 0) {
    const trimmed = newRepoUrlOrList.trim()
    if ((trimmed.startsWith('[') && trimmed.endsWith(']')) || trimmed.includes('","')) {
      try {
        const parsed = JSON.parse(trimmed)
        if (Array.isArray(parsed)) {
          setRepo(parsed)
          return
        }
      } catch (e) {}
    }
    loadAssetsFromRepo(newRepoUrlOrList).catch(err => console.error('setRepo error:', err))
    return
  }
}

/* --- UI Interactions & Watchers --- */
function bgStyle(src) {
  const safe = String(src).replace(/"/g, '\\"')
  return {
    backgroundImage: `url("${safe}")`,
    backgroundSize: 'cover',
    backgroundPosition: 'center center',
    backgroundRepeat: 'no-repeat'
  }
}

function shuffleArray(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().then(() => { isFullscreen.value = true }).catch(() => {})
  } else {
    document.exitFullscreen().then(() => { isFullscreen.value = false }).catch(() => {})
  }
}

function toggle() {
  uiVisible.value = !uiVisible.value
}

watch(() => state.index, (newIndex, oldIndex) => {
  if (typeof oldIndex !== 'number' || newIndex === oldIndex) return
  const len = Math.max(itemsLength.value, 1)
  const forward = ((oldIndex + 1) % len) === (newIndex % len)
  
  if (forward) {
    nextPulse.value = true
    setTimeout(() => (nextPulse.value = false), 260)
  } else {
    prevPulse.value = true
    setTimeout(() => (prevPulse.value = false), 260)
  }
})

// keep only the top video playing; pause anything that has fallen off the stack

watch(() => props.repoUrl, (newUrl) => {
  if (typeof newUrl === 'string' && newUrl.trim().length > 0) {
    setRepo(newUrl)
  }
}, { immediate: true })

onBeforeUnmount(() => {
  if (state.timerId) clearTimeout(state.timerId)
  if (state.abortController) {
    try { state.abortController.abort() } catch (e) {}
  }
})

/* --- Expose Component API --- */
defineExpose({
  startSlideshow,
  stopSlideshow,
  toggleSlideshow,
  showBackground,
  nextSlide,
  prevSlide,
  setRepo,
  toggle,
  toggleTemplate,
  getState: () => ({ ...state })
})
</script>

<style scoped>
/* ------------------------
   Background Styles 
------------------------ */
.bg-root {
  position: fixed;
  top: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  z-index: -9999;
  pointer-events: none;
}

.bg-root::after {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: auto;
  background: radial-gradient(
    circle,
    rgba(0, 0, 0, 0.11) 40%,
    rgba(0, 0, 0, 0.979) 100%
  );
  opacity: 0.75;
  animation: vignetteBreath 4s ease-in-out infinite alternate;
  z-index: 5;
}

@keyframes vignetteBreath {
  0% { opacity: 0.55; }
  100% { opacity: 0.9; }
}

.bg-stage {
  position: absolute;
  inset: 0;
  /* keep layers above the backdrop */
  z-index: 1;
}

/* simple black layer behind the actual background
   using a pseudo-element keeps markup clean */
.bg-stage::before {
  content: "";
  position: absolute;
  inset: 0;
  background: #000;
  z-index: -1;
}
.bg-stack {
  position: relative;
  width: 100%;
  height: 100%;
}
.bg-item {
  position: absolute;
  inset: 0;
  transition: opacity 800ms ease;
  opacity: 1;
  will-change: opacity;
  backface-visibility: hidden;
  transform: translateZ(0);
}

/* two fixed layers for crossfade */
.layerA, .layerB {
  position: absolute;
  inset: 0;
  opacity: 0;
  transition: opacity 800ms ease;
}
.layerA.active, .layerB.active {
  opacity: 1;
}

/* Specific styling required to make video act like background-size: cover */
.bg-video {
  object-fit: cover;
  width: 100%;
  height: 100%;
  backface-visibility: hidden;
  /* force high-quality scaling, especially on WebKit-based browsers */
  image-rendering: -webkit-optimize-contrast;
  -webkit-transform: translateZ(0);
}

.bg-fade-enter-from,
.bg-fade-leave-to {
  opacity: 0;
}
.bg-fade-enter-active,
.bg-fade-leave-active {
  transition: opacity 800ms ease;
}

/* ------------------------
   Interface Styles 
------------------------ */
.effect-toggle-panel {
  --panel-bg: rgba(18, 18, 18, 0.95);
  --accent: #4cd964;
  --text-dim: rgba(255, 255, 255, 0.6);

  position: fixed !important;
  left: 50% !important;
  bottom: 110px !important;
  transform: translateX(-50%) translateY(20px);
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transition: opacity 0.3s ease, transform 0.3s cubic-bezier(0.2, 0.9, 0.2, 1), visibility 0.3s;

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
  font-family: system-ui, -apple-system, sans-serif;
  z-index: 2147483646;
}

.effect-toggle-panel.visible {
  opacity: 1;
  visibility: visible;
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
  position: relative;
  z-index: 10;
}

.ui-header {
  display: flex;
  align-items: center;
  padding: 6px 2px 8px 2px;
  border-bottom: 1px solid rgba(255,255,255,0.04);
}
.ui-header h4 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}

.controls {
  display: flex;
  gap: 10px;
  padding: 6px 2px;
  justify-content: center;
}

.btn {
  background: rgba(255,255,255,0.06);
  border: 1px solid rgba(255,255,255,0.04);
  color: #fff;
  padding: 8px 12px;
  border-radius: 10px;
  cursor: pointer;
  font-size: 13px;
  font-weight: 600;
  transition: all 0.18s ease;
  backdrop-filter: blur(2px);
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.btn:hover:not(:disabled) { 
  background: rgba(255,255,255,0.12);
  transform: translateY(-1px); 
}

.btn.small {
  padding: 6px 10px;
  font-size: 12px;
}

.play-btn {
  min-width: 84px;
  justify-content: center;
}

.ui-footer {
  display: flex;
  gap: 12px;
  justify-content: center;
  padding-top: 8px;
  border-top: 1px solid rgba(255,255,255,0.04);
}

.btn[disabled] {
  opacity: 0.3;
  cursor: not-allowed;
}

.bg-list-toggle-wrapper { position: relative; }

.bg-list-dropdown {
  position: absolute;
  bottom: 110%;
  left: 0;
  background: var(--panel-bg);
  border-radius: 12px;
  border: 1px solid rgba(255,255,255,0.1);
  box-shadow: 0 10px 30px rgba(0,0,0,0.5);
  z-index: 100;
  max-height: 250px;
  overflow-y: auto;
  min-width: 180px;
  padding: 6px;
}

.bg-list-dropdown::-webkit-scrollbar {
  width: 6px;
}

.bg-list-dropdown::-webkit-scrollbar-track {
  background: transparent;
}

.bg-list-dropdown::-webkit-scrollbar-thumb {
  background: linear-gradient(
    to bottom,
    rgba(76, 137, 217, 0.6),
    rgba(74, 19, 126, 0.2)
  );
  border-radius: 10px;
}

.bg-list-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px;
  border-radius: 8px;
  cursor: pointer;
}
.bg-list-item:hover { background: rgba(255,255,255,0.05); }
.bg-list-item.active {
  background: linear-gradient(90deg, rgba(76,217,100,0.08), transparent);
  border-color: rgba(76,217,100,0.2);
}

/* Replaced direct img selector to support both img and video thumbnails */
.bg-list-item .thumb { 
  width: 40px; 
  height: 24px; 
  border-radius: 4px; 
  object-fit: cover; 
}

/* when we don't use real video elements we can render a placeholder */
.video-thumb {
  position: relative;
  width: 40px;
  height: 24px;
  border-radius: 4px;
  background-size: cover;
  background-position: center center;
  background-color: #222;
  display: flex;
  align-items: center;
  justify-content: center;
  color: rgba(255,255,255,0.7);
  font-size: 10px;
}
.video-thumb .video-icon {
  pointer-events: none;
}
.bg-list-item .title { font-size: 12px; color: #fff; }

html, body, #app, #app-wrapper {
  height: 100%;
  margin: 0;
  padding: 0;
  box-sizing: border-box;
  overflow: hidden; /* ensure no scrollbars from body */
}

/* Fullscreen header using fixed positioning */
.header {
  position: fixed;
  inset: 0;               /* top:0; right:0; bottom:0; left:0; */
  display: flex;
  justify-content: center;
  align-items: center;
  text-align: center;
  z-index: 50;
  pointer-events: none;   /* set to none only if you want clicks to pass through */
  transition: opacity 600ms ease;
  opacity: 1;
}

.header.hidden {
  opacity: 0;
  pointer-events: none;
}

:root {
  --glass-tint: rgba(255, 255, 255, 0.12); /* Doubled opacity */
  --accent-1: rgba(120, 95, 255, 0.6);   /* High saturation */
  --accent-2: rgba(0, 200, 255, 0.5);    /* High saturation */
  --outline: rgba(255, 255, 255, 0.3);
  --shadow: rgba(2, 6, 23, 0.8);         /* Darker shadow */
}

/* SINGLE CLASS: .glass-bg
   Combined base styles, shimmer backgrounds, and multi-animations.
*/
.glass-bg {
  /* Layout & Positioning */
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  
  /* RESPONSIVE FIX 1: Flexible Width & Height */
  width: var(--w, min(90%, 900px));
  /* Height now scales down on mobile so the "pill" curves don't swallow the text */
  height: var(--h, clamp(120px, 22vw, 250px)); 
  
  /* RESPONSIVE FIX 2: Internal "Safe Zone" Padding */
  /* This prevents the SVG from touching the deep curves of the border-radius */
  padding-inline: clamp(30px, 10vw, 80px);
  box-sizing: border-box;
  
  /* RESPONSIVE FIX 3: Flex Centering */
  display: flex;
  align-items: center;
  justify-content: center;

  /* Shape & Containment */
  border-radius: 9999px; /* Maintains the pill shape */
  overflow: hidden;
  z-index: 10;
  isolation: isolate;
  pointer-events: auto;

  /* Glass Background & Shimmer */
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.1), rgba(255, 255, 255, 0.05)),
    linear-gradient(90deg, 
      rgba(255, 255, 255, 0.00) 0%, 
      rgba(255, 255, 255, 0.4) 50%, 
      rgba(255, 255, 255, 0.00) 100%),
    var(--glass-tint, rgba(255, 255, 255, 0.05)); /* Fallback added */
  background-size: auto, 200% 100%, auto;
  background-position: 0% 0%, -100% 0%, 0 0;

  /* Border & Depth */
  border: 2px solid rgba(255, 255, 255, 0.2);
  box-shadow: 
    0 40px 80px var(--shadow, rgba(0, 0, 0, 0.3)), 
    inset 0 2px 0 rgba(255, 255, 255, 0.2);

  /* Glass Effect */
  -webkit-backdrop-filter: blur(20px) saturate(180%) brightness(1.1);
  backdrop-filter: blur(20px) saturate(180%) brightness(1.1);

  /* Animation Trigger */
  animation: 
    /* shimmer-bg 3s linear infinite, */
    float-pill 6s ease-in-out infinite;
}

/* Ensure the SVG component inside respects the container's height */
.glass-bg > .handwritten-text {
  width: 100%;
  height: 100%;
}

/* Internal Animated Blobs (Potency Increased) */
.glass-bg::before {
  content: "";
  position: absolute;
  inset: -50%;
  z-index: 0;
  background:
    radial-gradient(50% 50% at 20% 30%, var(--accent-1) 0%, transparent 70%),
    radial-gradient(60% 60% at 80% 70%, var(--accent-2) 0%, transparent 70%);
  filter: blur(25px); /* Lower blur makes colors more "potant" and visible */
  mix-blend-mode: screen;
  opacity: 1;
  animation: liquid-flow 6s infinite alternate ease-in-out;
  pointer-events: none;
}

/* Top Glossy Highlight (Potency Increased) */
.glass-bg::after {
  content: "";
  position: absolute;
  left: 5%;
  top: 5%;
  width: 90%;
  height: 40%;
  z-index: 2;
  border-radius: 9999px;
  background: linear-gradient(180deg, 
    rgba(255, 255, 255, 0.6) 0%, 
    rgba(255, 255, 255, 0.1) 40%, 
    rgba(255, 255, 255, 0) 80%);
  filter: blur(4px);
  mix-blend-mode: overlay;
  opacity: 0.9;
  animation: gloss-shift 4s infinite ease-in-out;
  pointer-events: none;
}

/* --- HIGH POTENCY ANIMATIONS --- */

/* 1. Floating & Pulsing Shadow (Replacing Hover) */
@keyframes float-pill {
  0%, 100% { 
    transform: translate(-50%, -50%) scale(1);
    box-shadow: 0 40px 80px var(--shadow);
  }
  50% { 
    transform: translate(-50%, -65%) scale(1.05); /* Aggressive lift and scale */
    box-shadow: 0 90px 130px rgba(2, 6, 23, 0.9); /* Deep shadow expansion */
  }
}

/* 2. Color Liquid Flow */
@keyframes liquid-flow {
  0% { 
    transform: rotate(0deg) scale(1) translate(-10%, -10%); 
    filter: blur(25px) hue-rotate(0deg); 
  }
  50% { 
    transform: rotate(15deg) scale(1.4) translate(10%, 10%); 
    filter: blur(15px) hue-rotate(180deg); /* Full spectrum shift */
  }
  100% { 
    transform: rotate(-15deg) scale(1) translate(-10%, -10%); 
    filter: blur(25px) hue-rotate(-180deg); 
  }
}

/* 3. Gloss Slide */
@keyframes gloss-shift {
  0%, 100% { transform: translateX(-5%) skewX(-10deg); opacity: 0.9; }
  50% { transform: translateX(5%) skewX(-20deg); opacity: 0.3; }
}

/* 4. Shimmer Slide */
@keyframes shimmer-bg {
  0% { background-position: 0% 0%, -100% 0%, 0 0; }
  100% { background-position: 0% 0%, 200% 0%, 0 0; }
}

</style>