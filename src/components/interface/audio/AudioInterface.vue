<template>
  <div
    class="audio-wrapper"
    :class="{ visible: showUI }"
  >
    <div class="audio-player" role="region" aria-label="Audio player">
      <div class="left">
        <div class="meta">
          <div class="title">{{ current?.title || 'No track' }}</div>
          <div class="artist">{{ current?.artist || '' }}</div>
        </div>
      </div>

      <div class="center">
        <div class="controls">
          <button @click="toggleShuffle" :class="{ active: state.shuffle }">
            <span class="icon">🔀</span>
          </button>
          <button @click="api.previous" >
            <span class="icon">⏮</span>
          </button>
          <button @click="togglePlayPause" class="play">
            <span v-if="!state.playing">▶</span>
            <span v-else>⏸</span>
          </button>
          <button @click="api.next" >
            <span class="icon">⏭</span>
          </button>
          <button @click="toggleRepeat" :class="{ active: state.repeat !== 'off' }" >
            <span class="icon">🔁</span>
          </button>
        </div>

        <div class="progress" @click="seekFromClick">
          <div class="bar">
            <div class="buffer" :style="{ width: bufferedPct + '%' }"></div>
            <div class="played" :style="{ width: playedPct + '%' }"></div>
          </div>
          <div class="time">
            <span>{{ formatTime(state.position) }}</span>
            <span>{{ formatTime(state.duration) }}</span>
          </div>
        </div>
      </div>

      <div class="right">
        <div class="volume-container">
          <button 
            @click="api.toggleMute" 
            class="mute-btn" 
            :class="{ isMuted: state.muted }" 
            :aria-pressed="state.muted"
          >
            {{ state.muted ? '🔇' : '🔊' }}
          </button>
          <div class="volume-slider-wrapper">
            <input 
              type="range" 
              min="0" 
              max="1" 
              step="0.01" 
              v-model.number="localVolume" 
              @input="onVolumeChange" 
              class="modern-slider"
              :style="{ '--val': localVolume * 100 + '%' }"
            />
          </div>
        </div>
        
        <div class="playlist-wrapper">
          <button 
            class="list-btn" 
            :class="{ active: showList }" 
            @click="showList = !showList" 
          >
            <span class="icon">☰</span>
          </button>

          <transition name="dropdown">
            <div v-if="showList" class="playlist-dropdown">
              <div class="playlist-header">Playlist</div>
              <div class="playlist-scroll">
                <div
                  v-for="(t, i) in state.playlist"
                  :key="t.id || i"
                  class="item"
                  :class="{ active: i === state.currentIndex }"
                  @click="api.playIndex(i)"
                >
                  <div class="item-info">
                    <div class="t-title">{{ t.title }}</div>
                    <div class="t-meta">{{ t.meta?.filename || 'Unknown Source' }}</div>
                  </div>
                  <div v-if="i === state.currentIndex" class="playing-indicator">
                    <div class="dot"></div>
                  </div>
                </div>
              </div>
            </div>
          </transition>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
// ... [Retain all your existing Script Setup logic exactly as is] ...
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import AudioPlayer from './AudioPlayer.js';

const props = defineProps({
  repoUrl: { type: [String, Array], required: true },
  autoplay: { type: Boolean, default: false },
  shuffle: { type: Boolean, default: true },
  repeat: { type: String, default: 'on' },
});

const showUI = ref(false);
const showList = ref(false);
const localVolume = ref(0.8);

const { state, api } = AudioPlayer(props.repoUrl, {
  autoplay: false,
  shuffle: props.shuffle,
  repeat: props.repeat,
  initialVolume: 0.8,
  prefetch: true,
});

globalThis.backgroundAudioManager = { state, api };

const current = computed(() => state.playlist[state.currentIndex] || null);
const playedPct = computed(() => (state.duration ? (state.position / state.duration) * 100 : 0));
const bufferedPct = computed(() => (state.duration ? (state.buffered / state.duration) * 100 : 0));

