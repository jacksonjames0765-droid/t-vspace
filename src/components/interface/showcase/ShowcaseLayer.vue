<template>
    <Teleport to="body">
        <div class="cinematic-showcase" aria-hidden="false">
            <StarOverlay ref="starsOverlay" class="stars-overlay" />
            <StarsCanvas ref="starsCanvas" class="stars-canvas" />
            
            <textGenerator ref="textGen" class="text-layer" />

            <div class="controls" v-if="showControls">
              <button @click="start">Start</button>
              <button @click="stop">Stop</button>
              <button @click="cancel">Cancel</button>
            </div>
        </div>
    </Teleport>
</template>

<script setup>
/**
 * CinematicShowcase.vue
 *
 * Uses the provided modules (guessed APIs) to create a cinematic showcase with:
 * - transitionScreen (lazy init, show/hide)
 * - backgroundAudioManager (pause/resume host music)
 * - musicHandler (load/play cinematic music)
 * - StarAnimation (canvas-based star visuals)
 * - textGenerator (procedural text layer)
 *
 * Exposed API: start(), stop(), cancel()
 */

import { ref, onMounted, onBeforeUnmount, nextTick, defineExpose } from 'vue';

import transitionScreen from './TransitionHandler.js';
import StarsCanvas from './StarsCanvas.vue';
import musicHandler from './MusicHandler.js';
import textGenerator from './ProceduralTextLayer.vue';
import StarAnimation from './StarAnimation.js';
import StarOverlay from './StarOverlay.vue';
import { mouseEffects } from '@/components/mouseEffects.js'
import {useLyricScheduler} from './LyricScheduler.js'

// ----------------------------- Configuration -----------------------------
const PHASES = {
  PHASE_1_START: 14,  // Phase 1: Gentle starfield with slow twinkling stars 
  PHASE_1_END: 60,   // indefinite but we transition to phase 2

  PHASE_2_START: 74, // Phase 2: Neon screen gradient changees
  PHASE_2_END: 80,   // indefinite but we transition to phase 3

  PHASE_3_START: 90, // Phase 3: Exploding stars with bursts of light
  PHASE_3_END: 110,   // indefinite but we transition to phase 4

  PHASE_4_START: 108, // Phase 4: Constellation collage with calmer visuals
  PHASE_4_END: 160,   // last phase before finale, we can linger here until audio ends or transition to phase 5 for a final flourish

  PHASE_5_START: 205, // Phase 5: Final phase with special effects
  PHASE_5_END: 210,   // clear end point for cinematic but we also end on audio end
};

const backgroundAudioManager = globalThis.backgroundAudioManager;

// Provide a place for integrator to supply the lyrics text or a function that returns it.
let lyricsSource = null;

// ----------------------------- Reactive refs -----------------------------
const starsCanvas = ref(null);
const textGen = ref(null);
const starsOverlay = ref(null);

// FIX: Ref for the audio element to be passed to the scheduler
const audioRef = ref(null);

let starAnim = null; // instance of StarAnimation
let explodingStarAnim = null;
let audioEl = null;  // audio element used by musicHandler
let hostAudioWasPlaying = false; // whether backgroundAudioManager had audio playing before cinematic
let timeUpdateHandler = null;
let phaseState = ref(0); // 0 = not started, 1 = phase1, 2 = phase2, 3 = phase3, 99 = ended

// Reactive state for CSS pointer-events
const pointerEventsState = ref('none');

const showControls = false; // set true for debug controls

// ----------------------------- Scheduler Initialization (FIX) -----------------------------
// Initialize the scheduler in setup scope to correctly register lifecycle hooks.
const lyricScheduler = useLyricScheduler({
  textGenRef: textGen,
  audioRef: audioRef, // Pass the ref wrapper
  debug: false,            
  enforceSequential: true 
});

// ----------------------------- Helpers -----------------------------

/**
 * Safely reset extreme CSS styles applied during Phase 2
 */
function resetOverlayStyles() {
  if (starsOverlay.value) {
    const el = starsOverlay.value.$el || starsOverlay.value;
    if (el) {
      el.getAnimations().forEach(animation => animation.cancel());
      el.style.background = '';
      el.style.mixBlendMode = '';
      el.style.position = '';
      el.style.inset = '';
      el.style.pointerEvents = '';
      el.style.zIndex = '';
    }
  }
}

/**
 * Safely initialize transitionScreen if not already initialized.
 */
async function ensureTransitionInit(opts = {}) {
  try {
    if (transitionScreen && typeof transitionScreen.init === 'function') {
      await transitionScreen.init(opts);
    } else if (transitionScreen && typeof transitionScreen.createTransitionScreen === 'function') {
      await transitionScreen.createTransitionScreen(opts);
    }
  } catch (err) {
    console.warn('transitionScreen init failed (continuing without overlay):', err);
  }
}

/**
 * Pause host background audio (if any) using backgroundAudioManager API.
 */
