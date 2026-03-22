// lyric-scheduler-parallel.js
import { ref, watch, onMounted, onBeforeUnmount, unref, nextTick } from 'vue';

/* ============================
   Text generator: createTextGen
   - Wall-clock ms timings (setTimeout)
   - Returns { id, promise } where promise resolves after final fade-out
   - Exposes clear()
   ============================ */
let _tg_id = 1;
export function createTextGen(containerRef) {
  const active = new Map();

  function _splitText(text, splitMode, segmentsCount) {
    if (typeof segmentsCount === 'number' && segmentsCount > 0) {
      const n = Math.max(1, Math.floor(segmentsCount));
      const out = [];
      const len = text.length;
      const chunk = Math.ceil(len / n);
      for (let i = 0; i < len; i += chunk) out.push(text.slice(i, i + chunk));
      return out;
    }
    if (splitMode === 'char') return Array.from(String(text));
    if (splitMode === 'word') return String(text).trim().split(/\s+/).filter(Boolean);
    return [String(text)];
  }

  function generateWord(text, options = {}) {
    const id = _tg_id++;
    const container = containerRef && containerRef.value ? containerRef.value : null;
    const merged = Object.assign({
      fadeIn: 150,
      fadeOut: 300,
      stagger: 0,
      splitMode: 'char',
      segmentsCount: null,
      lifetime: 1500,
      className: 'lyric-line',
      segmentClass: 'lyric-seg',
      style: {}
    }, options);

    const segments = _splitText(text, merged.splitMode, merged.segmentsCount);
    const segCount = Math.max(1, segments.length);
    const staggerMs = Math.max(0, Number(merged.stagger || 0));
    const fadeInMs = Math.max(0, Number(merged.fadeIn || 0));
    const fadeOutMs = Math.max(0, Number(merged.fadeOut || 0));
    const lifetimeMs = Math.max(0, Math.round(merged.lifetime || 0));

    const wrapper = document.createElement('div');
    wrapper.className = merged.className || 'lyric-line';
    Object.assign(wrapper.style, merged.style || {});
    wrapper.style.display = 'inline-block';
    wrapper.style.whiteSpace = 'pre';

    const elems = [];
    const timers = [];

    for (let i = 0; i < segCount; i++) {
      const span = document.createElement('span');
      span.className = merged.segmentClass || 'lyric-seg';
      span.textContent = segments[i];
      span.style.opacity = '0';
      span.style.display = 'inline-block';
      span.style.transform = 'translateY(0.15em)';
      span.style.transitionProperty = 'opacity, transform';
      span.style.transitionTimingFunction = 'ease';
      span.style.transitionDuration = `${fadeInMs}ms`;
      span.style.transitionDelay = `${staggerMs * i}ms`;
      wrapper.appendChild(span);
      elems.push(span);
    }

    if (container) container.appendChild(wrapper);
    else document.body.appendChild(wrapper);

    function _cleanup() {
      for (const t of timers) clearTimeout(t);
      timers.length = 0;
      try { if (wrapper && wrapper.parentNode) wrapper.parentNode.removeChild(wrapper); } catch (e) {}
      active.delete(id);
    }

    // Trigger fade-in on next frame so transitions apply
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        for (let i = 0; i < elems.length; i++) {
          const el = elems[i];
          el.style.transitionProperty = 'opacity, transform';
          el.style.transitionDuration = `${fadeInMs}ms`;
          el.style.transitionDelay = `${staggerMs * i}ms`;
          el.style.opacity = '1';
          el.style.transform = 'translateY(0)';
        }
      });
    });

    // Schedule fade-out so last segment finishes at lifetimeMs (wall-clock)
    const fadeOutTriggerMs = Math.max(0, lifetimeMs - fadeOutMs);

    const promise = new Promise((resolve) => {
      const t1 = setTimeout(() => {
        // Start fade-out: reverse stagger so last segment fades last
        for (let i = 0; i < elems.length; i++) {
          const el = elems[i];
          el.style.transitionProperty = 'opacity, transform';
          el.style.transitionDuration = `${fadeOutMs}ms`;
          el.style.transitionDelay = `${staggerMs * (segCount - 1 - i)}ms`;
          el.style.opacity = '0';
          el.style.transform = 'translateY(-0.05em)';
        }
        const staggerSpan = staggerMs * Math.max(0, segCount - 1);
        const removeAfter = fadeOutMs + staggerSpan + 10;
        const t2 = setTimeout(() => {
          _cleanup();
          resolve();
        }, removeAfter);
        timers.push(t2);
      }, fadeOutTriggerMs);
      timers.push(t1);
    });

    active.set(id, { wrapper, elems, timers });
    return { id, promise };
  }

  function clear() {
    for (const [id, entry] of Array.from(active.entries())) {
      for (const t of entry.timers) clearTimeout(t);
      try { if (entry.wrapper && entry.wrapper.parentNode) entry.wrapper.parentNode.removeChild(entry.wrapper); } catch (e) {}
      active.delete(id);
    }
  }

  return { generateWord, clear };
}