function formatTime(s) {
  if (!s || isNaN(s)) return '0:00';
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60).toString().padStart(2, '0');
  return `${m}:${sec}`;
}

function togglePlayPause() {
  state.playing ? api.pause() : api.play();
}

function toggleShuffle() {
  api.toggleShuffle && api.toggleShuffle();
}

function toggleRepeat() {
  const next = state.repeat === 'off' ? 'all' : state.repeat === 'all' ? 'one' : 'off';
  api.setRepeat && api.setRepeat(next);
}

function onVolumeChange() {
  const v = Math.max(0, Math.min(1, Number(localVolume.value || 0)));
  localVolume.value = v;
  api.setVolume && api.setVolume(v);
}

function seekFromClick(e) {
  const rect = e.currentTarget.getBoundingClientRect();
  const pct = (e.clientX - rect.left) / rect.width;
  api.seek && api.seek(pct * (state.duration || 0));
}

watch(() => state.volume, (newVol) => {
  if (typeof newVol === 'number' && Math.abs(newVol - localVolume.value) > 0.01) {
    localVolume.value = newVol;
  }
});

watch(() => props.repoUrl, (v) => {
  if (v && api.loadManifest) api.loadManifest(v);
});

const unlocked = ref(false);
let boundUnlockHandlers = [];

async function waitForReady(timeout = 10000) {
  const start = performance.now();
  while (!state.ready && performance.now() - start < timeout) {
    await new Promise(r => setTimeout(r, 50));
  }
  return state.ready;
}

function getAudioEl() {
  return (api.getAudioElement && api.getAudioElement()) || null;
}

async function attemptMutedAutoplay() {
  const audioEl = getAudioEl();
  if (!audioEl) return false;
  if (!state.ready) {
    const ready = await waitForReady();
    if (!ready) return false;
  }
  const prevMuted = audioEl.muted;
  const prevVolume = typeof state.volume === 'number' ? state.volume : 1;
  try {
    audioEl.muted = true;
    api.setVolume && api.setVolume(prevVolume);
    await api.play();
    return true;
  } catch {
    audioEl.muted = prevMuted;
    return false;
  }
}

async function tryAutoplay() {
  if (unlocked.value) return true;
  await waitForReady();
  const audioEl = getAudioEl();
  if (state.playing || (audioEl && !audioEl.paused)) {
    unlocked.value = true;
    removeUnlockListeners();
    return true;
  }
  const mutedSucceeded = await attemptMutedAutoplay();
  if (mutedSucceeded) {
    const unmuteHandler = () => {
      try {
        const el = getAudioEl();
        if (el) {
          el.muted = false;
          api.setVolume && api.setVolume(localVolume.value ?? state.volume ?? 0.8);
          el.play().catch(() => {});
        }
      } catch {}
      removeUnlockListeners();
      unlocked.value = true;
    };
    window.addEventListener('pointerdown', unmuteHandler, { once: true });
    boundUnlockHandlers.push({ ev: 'pointerdown', handler: unmuteHandler });
    unlocked.value = true;
    return true;
  }
  addUnlockListeners();
  return false;
}

function addUnlockListeners() {
  if (unlocked.value) return;
  if (boundUnlockHandlers.length) return;
  const handler = async () => {
    try {
      await waitForReady();
      const mutedOk = await attemptMutedAutoplay();
      if (!mutedOk) {
        try { await api.play(); } catch {}
      }
      const el = getAudioEl();
      if (state.playing || (el && !el.paused)) {
        unlocked.value = true;
      }
    } catch {}
    removeUnlockListeners();
  };
  ['pointerdown', 'keydown', 'touchstart'].forEach(ev => {
    window.addEventListener(ev, handler, { once: true });
    boundUnlockHandlers.push({ ev, handler });
  });
}

function removeUnlockListeners() {
  boundUnlockHandlers.forEach(({ ev, handler }) => {
    try { window.removeEventListener(ev, handler); } catch (e) {}
  });
  boundUnlockHandlers = [];
}

onBeforeUnmount(() => { removeUnlockListeners(); });