async function pauseHostAudioIfPlaying() {
  try {
    if (!backgroundAudioManager) return false;
    if (typeof backgroundAudioManager.api.getAudioElement === 'function') {
      const el = backgroundAudioManager.api.getAudioElement();
      if (el && !el.paused) {
        hostAudioWasPlaying = true;
        if (typeof backgroundAudioManager.api.pause === 'function') {
          await backgroundAudioManager.api.pause();
        } else {
          el.pause();
        }
        return true;
      }
    } else if (typeof backgroundAudioManager.api.pause === 'function') {
      await backgroundAudioManager.api.pause();
      hostAudioWasPlaying = true;
      return true;
    }
  } catch (err) {
    console.warn('Failed to pause host audio:', err);
  }
  hostAudioWasPlaying = false;
  return false;
}

/**
 * Resume host background audio if it was playing before cinematic started.
 */
async function resumeHostAudioIfNeeded() {
  try {
    if (!hostAudioWasPlaying) return;
    if (!backgroundAudioManager) return;
    if (typeof backgroundAudioManager.api.play === 'function') {
      await backgroundAudioManager.api.play();
    } else if (typeof backgroundAudioManager.api.getAudioElement === 'function') {
      const el = backgroundAudioManager.api.getAudioElement();
      if (el && el.paused) await el.play().catch(() => {});
    }
  } catch (err) {
    console.warn('Failed to resume host audio:', err);
  } finally {
    hostAudioWasPlaying = false;
  }
}

/**
 * Start cinematic music using musicHandler.
 */
/**
 * Start cinematic music using musicHandler.
 */
async function startCinematicMusic(musicUrl) {
  if (!musicHandler) return null;
  try {
    if (typeof musicHandler.load === 'function') {
      // 1. Load the music. 
      // We change autoplay to false so we can manually reset the time before playing.
      await musicHandler.load(musicUrl, { autoplay: false, loop: false });

      // 2. Acquire the audio element reference
      if (typeof musicHandler.getAudioElement === 'function') {
        audioEl = musicHandler.getAudioElement();
      } else if (musicHandler._audio) {
        audioEl = musicHandler._audio;
      } else {
        audioEl = document.querySelector('audio[data-cinematic-music]') || null;
      }

      // 3. Reset time to 0 to ensure it starts from the beginning

      if (audioEl) {
        audioEl.currentTime = 0;
      }

      // 4. Play the music
      if (typeof musicHandler.play === 'function') {
        await musicHandler.play().catch(() => {});
      }
    } else {
      // Fallback logic if 'load' is not implemented
      if (typeof musicHandler.play === 'function') {
        await musicHandler.play();
      }
      audioEl = musicHandler._audio || null;
      
      // Reset time in fallback scenario as well
      if (audioEl) audioEl.currentTime = 0;
    }
  } catch (err) {
    console.warn('musicHandler failed to start music:', err);
  }
  return audioEl;
}
/**
 * Stop cinematic music and unload if possible.
 */
async function stopCinematicMusic() {
  try {
    if (!musicHandler) return;
    if (typeof musicHandler.pause === 'function') await musicHandler.pause();
    if (typeof musicHandler.unload === 'function') await musicHandler.unload();
  } catch (err) {
    console.warn('Failed to stop cinematic music:', err);
  }
}

/**
 * Attach timeupdate listener to audio element to manage phases.
 */
function attachAudioTimeListener() {
  if (!audioEl) return;
  
  // Remove existing to prevent duplicates
  if (timeUpdateHandler && audioEl.removeEventListener) {
    audioEl.removeEventListener('timeupdate', timeUpdateHandler);
  }

  timeUpdateHandler = () => {
    const t = audioEl.currentTime || 0;
    handleTimeUpdate(t);
  };
  
  audioEl.addEventListener('timeupdate', timeUpdateHandler);
  
  // FIX: Attach the 'ended' listener so the cinematic stops when the song finishes
  audioEl.addEventListener('ended', onAudioEnded);
}

/**
 * Detach audio listeners
 */
function detachAudioTimeListener() {
  if (!audioEl) return;
  
  if (timeUpdateHandler && audioEl.removeEventListener) {
    audioEl.removeEventListener('timeupdate', timeUpdateHandler);
  }
  
  // FIX: Detach the 'ended' listener
  audioEl.removeEventListener('ended', onAudioEnded);
  
  timeUpdateHandler = null;
}

/**
 * Handle audio time updates and switch phases accordingly.
 */
