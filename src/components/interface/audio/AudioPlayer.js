// useAudioPlayer.js
import { reactive, onBeforeUnmount } from 'vue';

/**
 * useAudioPlayer(manifestOrUrl, options)
 */
export default function useAudioPlayer(manifestOrUrl = null, options = {}) {
  const defaults = {
    autoplay: false,
    shuffle: false,
    repeat: 'on',
    initialVolume: 0.8,
    prefetch: false,
    persistKey: 'vue_audio_player_state_v1',
    ...options,
  };

  const state = reactive({
    ready: false,
    loading: false,
    error: null,
    manifest: [],
    playlist: [],
    currentIndex: -1,
    playing: false,
    position: 0,
    duration: 0,
    buffered: 0,
    volume: defaults.initialVolume,
    muted: false,
    shuffle: !!defaults.shuffle,
    repeat: defaults.repeat,
    autoplay: !!defaults.autoplay,
    _shuffleOrder: [],
    _shufflePointer: 0,
  });

  // SINGLETON AUDIO INSTANCE
  const audio = new Audio();
  audio.preload = 'metadata';
  audio.crossOrigin = 'anonymous';

  // --- UTILS ---

  const _resolveUrl = (base, path) => {
    try {
      return new URL(path, base).toString();
    } catch {
      return path;
    }
  };

  function _persistState() {
    try {
      const payload = {
        currentIndex: state.currentIndex,
        volume: state.volume,
        shuffle: state.shuffle,
        repeat: state.repeat,
      };
      localStorage.setItem(defaults.persistKey, JSON.stringify(payload));
    } catch { }
  }

  function _restoreState() {
    try {
      const raw = localStorage.getItem(defaults.persistKey);
      if (!raw) return;

      const p = JSON.parse(raw);
      if (typeof p.currentIndex === 'number') state.currentIndex = p.currentIndex;
      if (typeof p.volume === 'number') {
        state.volume = p.volume;
        audio.volume = state.volume;
      }
      if (typeof p.shuffle === 'boolean') state.shuffle = p.shuffle;
      if (p.repeat) state.repeat = p.repeat;
    } catch { }
  }

  function _buildShuffleOrder() {
    const n = state.playlist.length;
    state._shuffleOrder = Array.from({ length: n }, (_, i) => i);

    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [state._shuffleOrder[i], state._shuffleOrder[j]] = [
        state._shuffleOrder[j],
        state._shuffleOrder[i],
      ];
    }

    state._shufflePointer = state._shuffleOrder.indexOf(state.currentIndex);
    if (state._shufflePointer < 0) state._shufflePointer = 0;
  }

  function _getIndexFromShufflePointer(ptr) {
    if (!state._shuffleOrder.length) return -1;
    return state._shuffleOrder[
      ((ptr % state._shuffleOrder.length) + state._shuffleOrder.length) %
      state._shuffleOrder.length
    ];
  }

  // --- CORE FUNCTIONS ---

  async function loadManifest(input) {
    state.loading = true;
    state.error = null;
    try {
      let manifestArray;

      if (typeof input === 'string') {
        const manifestUrl = input.endsWith('.json')
          ? input
          : input.replace(/\/+$/, '') + '/manifest.json';

        const res = await fetch(manifestUrl, { cache: 'no-cache' });
        if (!res.ok) throw new Error(`Manifest fetch failed: ${res.status}`);

        manifestArray = await res.json();
        const base = manifestUrl.replace(/\/[^/]*$/, '/');

        manifestArray = manifestArray.map((t, i) => ({
          id: t.meta?.filename || t.src || `track-${i}`,
          title: t.title || '',
          artist: t.artist || '',
          duration: t.duration || null,
          meta: t.meta || {},
          _src: _resolveUrl(base, t.src || ''),
          _raw: t,
        }));
      } else if (Array.isArray(input)) {
        manifestArray = input.map((t, i) => ({
          id: t.meta?.filename || t.src || `track-${i}`,
          title: t.title || '',
          artist: t.artist || '',
          duration: t.duration || null,
          meta: t.meta || {},
          _src: t.src || '',
          _raw: t,
        }));
      } else {
        throw new Error('Invalid manifest input');
      }

      state.manifest = manifestArray;
      state.playlist = manifestArray.slice();
      state.ready = true;

      _restoreState();
      if (state.shuffle) _buildShuffleOrder();

      if (state.autoplay && state.playlist.length) {
        const idx = state.currentIndex >= 0 && state.currentIndex < state.playlist.length 
          ? state.currentIndex 
          : 0;
        // Attempt autoplay, but swallow error if it fails
        try {
            await playIndex(idx);
        } catch (e) {
            console.warn("Autoplay blocked (normal browser behavior):", e);
        }
      }
    } catch (err) {
      state.error = err.message || String(err);
      console.error('useAudioPlayer.loadManifest error', err);
    } finally {
      state.loading = false;
    }
  }

  async function playIndex(index) {
    if (!state.playlist || index < 0 || index >= state.playlist.length) {
      state.error = 'Index out of range';
      return;
    }

    const track = state.playlist[index];
    state.currentIndex = index;
    state.loading = true;
    state.error = null;

    try {
      const src = track._src || track.src || track.id;
      if (!src) throw new Error('Track has no source URL');

      if (audio.src !== src) {
        audio.src = src;
        audio.load();
      }
      
      audio.volume = state.muted ? 0 : state.volume;

      if (defaults.prefetch) {
        setTimeout(() => _prefetchNext(index), 1500);
      }

      _persistState();
      
      await play();

    } catch (err) {
      // Don't set global error for autoplay blocks, just stop playing state
      if (err.name === 'NotAllowedError') {
         state.playing = false;
      } else {
         console.error("playIndex error", err);
         state.error = err.message;
      }
    } finally {
      state.loading = false;
    }
  }

  async function play() {
    if (!audio.src) {
        if(state.currentIndex >= 0) {
            await playIndex(state.currentIndex);
            return;
        }
        return;
    }

    try {
      const p = audio.play();
      if (p !== undefined) {
        await p;
      }
      state.playing = true;
      state.error = null;
    } catch (err) {
      state.playing = false;
      
      // KEY FIX: Handle "Autoplay blocked" gracefully
      if (err.name === 'NotAllowedError') {
         // We do NOT set state.error here to avoid showing a scary red alert to the user.
         // We just ensure the state is 'paused' so the Play button appears.
         console.log("Autoplay suspended by browser. Waiting for user interaction.");
      } else {
         state.error = err.message || "Playback error";
      }
    }
  }

  function pause() {
    audio.pause();
    state.playing = false;
  }

  async function next() {
    if (!state.playlist.length) return;

    if (state.repeat === 'one') {
      await seek(0);
      await play();
      return;
    }

    if (state.shuffle) {
      state._shufflePointer = (state._shufflePointer + 1) % state._shuffleOrder.length;
      const idx = _getIndexFromShufflePointer(state._shufflePointer);
      await playIndex(idx);
      return;
    }

    const nextIdx = state.currentIndex + 1;
    if (nextIdx >= state.playlist.length) {
      if (state.repeat === 'all') {
        await playIndex(0);
      } else {
        pause();
        await seek(0);
      }
    } else {
      await playIndex(nextIdx);
    }
  }

  async function previous() {
    if (!state.playlist.length) return;

    if (audio.currentTime > 3) {
        await seek(0);
        return;
    }

    if (state.shuffle) {
      state._shufflePointer =
        (state._shufflePointer - 1 + state._shuffleOrder.length) %
        state._shuffleOrder.length;
      const idx = _getIndexFromShufflePointer(state._shufflePointer);
      await playIndex(idx);
      return;
    }

    const prevIdx = state.currentIndex - 1;
    if (prevIdx < 0) {
      if (state.repeat === 'all') {
        await playIndex(state.playlist.length - 1);
      } else {
        await seek(0);
      }
    } else {
      await playIndex(prevIdx);
    }
  }

  async function seek(seconds) {
    try {
      const newTime = Math.max(0, Math.min(seconds, audio.duration || 0));
      audio.currentTime = newTime;
      state.position = newTime;
    } catch {}
  }

  function setVolume(v) {
    state.volume = Math.max(0, Math.min(1, v));
    audio.volume = state.muted ? 0 : state.volume;
    _persistState();
  }

  function toggleMute() {
    state.muted = !state.muted;
    audio.volume = state.muted ? 0 : state.volume;
  }

  function toggleShuffle() {
    state.shuffle = !state.shuffle;
    if (state.shuffle) _buildShuffleOrder();
    _persistState();
  }

  function setRepeat(mode) {
    if (!['off', 'one', 'all'].includes(mode)) mode = 'off';
    state.repeat = mode;
    _persistState();
  }

  function _prefetchNext(currentIndex) {
    try {
      let nextIdx;
      if (state.shuffle) {
        const ptr = (state._shufflePointer + 1) % state._shuffleOrder.length;
        nextIdx = _getIndexFromShufflePointer(ptr);
      } else {
        nextIdx = (currentIndex + 1) % state.playlist.length;
      }

      if (nextIdx === currentIndex) return;

      const nextTrack = state.playlist[nextIdx];
      if (!nextTrack || !nextTrack._src) return;

      const pre = new Audio();
      pre.preload = 'auto';
      pre.src = nextTrack._src;
    } catch {}
  }

  // --- EVENT LISTENERS ---

  let lastUpdate = 0;
  audio.addEventListener('timeupdate', () => {
    const now = performance.now();
    if (now - lastUpdate < 200) return;
    lastUpdate = now;

    state.position = audio.currentTime;
    state.duration = audio.duration || state.duration || 0;

    try {
      const b = audio.buffered;
      if (b && b.length) state.buffered = b.end(b.length - 1);
    } catch {
      state.buffered = 0;
    }
  });

  audio.addEventListener('loadedmetadata', () => {
      state.duration = audio.duration;
  });

  audio.addEventListener('ended', async () => {
    state.playing = false;

    if (state.repeat === 'one') {
      await seek(0);
      await play();
      return;
    }

    if (
      state.repeat === 'all' ||
      state.shuffle ||
      state.currentIndex < state.playlist.length - 1
    ) {
      await next();
    }
  });

  audio.addEventListener('play', () => {
    state.playing = true;
  });

  audio.addEventListener('pause', () => {
    state.playing = false;
  });

audio.addEventListener('error', (e) => {
  state.playing = false;
  // Provide a clearer state error for UI
  const code = audio.error && audio.error.code ? audio.error.code : 'unknown';
  state.error = `Playback error (code ${code})`;
  // Log helpful diagnostics
  console.error('Audio error event', {
    event: e,
    src: audio.src,
    errorCode: code,
    readyState: audio.readyState,
    networkState: audio.networkState,
  });
});


  // --- CLEANUP ---
  
  onBeforeUnmount(() => {
    try {
      audio.pause();
      audio.src = '';
    } catch {}
  });

  // --- INIT ---
  
  if (manifestOrUrl) loadManifest(manifestOrUrl);

  const api = {
    loadManifest,
    play,
    pause,
    next,
    previous,
    playIndex,
    seek,
    setVolume,
    toggleMute,
    toggleShuffle,
    setRepeat,
    getAudioElement: () => audio,
    setAutoplay: (v) => { state.autoplay = !!v; },
  };

  return { state, api };
}