onMounted(async () => {
  await nextTick();
  if (props.repoUrl && api.loadManifest && !state.ready) {
    try { await api.loadManifest(props.repoUrl); } catch {}
  }
  if (props.autoplay) {
    try { await tryAutoplay(); } catch {}
  }
});

watch(() => props.autoplay, async (val) => {
  if (val) {
    try { await tryAutoplay(); } catch {}
  } else {
    removeUnlockListeners();
    if (state.playing) api.pause && api.pause();
  }
});

watch(() => props.repoUrl, async (v, oldV) => {
  if (!v) return;
  try {
    await api.loadManifest && api.loadManifest(v);
    if (props.autoplay) {
      try { await tryAutoplay(); } catch {}
    }
  } catch {}
});

function toggle(force) {
  if (typeof force === 'boolean') showUI.value = force;
  else showUI.value = !showUI.value;
}

defineExpose({ toggle, showUI, api, state });

try { if (api && typeof api === 'object') api.toggle = toggle; } catch {}
</script>

<style scoped>
/* ------------------------------------------------------------
   CORE WRAPPER (Retained Logic)
------------------------------------------------------------ */
.audio-wrapper {
  --panel-bg: rgba(18, 18, 18, 0.95);
  --accent: #4cd964;
  --text-dim: rgba(255, 255, 255, 0.5);
  --glass: blur(20px) saturate(160%);

  position: fixed;
  left: 50%;
  bottom: 110px;
  transform: translateX(-50%) translateY(20px);
  min-width: 340px;
  max-width: 760px;
  padding: 12px 20px;
  border-radius: 24px;
  /* backdrop-filter: blur(18px) saturate(120%); */
  /* -webkit-backdrop-filter: blur(18px) saturate(120%); */
  box-shadow: 0 30px 60px rgba(0, 0, 0, 0.4), inset 0 0 0 1px rgba(255, 255, 255, 0.1);
  background: var(--panel-bg);
  color: #fff;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  opacity: 0;
  transition: opacity 0.4s cubic-bezier(0.16, 1, 0.3, 1), transform 0.4s cubic-bezier(0.16, 1, 0.3, 1);
  pointer-events: none;
  visibility: hidden;
  z-index: 10000;
}

.audio-wrapper.visible {
  opacity: 1;
  transform: translateX(-50%) translateY(0px);
  pointer-events: auto;
  visibility: visible;
  animation: floatUp 3s ease-in-out infinite alternate;
}

@keyframes floatUp {
  from { transform: translateX(-50%) translateY(0px); }
  to { transform: translateX(-50%) translateY(-4px); }
}

.audio-player {
  display: flex;
  align-items: center;
  gap: 20px;
  width: 100%;
}