function handleTimeUpdate(seconds) {
  if (phaseState.value >= 99) return;
  // console.log(`Audio time update: ${seconds.toFixed(2)}s, current phase: ${phaseState.value}`);
  if (seconds < PHASES.PHASE_1_END && seconds >= PHASES.PHASE_1_START) {
    if (phaseState.value !== 1) enterPhase1();
  } 
  else if (seconds >= PHASES.PHASE_2_START && seconds < PHASES.PHASE_2_END) {
    if (phaseState.value !== 2) enterPhase2();
  } 
  else if (seconds >= PHASES.PHASE_3_START && seconds < PHASES.PHASE_3_END) {
    if (phaseState.value !== 3) enterPhase3();
  } 
  else if (seconds >= PHASES.PHASE_4_START && seconds < PHASES.PHASE_4_END) {
    if (phaseState.value !== 4) enterPhase4();
  } 
  else if (seconds >= PHASES.PHASE_5_START && seconds < PHASES.PHASE_5_END) {
    if (phaseState.value !== 5) enterPhase5();
  } 
}

async function onAudioEnded() {
  await finishCinematic();
}

// ----------------------------- Phase implementations -----------------------------

function enterPhase1(opts = {}) {
  if (!starAnim) throw new Error('enterPhase1 requires a starAnim instance');
  if (!phaseState) throw new Error('enterPhase1 requires a phaseState ref');

  const initialCount = Number.isFinite(opts.initialCount) ? opts.initialCount : 2;
  let minMs = Number.isFinite(opts.minMs) ? Math.max(0, opts.minMs) : 1000;
  let maxMs = Number.isFinite(opts.maxMs) ? Math.max(minMs, opts.maxMs) : 1200;
  const starOptions = opts.starOptions ?? { exploding: false, luminosity: 100.0 };
  const maxActive = Number.isFinite(opts.maxActive) ? Math.max(0, opts.maxActive) : null;

  const KEY = '__phase1Spawner__';
  if (starAnim[KEY] && starAnim[KEY].running) {
    if (opts.minMs !== undefined || opts.maxMs !== undefined) {
      starAnim[KEY].updateRate(minMs, maxMs);
    }
    phaseState.value = 1;
    return starAnim[KEY];
  }

  let _stopRequested = false;
  let _running = false;

  function _randomBetween(a, b) {
    return Math.floor(a + Math.random() * (b - a));
  }

  try {
    phaseState.value = 1;
    if (typeof starAnim.clear === 'function') starAnim.clear();
    if (typeof starAnim.start === 'function') starAnim.start();

    for (let i = 0; i < initialCount; i++) {
      if (typeof starAnim.spawnRandomStar === 'function') {
        starAnim.spawnRandomStar(Object.assign({}, starOptions));
      }
    }
  } catch (err) {
    console.warn('enterPhase1 init error:', err);
  }

  (async function spawnLoop() {
    if (_running) return;
    _running = true;

    while (!_stopRequested) {
      const delay = _randomBetween(minMs, maxMs);
      await new Promise(resolve => setTimeout(resolve, delay));
      if (_stopRequested) break;

      try {
        if (maxActive !== null && starAnim.stars instanceof Map) {
          if (starAnim.stars.size >= maxActive) continue;
        }

        if (typeof starAnim.spawnRandomStar === 'function') {
          starAnim.spawnRandomStar(Object.assign({}, starOptions));
        }
      } catch (err) {
        console.warn('enterPhase1 spawn error:', err);
      }
    }

    _running = false;
  })().catch(err => {
    console.warn('enterPhase1 spawnLoop failed:', err);
    _running = false;
  });

  const controller = {
    stop() {
      _stopRequested = true;
      try {
        if (typeof starAnim.stop === 'function') starAnim.stop();
      } catch (err) {
        console.warn('enterPhase1 stop error:', err);
      }
    },
    updateRate(newMinMs, newMaxMs) {
      if (Number.isFinite(newMinMs)) minMs = Math.max(0, newMinMs);
      if (Number.isFinite(newMaxMs)) maxMs = Math.max(minMs, newMaxMs);
    },
    get running() { return _running && !_stopRequested; }
  };

  try { starAnim[KEY] = controller; } catch (e) {}

  return controller;
}


function enterPhase2() {
  phaseState.value = 2;

  try {
    if (starsOverlay.value) {
      const el = starsOverlay.value.$el || starsOverlay.value;
      if (el) {
        el.style.background = 'radial-gradient(ellipse 130% 130% at 50% 50%, transparent 40%, rgba(255, 215, 145, 0.4) 70%, rgba(255, 255, 255, 0.9) 100%)';
        el.style.mixBlendMode = 'screen'; 
        el.style.position = 'fixed';
        el.style.inset = '0';
        el.style.pointerEvents = 'none';
        el.style.zIndex = '9999';

        el.animate([
          { opacity: 0, filter: 'brightness(1) contrast(1) blur(20px)', transform: 'scale(1.1)' },
          { opacity: 1, filter: 'brightness(8) saturate(3) contrast(1.5) blur(0px)', transform: 'scale(1)', offset: 0.05 },
          { opacity: 0.9, filter: 'brightness(2.5) saturate(1.5) contrast(1.2)', offset: 0.15 },
          { opacity: 0.85, filter: 'brightness(1.8) saturate(1.2) contrast(1.1)', offset: 1 }
        ], {
          duration: 5000,
          easing: 'cubic-bezier(0.15, 0, 0.15, 1)',
          fill: 'forwards'
        });

        el.animate([
          { filter: 'brightness(1.8) saturate(1.2)', transform: 'scale(1)' },
          { filter: 'brightness(2.1) saturate(1.4)', transform: 'scale(1.02)' },
          { filter: 'brightness(1.8) saturate(1.2)', transform: 'scale(1)' }
        ], {
          duration: 4000,
          easing: 'ease-in-out',
          iterations: Infinity
        });
      }
    }

    if (starAnim?.setGlobalOptions) {
      starAnim.setGlobalOptions({
        starColor: [255, 255, 200], 
        maxStarSize: 3.5,
        luminosity: 1.5
      });
    }
  } catch (err) {
    console.warn('enterPhase2 error:', err);
  }
}


