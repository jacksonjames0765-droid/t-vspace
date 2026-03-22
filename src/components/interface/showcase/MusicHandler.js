/**
 * music handler
 * Singleton audio manager that by default continues playback when the tab is hidden.
 *
 * Usage:
 * import musicHandler from './music-handler.js'
 * await musicHandler.load('/assets/song.mp3')
 * musicHandler.play()
 * musicHandler.on('ended', () => console.log('track ended'))
 *
 * Public option:
 * - musicHandler.allowBackgroundPlayback (boolean, default true)
 *   Set to false to pause when the page is hidden (original behavior).
 */

class MusicHandler {
  static _instance = null;

  static getInstance() {
    if (!MusicHandler._instance) {
      MusicHandler._instance = new MusicHandler();
    }
    return MusicHandler._instance;
  }

  constructor() {
    if (MusicHandler._instance) {
      throw new Error('MusicHandler is a singleton. Use MusicHandler.getInstance() or the exported default instance.');
    }

    /** @type {HTMLAudioElement} */
    this._audio = new Audio();
    this._audio.preload = 'auto';
    this._audio.crossOrigin = 'anonymous';

    this._events = new Map();
    this._isLoaded = false;
    this._src = null;
    this._autoPlayOnLoad = false;

    // Public toggle: when true (default) playback continues while tab is hidden.
    // When false, the handler will pause on document.hidden and attempt to resume on visible.
    this.allowBackgroundPlayback = true;

    // Track whether playback was active when page became hidden (used only if allowBackgroundPlayback === false)
    this._wasPlayingBeforeHidden = false;
    // Track whether the user explicitly paused playback (so we don't auto-resume)
    this._userPaused = false;

    // Forward native audio events to our emitter
    const nativeEvents = ['play', 'pause', 'ended', 'timeupdate', 'loadedmetadata', 'error', 'volumechange'];
    nativeEvents.forEach((ev) => {
      this._audio.addEventListener(ev, (e) => this._emit(ev, e));
    });

    // Visibility handler respects allowBackgroundPlayback flag.
    this._onVisibilityChange = () => {
      if (this.allowBackgroundPlayback) {
        // Do nothing: keep playing even when hidden.
        return;
      }

      // Original behavior: pause on hidden, attempt resume on visible if it was playing and user didn't pause.
      if (document.hidden) {
        const currentlyPlaying = !this._audio.paused && !this._audio.ended;
        this._wasPlayingBeforeHidden = currentlyPlaying;
        if (currentlyPlaying) {
          this._audio.pause();
          this._emit('pagehidden');
        }
      } else {
        if (this._wasPlayingBeforeHidden && !this._userPaused) {
          this._audio.play().catch((err) => {
            this._emit('autoplayblocked', err);
          });
          this._emit('pagevisible');
        }
        this._wasPlayingBeforeHidden = false;
      }
    };
    document.addEventListener('visibilitychange', this._onVisibilityChange);
  }

  load(src, opts = {}) {
    if (!src || typeof src !== 'string') {
      return Promise.reject(new TypeError('A valid src string is required.'));
    }

    if (this._src === src && this._isLoaded) {
      if (opts.loop !== undefined) this._audio.loop = !!opts.loop;
      if (opts.volume !== undefined) this.setVolume(opts.volume);
      if (opts.autoplay) {
        this._userPaused = false;
        this._audio.play().catch(() => {});
      }
      return Promise.resolve();
    }

    this._isLoaded = false;
    this._src = src;
    this._audio.src = src;
    this._audio.loop = !!opts.loop;
    if (opts.volume !== undefined) this.setVolume(opts.volume);
    this._autoPlayOnLoad = !!opts.autoplay;

    return new Promise((resolve, reject) => {
      const onLoaded = () => {
        this._isLoaded = true;
        this._audio.removeEventListener('loadedmetadata', onLoaded);
        if (this._autoPlayOnLoad) {
          this._userPaused = false;
          this._audio.play().catch((err) => {
            this._emit('autoplayblocked', err);
          });
        }
        resolve();
      };
      const onError = (e) => {
        this._audio.removeEventListener('error', onError);
        reject(e);
      };

      this._audio.addEventListener('loadedmetadata', onLoaded);
      this._audio.addEventListener('error', onError);
      this._audio.load();
    });
  }

  play() {
    this._userPaused = false;
    if (!this._src) return Promise.reject(new Error('No audio source loaded.'));
    return this._audio.play().catch((err) => {
      this._emit('playerror', err);
      throw err;
    });
  }

  pause() {
    this._userPaused = true;
    this._audio.pause();
  }

  togglePlay() {
    if (this.isPlaying()) {
      this.pause();
      return;
    }
    return this.play();
  }

  stop() {
    this._userPaused = true;
    this._audio.pause();
    try {
      this._audio.currentTime = 0;
    } catch (e) {}
    this._emit('stop');
  }

  seek(timeSec) {
    if (typeof timeSec !== 'number' || Number.isNaN(timeSec)) return;
    const clamped = Math.max(0, Math.min(timeSec, this.getDuration() || Infinity));
    this._audio.currentTime = clamped;
  }

  setVolume(v) {
    const vol = Math.max(0, Math.min(1, Number(v) || 0));
    this._audio.volume = vol;
    this._emit('volumechange', { volume: vol });
  }

  mute() {
    this._audio.muted = true;
    this._emit('muted', true);
  }

  unmute() {
    this._audio.muted = false;
    this._emit('muted', false);
  }

  isPlaying() {
    return !this._audio.paused && !this._audio.ended;
  }

  getCurrentTime() {
    return this._audio.currentTime || 0;
  }

  getDuration() {
    return this._audio.duration || NaN;
  }

  on(event, handler) {
    if (!this._events.has(event)) this._events.set(event, new Set());
    this._events.get(event).add(handler);
  }

  off(event, handler) {
    if (!this._events.has(event)) return;
    this._events.get(event).delete(handler);
  }

  once(event, handler) {
    const wrapper = (...args) => {
      handler(...args);
      this.off(event, wrapper);
    };
    this.on(event, wrapper);
  }

  _emit(event, payload) {
    const set = this._events.get(event);
    if (set) {
      for (const h of Array.from(set)) {
        try {
          h(payload);
        } catch (err) {
          console.error('MusicHandler event handler error', err);
        }
      }
    }
  }

  destroy() {
    this._audio.pause();
    this._audio.src = '';
    try {
      this._audio.load();
    } catch (e) {}
    this._events.clear();
    document.removeEventListener('visibilitychange', this._onVisibilityChange);
    MusicHandler._instance = null;
  }
}

const musicHandler = MusicHandler.getInstance();
export { MusicHandler };
export default musicHandler;