/* ============================
   Scheduler: useLyricScheduler
   - Modified: Removed sequential dependency.
   - Lines schedule independently based on their own start time.
   ============================ */
export function useLyricScheduler({
  audioRef = null,
  textGenRef = null,
  defaults = {},
  debug = false
} = {}) {
  const baseOpts = {
    lineDuration: 1500,
    preDisplay: 0,
    globalOffset: 0,
    position: { x: 50, y: 80, unit: '%' },
    size: { fontSize: '48px', scale: 1 },
    fadeIn: 150,
    fadeOut: 300,
    lifetime: null,
    lifetimeMode: 'min',
    stagger: 0,
    splitMode: 'line',
    noSplit: true,
    lifetimeBuffer: 120,
    safetyMargin: 50,
    ...defaults
  };

  const opts = ref(Object.assign({}, baseOpts));
  let lines = [];
  const timers = new Map();
  const activeIds = new Map();
  const scheduledIndices = new Set();
  const shownIndices = new Set();
  let running = false;
  let pendingStart = false;
  let queuedLines = null;

  function log(...args) { if (debug) console.log('[LyricScheduler]', ...args); }

  function deepMerge(target = {}, source = {}) {
    const out = Object.assign({}, target || {});
    for (const key of Object.keys(source || {})) {
      const val = source[key];
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        out[key] = deepMerge(target ? target[key] : undefined, val);
      } else {
        out[key] = val;
      }
    }
    return out;
  }

  function resolveTextGen() {
    if (!textGenRef) return null;
    const candidate = unref(textGenRef);
    if (!candidate) return null;
    if (typeof candidate.generateWord === 'function') return candidate;
    if (candidate.value && typeof candidate.value.generateWord === 'function') return candidate.value;
    return null;
  }

  function getAudioCurrentTime() {
    const a = unref(audioRef);
    return a && typeof a.currentTime === 'number' ? a.currentTime : 0;
  }
  function getAudioPlaybackRate() {
    const a = unref(audioRef);
    return a && typeof a.playbackRate === 'number' ? a.playbackRate : 1;
  }

  function estimateSegmentsCount(text, mergedOpts) {
    if (mergedOpts && typeof mergedOpts.segmentsCount === 'number' && mergedOpts.segmentsCount > 0) {
      return Math.max(1, Math.floor(mergedOpts.segmentsCount));
    }
    const mode = (mergedOpts && mergedOpts.splitMode) || opts.value.splitMode || 'line';
    if (mode === 'char') return Math.max(1, String(text).length);
    if (mode === 'word') return Math.max(1, String(text).trim().split(/\s+/).filter(Boolean).length);
    return 1;
  }

  function parseLyrics(lyricsInput) {
    if (!lyricsInput) return [];

    if (Array.isArray(lyricsInput)) {
      return lyricsInput.map(item => {
        if (typeof item === 'string') return { text: item, start: null, end: null, props: {} };
        return {
          text: String(item.text || ''),
          start: item.start != null ? Number(item.start) : null,
          end: item.end != null ? Number(item.end) : null,
          props: item.props && typeof item.props === 'object' ? item.props : {}
        };
      }).filter(l => l.text);
    }

    const rawLines = String(lyricsInput || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const timeTagRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
    const parsed = [];

    for (const raw of rawLines) {
      let match;
      const times = [];
      while ((match = timeTagRegex.exec(raw)) !== null) {
        const mm = parseInt(match[1], 10);
        const ss = parseInt(match[2], 10);
        const ms = match[3] ? parseInt(match[3].padEnd(3, '0'), 10) : 0;
        times.push(mm * 60 + ss + ms / 1000);
      }
      const text = raw.replace(timeTagRegex, '').trim();
      if (times.length) {
        for (const t of times) parsed.push({ text, start: t, end: null, props: {} });
      } else {
        parsed.push({ text, start: null, end: null, props: {} });
      }
    }

    const hasAnyTimestamps = parsed.some(l => l.start != null);
    if (!hasAnyTimestamps) {
      let cursor = 0;
      for (const p of parsed) {
        p.start = cursor;
        p.end = cursor + (opts.value.lineDuration / 1000);
        cursor = p.end;
      }
    } else {
      for (let i = 0; i < parsed.length; i++) {
        if (parsed[i].start == null) parsed[i].start = (i > 0 && parsed[i - 1].start != null) ? parsed[i - 1].start + (opts.value.lineDuration / 1000) : 0;
        if (parsed[i].end == null) {
          const next = parsed[i + 1];
          parsed[i].end = next && next.start != null ? next.start : parsed[i].start + (opts.value.lineDuration / 1000);
        }
      }
    }

    return parsed;
  }

  function computeEffectiveLifetimeMsAudio(line, mergedOpts) {
    const mode = (mergedOpts && mergedOpts.lifetimeMode) || opts.value.lifetimeMode || 'min';

    let providedLifetime;
    if (typeof mergedOpts.lifetime === 'number' && mergedOpts.lifetime > 0) {
      providedLifetime = Math.round(mergedOpts.lifetime);
    } else if (line.end != null && line.start != null) {
      providedLifetime = Math.max(200, Math.round((line.end - line.start) * 1000));
    } else {
      providedLifetime = Math.max(200, Math.round(mergedOpts.lineDuration || opts.value.lineDuration));
    }

    const segments = estimateSegmentsCount(line.text, mergedOpts);
    const staggerMs = Math.max(0, Number(mergedOpts.stagger || 0));
    const staggerSpan = staggerMs * Math.max(0, segments - 1);
    const fadeOutMs = Math.max(0, Number(mergedOpts.fadeOut || 0));
    const buffer = Math.max(0, Number(mergedOpts.lifetimeBuffer || opts.value.lifetimeBuffer || 120));

    if (mode === 'exact') {
      return providedLifetime;
    }

    if (mode === 'min-strict') {
      const required = staggerSpan + fadeOutMs + buffer;
      const effective = Math.max(providedLifetime, required);
      return Math.round(effective);
    }

    const effective = providedLifetime + staggerSpan + fadeOutMs + buffer;
    return Math.round(effective);
  }

  function clearAll() {
    for (const tid of timers.values()) clearTimeout(tid);
    timers.clear();

    const api = resolveTextGen();
    if (api && typeof api.clear === 'function') {
      try { api.clear(); } catch (e) { /* ignore */ }
    }
    activeIds.clear();
    scheduledIndices.clear();
    shownIndices.clear();
  }

  function scheduleLine(index) {
    const line = lines[index];
    if (!line) return;
    
    // If already shown or currently scheduled/in-flight, skip
    if (shownIndices.has(index) || scheduledIndices.has(index)) return;

    // REMOVED: Check for previous line completion. 
    // Lines now schedule based solely on their own timestamp.

    const merged = deepMerge(opts.value, line.props || {});
    const targetStart = (line.start != null ? line.start : 0) + (merged.globalOffset || 0);
    const displayAt = targetStart - ((merged.preDisplay || 0) / 1000);

    const now = getAudioCurrentTime();
    const playbackRate = getAudioPlaybackRate();

    // Calculate delay. 
    // Note: We no longer calculate 'earliestStartSec' based on previous line.
    const delaySec = displayAt - now;
    const delayMs = Math.max(0, Math.round(delaySec * 1000 / playbackRate));
    
    // Determine if we should show immediately (if we are late enough or right on time)
    // We check against line.end to ensure we don't show a line that should already be finished.
    const showImmediately = delayMs <= 0 && (line.end == null || line.end > now);

    const doShow = async () => {
      const api = resolveTextGen();
      if (!api || typeof api.generateWord !== 'function') {
        log('generateWord not available at show time; skipping', index, line.text);
        scheduledIndices.delete(index);
        return;
      }

      // REMOVED: Wait logic for previous line end time.

      // Mark as scheduled to prevent double-scheduling
      scheduledIndices.add(index);

      const actualStartSec = getAudioCurrentTime();

      const effectiveLifetimeMsAudio = computeEffectiveLifetimeMsAudio(line, merged);
      const safetyMs = Math.max(0, Number(merged.safetyMargin || opts.value.safetyMargin || 50));
      const effectiveLifetimeMsAudioWithSafety = effectiveLifetimeMsAudio + safetyMs;

      // Scale wall-clock time
      const effectiveLifetimeMsWall = Math.max(0, Math.round(effectiveLifetimeMsAudioWithSafety / playbackRate));
      const scaledFadeIn = Math.max(0, Math.round((merged.fadeIn || 0) / playbackRate));
      const scaledFadeOut = Math.max(0, Math.round((merged.fadeOut || 0) / playbackRate));
      const scaledStagger = Math.max(0, Math.round((merged.stagger || 0) / playbackRate));

      let result;
      try {
        const genOptions = Object.assign({}, merged, {
          lifetime: effectiveLifetimeMsWall,
          fadeIn: scaledFadeIn,
          fadeOut: scaledFadeOut,
          stagger: scaledStagger
        });
        log('calling generateWord', { index, text: line.text, genOptions });

        result = api.generateWord(line.text, genOptions);
        if (result && typeof result.then === 'function') {
          result = await result;
        }
      } catch (err) {
        scheduledIndices.delete(index);
        console.error('generateWord threw or rejected for line', index, err);
        return;
      }

      activeIds.set(index, result);

      // Lifetime timeout
      const lifetimePromise = new Promise(resolve => {
        const tid = setTimeout(() => {
          timers.delete(index);
          resolve();
        }, effectiveLifetimeMsWall + 50);
        timers.set(index, tid);
      });

      const genPromise = (result && result.promise && typeof result.promise.then === 'function')
        ? result.promise.catch(() => {})
        : Promise.resolve();

      Promise.all([genPromise, lifetimePromise]).then(() => {
        shownIndices.add(index);
        activeIds.delete(index);
        scheduledIndices.delete(index);
        log('line finished', index, line.text);
      }).catch((err) => {
        shownIndices.add(index);
        activeIds.delete(index);
        scheduledIndices.delete(index);
        console.warn('line finished with error', index, err);
      });
    };

    if (showImmediately) doShow();
    else {
      const tid = setTimeout(() => {
        timers.delete(index);
        doShow();
      }, delayMs);
      timers.set(index, tid);
    }
  }

  function scheduleAll() {
    if (!running) return;
    // Clear pending timers but keep activeIds running
    for (const tid of timers.values()) clearTimeout(tid);
    timers.clear();
    
    // Schedule all lines
    for (let i = 0; i < lines.length; i++) scheduleLine(i);
  }

  function onPlay() { running = true; scheduleAll(); }
  function onPause() { for (const id of timers.values()) clearTimeout(id); timers.clear(); running = false; }
  function onSeeked() {
    scheduledIndices.clear();
    shownIndices.clear();
    activeIds.clear(); // Visuals will be cleared by textGen.clear() usually, or we accept the glitch
    scheduleAll();
  }
  function onRateChange() { scheduleAll(); }
  function onTimeUpdate() { if (running) scheduleAll(); }

  function attachAudioListeners() {
    const a = unref(audioRef);
    if (!a) return;
    a.addEventListener('play', onPlay);
    a.addEventListener('pause', onPause);
    a.addEventListener('seeked', onSeeked);
    a.addEventListener('ratechange', onRateChange);
    a.addEventListener('timeupdate', onTimeUpdate);
  }
  function detachAudioListeners() {
    const a = unref(audioRef);
    if (!a) return;
    a.removeEventListener('play', onPlay);
    a.removeEventListener('pause', onPause);
    a.removeEventListener('seeked', onSeeked);
    a.removeEventListener('ratechange', onRateChange);
    a.removeEventListener('timeupdate', onTimeUpdate);
  }

  async function loadLyrics(lyricsSource) {
    let lyricsTextOrArray = null;
    if (typeof lyricsSource === 'function') lyricsTextOrArray = await lyricsSource();
    else lyricsTextOrArray = lyricsSource;

    const parsed = parseLyrics(lyricsTextOrArray);
    if (!resolveTextGen()) {
      queuedLines = parsed;
      lines = parsed;
      return lines.slice();
    }
    lines = parsed;
    return lines.slice();
  }

  function start() {
    if (!lines || !lines.length) {
      console.warn('No lines loaded; call loadLyrics first.');
      return;
    }
    if (!resolveTextGen()) {
      pendingStart = true;
      log('textGen not ready; start pending');
      return;
    }
    running = true;
    pendingStart = false;
    attachAudioListeners();
    scheduleAll();
  }

  function stop() {
    running = false;
    pendingStart = false;
    detachAudioListeners();
    clearAll();
  }

  function updateStyle(newOpts = {}) {
    opts.value = deepMerge(opts.value, newOpts);
    if (running) scheduleAll();
  }

  function setTextGen(newTextGenRef) {
    textGenRef = newTextGenRef;
    const api = resolveTextGen();
    if (api && queuedLines) {
      lines = queuedLines;
      queuedLines = null;
      if (pendingStart) start();
    }
  }

  function getLines() { return lines.slice(); }

  onMounted(() => {
    if (unref(audioRef)) attachAudioListeners();
  });
  onBeforeUnmount(() => {
    detachAudioListeners();
    clearAll();
  });

  watch(
    () => unref(textGenRef),
    (newVal) => {
      const api = resolveTextGen();
      if (api) {
        if (queuedLines) {
          lines = queuedLines;
          queuedLines = null;
        }
        if (pendingStart && lines && lines.length) {
          nextTick().then(() => { try { start(); } catch (e) { console.error(e); } });
        }
      }
    },
    { immediate: true }
  );

  watch(audioRef, (newVal, oldVal) => {
    if (oldVal) detachAudioListeners();
    if (newVal) attachAudioListeners();
  });

  return {
    loadLyrics,
    start,
    stop,
    updateStyle,
    setTextGen,
    getLines,
    opts
  };
}