function enterPhase3(opts = {}) {
  if (!explodingStarAnim) {
    explodingStarAnim = new StarAnimation({
          canvas: starsOverlay.value.getCanvas(),
          starColor: '#fff',
          explosionColor: '#ffddaa',
          maxStarSize: 3.5,
          explosionSize: 4.5,
          starLifespan: 2000,
          explosionLifespan: 1200,
          spawnRate: 50
        });
        explodingStarAnim.start();
  }
  if (!phaseState) throw new Error('enterPhase3 requires a phaseState ref');

  const initialCount = Number.isFinite(opts.initialCount) ? opts.initialCount : 10;
  let minMs = Number.isFinite(opts.minMs) ? Math.max(0, opts.minMs) : 1000;
  let maxMs = Number.isFinite(opts.maxMs) ? Math.max(minMs, opts.maxMs) : 1000;
  const starOptions = opts.starOptions ?? { exploding: true, luminosity: 100.0 };
  const maxActive = Number.isFinite(opts.maxActive) ? Math.max(0, opts.maxActive) : null;

  const KEY = '__phase3Spawner__';
  if (explodingStarAnim[KEY] && explodingStarAnim[KEY].running) {
    if (opts.minMs !== undefined || opts.maxMs !== undefined) {
      explodingStarAnim[KEY].updateRate(minMs, maxMs);
    }
    phaseState.value = 3;
    return explodingStarAnim[KEY];
  }

  let _stopRequested = false;
  let _running = false;

  function _randomBetween(a, b) {
    return Math.floor(a + Math.random() * (b - a));
  }

  try {
    phaseState.value = 3;
    if (typeof explodingStarAnim.start === 'function') explodingStarAnim.start();

    for (let i = 0; i < initialCount; i++) {
      if (typeof explodingStarAnim.spawnRandomStar === 'function') {
        explodingStarAnim.spawnRandomStar(Object.assign({}, starOptions));
      }
    }
  } catch (err) {
    console.warn('enterPhase3 init error:', err);
  }

  (async function spawnLoop() {
    if (_running) return;
    _running = true;

    while (!_stopRequested) {
      const delay = _randomBetween(minMs, maxMs);
      await new Promise(resolve => setTimeout(resolve, delay));
      if (_stopRequested) break;

      try {
        if (maxActive !== null && explodingStarAnim.stars instanceof Map) {
          if (explodingStarAnim.stars.size >= maxActive) continue;
        }

        if (typeof explodingStarAnim.spawnRandomStar === 'function') {
          explodingStarAnim.spawnRandomStar(Object.assign({}, starOptions));
        }
      } catch (err) {
        console.warn('enterPhase3 spawn error:', err);
      }
    }

    _running = false;
  })().catch(err => {
    console.warn('enterPhase3 spawnLoop failed:', err);
    _running = false;
  });

  const controller = {
    stop() {
      _stopRequested = true;
      try {
        if (typeof explodingStarAnim.stop === 'function') explodingStarAnim.stop();
      } catch (err) {
        console.warn('enterPhase3 stop error:', err);
      }
    },
    updateRate(newMinMs, newMaxMs) {
      if (Number.isFinite(newMinMs)) minMs = Math.max(0, newMinMs);
      if (Number.isFinite(newMaxMs)) maxMs = Math.max(minMs, newMaxMs);
    },
    get running() { return _running && !_stopRequested; }
  };

  try { explodingStarAnim[KEY] = controller; } catch (e) {}
  console.log('Entered Phase 3: Exploding stars with controller:', controller);
  return controller;
}

function enterPhase4() {
  phaseState.value = 4;
  try {
    if (explodingStarAnim && explodingStarAnim['__phase3Spawner__'] && explodingStarAnim['__phase3Spawner__'].running) {
      explodingStarAnim['__phase3Spawner__'].stop();
    }
    
    if (starsCanvas.value && typeof starsCanvas.value.startImageTour === 'function') {
        starsCanvas.value.startImageTour({
          images: [
            '/assets/images/image1.jpg',
            '/assets/images/image2.jpg',
            '/assets/images/image3.jpg',
            '/assets/images/image4.jpg',
            '/assets/images/image5.jpg',
          ],
          nodeDuration: 12,
          transitionDuration: 1.5 
      }); 
    }
  } 
  catch (err) {
    console.warn('enterPhase4 error:', err);
  }
}