/* ------------------------------------------------------------
   LEFT META
------------------------------------------------------------ */
.left { min-width: 180px; flex-shrink: 0; }
.meta .title { font-weight: 600; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.meta .artist { font-size: 12px; color: var(--text-dim); margin-top: 2px; }

/* ------------------------------------------------------------
   CENTER CONTROLS & PROGRESS
------------------------------------------------------------ */
.center { flex: 1; display: flex; flex-direction: column; gap: 12px; }
.controls { display: flex; align-items: center; gap: 12px; justify-content: center; }

.controls button, .list-btn {
  background: transparent;
  border: none;
  color: #fff;
  cursor: pointer;
  padding: 8px;
  border-radius: 50%;
  transition: all 0.2s ease;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0.7;
}

.controls button:hover, .list-btn:hover { opacity: 1; background: rgba(255,255,255,0.1); }
.controls button.active, .list-btn.active { color: var(--accent); opacity: 1; }

.play {
  background: #fff !important;
  color: #000 !important;
  width: 40px;
  height: 40px;
  opacity: 1 !important;
  font-size: 16px;
  box-shadow: 0 4px 12px rgba(255,255,255,0.2);
}

.progress { width: 100%; cursor: pointer; }
.bar { position: relative; height: 4px; background: rgba(255,255,255,0.1); border-radius: 2px; overflow: hidden; transition: height 0.2s; }
/* .progress:hover .bar { height: 6px; } */
.buffer { position: absolute; background: rgba(255,255,255,0.1); height: 100%; }
.played { position: absolute; background: #fff; height: 100%; box-shadow: 0 0 10px rgba(255,255,255,0.5); }
.time { display: flex; justify-content: space-between; font-size: 10px; color: var(--text-dim); margin-top: 6px; font-variant-numeric: tabular-nums; }

/* ------------------------------------------------------------
   RIGHT SIDE: VOLUME (MODERN)
------------------------------------------------------------ */
.right { display: flex; align-items: center; gap: 12px; }
.volume-container { display: flex; align-items: center; gap: 6px; background: rgba(255,255,255,0.05); padding: 4px 10px; border-radius: 20px; }

.mute-btn {
  background: transparent; border: none; cursor: pointer; font-size: 14px; padding: 0;
  transition: transform 0.2s;
}
.mute-btn.isMuted { color: #ff453a; transform: scale(1.1); }

.volume-slider-wrapper { width: 80px; display: flex; align-items: center; }

.modern-slider {
  -webkit-appearance: none;
  width: 100%;
  height: 4px;
  background: rgba(255,255,255,0.1);
  border-radius: 2px;
  outline: none;
  background-image: linear-gradient(var(--accent), var(--accent));
  background-size: var(--val) 100%;
  background-repeat: no-repeat;
  cursor: pointer;
}

.modern-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  height: 12px;
  width: 12px;
  border-radius: 50%;
  background: #fff;
  cursor: pointer;
  box-shadow: 0 0 5px rgba(0,0,0,0.3);
  opacity: 0;
  transition: opacity 0.2s;
}

.volume-container:hover .modern-slider::-webkit-slider-thumb { opacity: 1; }

/* ------------------------------------------------------------
   PLAYLIST DROPDOWN (MODERN)
------------------------------------------------------------ */
.playlist-wrapper { position: relative; }

.playlist-dropdown {
  position: absolute;
  bottom: calc(100% + 20px);
  right: -10px;
  width: 280px;
  background: var(--panel-bg);
  backdrop-filter: blur(18px) saturate(120%);
  -webkit-backdrop-filter: blur(18px) saturate(120%);
  border-radius: 20px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  box-shadow: 0 20px 40px rgba(0,0,0,0.5);
  overflow: hidden;
  z-index: 10001;
  transform-origin: bottom right;
}

.playlist-header {
  padding: 15px 20px 10px;
  font-size: 12px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 1px;
  color: var(--text-dim);
  border-bottom: 1px solid rgba(255,255,255,0.05);
}

.playlist-scroll { max-height: 320px; overflow-y: auto; padding: 8px; }

/* Custom Scrollbar */
.playlist-scroll::-webkit-scrollbar { width: 4px; }
.playlist-scroll::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 10px; }

.item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  border-radius: 12px;
  cursor: pointer;
  transition: background 0.2s;
  margin-bottom: 2px;
}

.item:hover { background: rgba(255,255,255,0.05); }
.item.active { background: rgba(76, 217, 100, 0.1); }

.item-info { flex: 1; overflow: hidden; }
.t-title { font-size: 13px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.t-meta { font-size: 11px; color: var(--text-dim); margin-top: 2px; }

.playing-indicator .dot {
  width: 6px; height: 6px; background: var(--accent); border-radius: 50%;
  box-shadow: 0 0 8px var(--accent);
}

/* Transitions */
/* .dropdown-enter-active { animation: dropdown-in 0.3s cubic-bezier(0.16, 1, 0.3, 1); }
.dropdown-leave-active { animation: dropdown-in 0.2s cubic-bezier(0.16, 1, 0.3, 1) reverse; } */

@keyframes dropdown-in {
  from { opacity: 0; transform: translateY(10px) scale(0.95); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}

/* Mobile Tweaks */
@media (max-width: 600px) {
  .audio-wrapper { min-width: 90%; bottom: 20px; }
  .left { display: none; }
  .volume-slider-wrapper { width: 60px; }
}
</style>