function enterPhase5() {
  phaseState.value = 5;

  try {
    resetOverlayStyles(); // Reset ghost CSS styles here

    if (starAnim['__phase1Spawner__']?.running) {
      if (typeof starAnim.clear === 'function') starAnim.clear();
      starAnim['__phase1Spawner__'].stop();
      if (typeof starAnim.clear === 'function') starAnim.clear();
    }

    stop(); // Trigger cinematic end immediately for a final flourish effect

  } catch (err) {
    console.warn('enterPhase5 error:', err);
  }
}

// ----------------------------- Lifecycle & API -----------------------------

async function start(opts = {}) {
  // Reset phase state for subsequent runs
  phaseState.value = 0; 
  pointerEventsState.value = 'auto';
   
  try {
    if (opts.lyricsSource) {
      lyricsSource = opts.lyricsSource;
    }

    await ensureTransitionInit(opts.transitionOptions || {});
    await pauseHostAudioIfPlaying();

    if (transitionScreen && typeof transitionScreen.show === 'function') {
      await transitionScreen.show(opts.transitionOptions || {});
    } else if (transitionScreen && typeof transitionScreen.init === 'function') {
      await transitionScreen.init && transitionScreen.init();
      const inst = transitionScreen.getInstance && transitionScreen.getInstance();
      if (inst && typeof inst.show === 'function') await inst.show();
    }

    mouseEffects.setMode("dom");

    if (starsCanvas.value && typeof starsCanvas.value.toggle === 'function') {
      console.log('Starting cinematic: toggling stars canvas on');
      starsCanvas.value.toggle();
    }

    const musicUrl = opts.musicUrl || '/assets/music/never-enough.mp4'; 
    await startCinematicMusic(musicUrl);

    if (!audioEl && musicHandler && musicHandler._audio) audioEl = musicHandler._audio;
    if (!audioEl && musicHandler && typeof musicHandler.getAudioElement === 'function') {
      audioEl = musicHandler.getAudioElement();
    }

    // FIX: Update the reactive ref so the scheduler can see the audio element
    audioRef.value = audioEl;

    await nextTick();
    const canvasComp = starsCanvas.value;
    let canvasEl = null;
    if (canvasComp && canvasComp.$el) {
      canvasEl = canvasComp.$el.querySelector('canvas') || canvasComp.$el;
    } else if (canvasComp && canvasComp instanceof HTMLCanvasElement) {
      canvasEl = canvasComp;
    }
    
    if (!canvasEl) {
      console.warn('StarsCanvas canvas element not found; star animation will be skipped.');
    } else {
      try {
        starAnim = new StarAnimation({
          canvas: starsOverlay.value.getCanvas(),
          starColor: '#fff',
          explosionColor: '#ffddaa',
          maxStarSize: 3.5,
          explosionSize: 4.5,
          starLifespan: 2000,
          explosionLifespan: 1200,
          spawnRate: 50
        });
        starAnim.start();
      } 
      catch (err) {
        console.warn('Failed to initialize StarAnimation:', err);
      }
    }

    if (textGen && audioEl && typeof textGen.value.generateWord === 'function') {
      try { 
        let lyricsText = null;
        if (typeof lyricsSource === 'function') {
          lyricsText = await lyricsSource();
        } else if (typeof lyricsSource === 'string') {
          lyricsText = lyricsSource;
        } else if (opts.lyricsSource) {
          lyricsText = typeof opts.lyricsSource === 'function' 
            ? await opts.lyricsSource() 
            : opts.lyricsSource;
        }

        if (!lyricsSource) {
          console.warn('No lyrics source provided to generator; skipping text generation.');
        } else {
          console.log('Acquired lyrics source for ProceduralTextGeneration API');
        }

        if (typeof textGen.value.clear === 'function') textGen.value.clear();

        const segments = lyricsText.split(/\r?\n/);

        const lines = [
          {
            text: segments[0],
            start: 14.0,
            end: 14.25,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 20, y: 45, unit: '%' }, size: { fontSize: '72px' } }
          },
          {
            text: segments[1],
            start: 20.0,
            end: 20.25,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 300, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 10, y: 85, unit: '%' }, size: { fontSize: '40px' } }
          },
          {
            text: segments[2],
            start: 24.0,
            end: 24.25,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 10, y: 25, unit: '%' }, size: { fontSize: '40px' } }
          },
          {
            text: segments[3],
            start: 29.0,
            end: 29.25,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 60, y: 85, unit: '%' }, size: { fontSize: '40px' } }
          },
          {
            text: segments[4],
            start: 34.0,
            end: 34.25,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 55, y: 15, unit: '%' }, size: { fontSize: '72px' } }
          },
          {
            text: segments[5],
            start: 38.0,
            end: 38.25,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 20, y: 45, unit: '%' }, size: { fontSize: '72px' } }
          },
          {
            text: segments[6],
            start: 45.0,
            end: 45.25,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 20, y: 65, unit: '%' }, size: { fontSize: '40px' } }
          },
          {
            text: segments[7],
            start: 48.0,
            end: 48.25,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 20, y: 85, unit: '%' }, size: { fontSize: '40px' } }
          },
          {
            text: segments[8],
            start: 53.0,
            end: 53.25,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 20, y: 45, unit: '%' }, size: { fontSize: '72px' } }
          },
          {
            text: segments[9],
            start: 58.0,
            end: 58.25,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 10, y: 10, unit: '%' }, size: { fontSize: '30px' } }
          },
          {
            text: segments[10],
            start: 62.0,
            end: 62.25,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 50, y: 80, unit: '%' }, size: { fontSize: '40px' } }
          },
          {
            text: segments[11],
            start: 65.0,
            end: 65.25,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 20, y: 65, unit: '%' }, size: { fontSize: '40px' } }
          },
          {
            text: segments[12],
            start: 69.0,
            end: 69.25,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 30, y: 45, unit: '%' }, size: { fontSize: '72px' } }
          },
          {
            text: segments[13],
            start: 73.0,
            end: 73.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 15, y: 30, unit: '%' }, size: { fontSize: '40px' } }
          },
          {
            text: segments[14],
            start: 77.0,
            end: 77.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 60, y: 70, unit: '%' }, size: { fontSize: '72px' } }
          },
          {
            text: segments[15],
            start: 81.0,
            end: 81.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 40, y: 50, unit: '%' }, size: { fontSize: '30px' } }
          },
          {
            text: segments[16],
            start: 84.0,
            end: 84.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 25, y: 85, unit: '%' }, size: { fontSize: '40px' } }
          },
          {
            text: segments[17],
            start: 90.0,
            end: 90.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 40, y: 50, unit: '%' }, size: { fontSize: '72px' } }
          },
          {
            text: segments[18],
            start: 92.0,
            end: 92.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 10, y: 60, unit: '%' }, size: { fontSize: '40px' } }
          },
          {
            text: segments[19],
            start: 95.0,
            end: 95.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 50, y: 40, unit: '%' }, size: { fontSize: '30px' } }
          },
          {
            text: segments[20],
            start: 99.0,
            end: 99.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 35, y: 15, unit: '%' }, size: { fontSize: '72px' } }
          },
          {
            text: segments[21],
            start: 101.0,
            end: 101.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 80, y: 80, unit: '%' }, size: { fontSize: '40px' } }
          },
          {
            text: segments[22],
            start: 104.0,
            end: 104.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 20, y: 55, unit: '%' }, size: { fontSize: '40px' } }
          },
          {
            text: segments[23],
            start: 107.0,
            end: 107.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 55, y: 30, unit: '%' }, size: { fontSize: '30px' } }
          },
          {
            text: segments[24],
            start: 110.0,
            end: 110.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 45, y: 75, unit: '%' }, size: { fontSize: '72px' } }
          },
          {
            text: segments[25],
            start: 114.0,
            end: 114.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 10, y: 40, unit: '%' }, size: { fontSize: '40px' } }
          },
          {
            text: segments[26],
            start: 116.0,
            end: 116.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 65, y: 55, unit: '%' }, size: { fontSize: '72px' } }
          },
          {
            text: segments[27],
            start: 118.0,
            end: 118.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 45, y: 80, unit: '%' }, size: { fontSize: '100px' } }
          },
          {
            text: segments[28],
            start: 122.0,
            end: 122.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 50, y: 90, unit: '%' }, size: { fontSize: '40px' } }
          },
          {
            text: segments[29],
            start: 126.0,
            end: 126.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 15, y: 70, unit: '%' }, size: { fontSize: '72px' } }
          },
          {
            text: segments[30],
            start: 129.0, 
            end: 129.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 75, y: 35, unit: '%' }, size: { fontSize: '40px' } }
          },
          {
            text: segments[31],
            start: 133.0,
            end: 133.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 40, y: 60, unit: '%' }, size: { fontSize: '30px' } }
          },
          {
            text: segments[32],
            start: 137.0,
            end: 137.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 25, y: 25, unit: '%' }, size: { fontSize: '72px' } }
          },
          {
            text: segments[33],
            start: 140.0,
            end: 140.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 60, y: 85, unit: '%' }, size: { fontSize: '40px' } }
          },
          {
            text: segments[34],
            start: 144.0,
            end: 144.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 0, y: 60, unit: '%' }, size: { fontSize: '40px' } }
          },
          {
            text: segments[35],
            start: 148.0,
            end: 148.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 85, y: 15, unit: '%' }, size: { fontSize: '30px' } }
          },
          {
            text: segments[36],
            start: 155.0,
            end: 155.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 45, y: 45, unit: '%' }, size: { fontSize: '72px' } }
          },
          {
            text: segments[37],
            start: 156.0,
            end: 156.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 20, y: 80, unit: '%' }, size: { fontSize: '40px' } }
          },
          {
            text: segments[38],
            start: 160.0,
            end: 160.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 55, y: 10, unit: '%' }, size: { fontSize: '72px' } }
          },
          {
            text: segments[39],
            start: 164.0,
            end: 164.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 35, y: 65, unit: '%' }, size: { fontSize: '30px' } }
          },
          {
            text: segments[40],
            start: 168.0,
            end: 168.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 70, y: 50, unit: '%' }, size: { fontSize: '40px' } }
          },
          {
            text: segments[41],
            start: 170.0,
            end: 170.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 10, y: 35, unit: '%' }, size: { fontSize: '72px' } }
          },
          {
            text: segments[42],
            start: 172.0,
            end: 172.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 40, y: 80, unit: '%' }, size: { fontSize: '40px' } }
          },
          {
            text: segments[43],
            start: 174.0,
            end: 174.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 65, y: 25, unit: '%' }, size: { fontSize: '30px' } }
          },
          {
            text: segments[44],
            start: 176.0,
            end: 176.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 25, y: 55, unit: '%' }, size: { fontSize: '72px' } }
          },
          {
            text: segments[45],
            start: 178.0,
            end: 178.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 80, y: 70, unit: '%' }, size: { fontSize: '40px' } }
          },
          {
            text: segments[46],
            start: 180.0,
            end: 180.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 15, y: 15, unit: '%' }, size: { fontSize: '40px' } }
          },
          {
            text: segments[47],
            start: 182.0,
            end: 182.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 50, y: 50, unit: '%' }, size: { fontSize: '30px' } }
          },
          {
            text: segments[48],
            start: 184.0,
            end: 188.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 30, y: 40, unit: '%' }, size: { fontSize: '220px' } }
          },
          {
            text: segments[49],
            start: 192.0,
            end: 198.0,
            props: { splitMode: 'char', lifetimeMode: 'min', fadeIn: 150, fadeOut: 300, stagger: 100, safetyMargin: 80, position: { x: 45, y: 50, unit: '%' }, size: { fontSize: '40px' } }
          },
        ];

        // FIX: Use the persistent scheduler instance initialized at top level
        (async () => {
          await lyricScheduler.loadLyrics(lines);
          lyricScheduler.updateStyle({ lifetimeBuffer: 120, safetyMargin: 80 });
          lyricScheduler.start();
        })();
      } 
      catch (err) {
        console.warn('Failed to start lyric scheduler:', err);
      }
    };

    if (audioEl) attachAudioTimeListener();

    // const startTime = (audioEl && audioEl.currentTime) ? audioEl.currentTime : 0;
    // handleTimeUpdate(startTime);

    if (transitionScreen) {
        const transitionOpts = opts.transitionOptions || {};
        
        const executeWithDelay = async (fn) => {
            if (transitionOpts.delay && transitionOpts.delay > 0) {
                await new Promise(resolve => setTimeout(resolve, transitionOpts.delay));
            }
            return await fn();
        };

        if (typeof transitionScreen.hide === 'function') {
            await executeWithDelay(() => transitionScreen.hide(transitionOpts));
        } else if (typeof transitionScreen.init === 'function') {
            await transitionScreen.init();
            const inst = transitionScreen.getInstance && transitionScreen.getInstance();
            if (inst && typeof inst.hide === 'function') {
                await executeWithDelay(() => inst.hide(transitionOpts));
            }
        }
    }

    return true;
  } catch (err) {
    console.error('Cinematic start failed:', err);
    return false;
  }
}

async function stop(opts = {}) {
  pointerEventsState.value = 'none';
  try {
    detachAudioTimeListener();

    // Reset styles
    resetOverlayStyles();

    if (starAnim) {
      try { starAnim.stop(); } catch (e) {}
      try { starAnim.clear(); } catch (e) {}
      try { starAnim.destroy && starAnim.destroy(); } catch (e) {}
      starAnim = null;
    }

    // Cleanup exploding star animation
    if (explodingStarAnim) {
      try { explodingStarAnim.stop(); } catch (e) {}
      try { explodingStarAnim.clear(); } catch (e) {}
      try { explodingStarAnim.destroy && explodingStarAnim.destroy(); } catch (e) {}
      explodingStarAnim = null;
    }

    // FIX: Stop scheduler and clear the reactive ref
    if (lyricScheduler && typeof lyricScheduler.stop === 'function') {
      lyricScheduler.stop();
    }
    audioRef.value = null;
    audioEl = null; // Ensure module variable is reset for subsequent runs
    console.log('Audio element reference cleared during cinematic stop.', audioEl);
    await stopCinematicMusic();
    await pauseHostAudioIfPlaying();

    if (transitionScreen && typeof transitionScreen.show === 'function') {
      await transitionScreen.show(opts.transitionOptions || {});
    } else if (transitionScreen && typeof transitionScreen.init === 'function') {
      await transitionScreen.init && transitionScreen.init();
      const inst = transitionScreen.getInstance && transitionScreen.getInstance();
      if (inst && typeof inst.show === 'function') await inst.show();
    }

    mouseEffects.setMode("canvas");

    if (starsCanvas.value && typeof starsCanvas.value.toggle === 'function') {
      // console.log(new Error().stack);
      console.log('Starting cinematic: toggling stars canvas off');
      starsCanvas.value.toggle();
    }

    await resumeHostAudioIfNeeded();

    if (transitionScreen) {
        const transitionOpts = opts.transitionOptions || {};
        
        const executeWithDelay = async (fn) => {
            if (transitionOpts.delay && transitionOpts.delay > 0) {
                await new Promise(resolve => setTimeout(resolve, transitionOpts.delay));
            }
            return await fn();
        };

        if (typeof transitionScreen.hide === 'function') {
            await executeWithDelay(() => transitionScreen.hide(transitionOpts));
        } else if (typeof transitionScreen.init === 'function') {
            await transitionScreen.init();
            const inst = transitionScreen.getInstance && transitionScreen.getInstance();
            if (inst && typeof inst.hide === 'function') {
                await executeWithDelay(() => inst.hide(transitionOpts));
            }
        }
    }

    phaseState.value = 99;
    return true;
  } 
  catch (err) {
    console.error('Cinematic stop failed:', err);
    return false;
  }
}

async function cancel() {
  pointerEventsState.value = 'none';
  try {
    detachAudioTimeListener();

    // Reset styles
    resetOverlayStyles();

    if (starAnim) {
      try { starAnim.destroy(); } catch (e) {}
      starAnim = null;
    }

    // Cleanup exploding star animation
    if (explodingStarAnim) {
      try { explodingStarAnim.destroy && explodingStarAnim.destroy(); } catch (e) {}
      explodingStarAnim = null;
    }

    // FIX: Stop scheduler and clear ref
    if (lyricScheduler && typeof lyricScheduler.stop === 'function') {
      lyricScheduler.stop();
    }
    audioRef.value = null;
    audioEl = null;

    try { await stopCinematicMusic(); } catch (e) {}

    try {
      if (transitionScreen && typeof transitionScreen.getInstance === 'function') {
        const inst = transitionScreen.getInstance();
        if (inst && typeof inst.hide === 'function') inst.hide();
      } else if (transitionScreen && typeof transitionScreen.hide === 'function') {
        transitionScreen.hide();
      }
    } catch (e) {}

    await resumeHostAudioIfNeeded();

    phaseState.value = 99;
    return true;
  } catch (err) {
    console.error('Cinematic cancel failed:', err);
    return false;
  }
}

async function finishCinematic() {
  await stop();
}

// ----------------------------- Expose API -----------------------------
defineExpose({
  start,
  stop,
  cancel,
  setLyricsSource: (src) => { lyricsSource = src; },
  setShowControls: (v) => { /* for debug */ }
});

// ----------------------------- Component lifecycle -----------------------------
onMounted(() => {
  // Nothing auto-initializes here. The integrator must call start() to run the cinematic.
});

onBeforeUnmount(async () => {
  detachAudioTimeListener();
  
  if (starAnim) {
    try { starAnim.destroy(); } catch (e) {}
    starAnim = null;
  }
  if (explodingStarAnim) {
    try { explodingStarAnim.destroy(); } catch (e) {}
    explodingStarAnim = null;
  }
  
  // FIX: Ensure cleanup
  if (lyricScheduler && typeof lyricScheduler.stop === 'function') {
    lyricScheduler.stop();
  }
  audioRef.value = null;
  audioEl = null;

  try { await stopCinematicMusic(); } catch (e) {}
  
  try {
    if (transitionScreen && typeof transitionScreen.getInstance === 'function') {
      const inst = transitionScreen.getInstance();
      if (inst && typeof inst.destroy === 'function') inst.destroy();
    } else if (transitionScreen && typeof transitionScreen.destroy === 'function') {
      transitionScreen.destroy();
    }
  } catch (e) {}
});

</script>

<style scoped>
.cinematic-showcase {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  z-index: 200;
  overflow: hidden;
  pointer-events: v-bind(pointerEventsState);
}

.stars-canvas {
  position: fixed;
  inset: 0;
  z-index: 200;
  pointer-events: v-bind(pointerEventsState);
}

.text-layer {
  position: fixed;
  inset: 0;
  z-index: 300;
  pointer-events: v-bind(pointerEventsState);
}

.stars-overlay {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: 250;
  opacity: 1;
}

.controls {
  position: fixed;
  right: 12px;
  bottom: 12px;
  z-index: 99999;
  display: flex;
  gap: 8px;
}
.controls button {
  padding: 8px 12px;
  border-radius: 8px;
  border: none;
  background: rgba(255,255,255,0.08);
  color: #fff;
  cursor: pointer;
}
</style>