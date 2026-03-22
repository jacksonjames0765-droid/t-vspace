// useProceduralText.js
import { ref, reactive } from 'vue'

// Utility helpers
const now = () => performance.now()
const isNumber = (v) => typeof v === 'number' && !Number.isNaN(v)

export function useProceduralText(defaults = {}) {
  const activeWords = ref([])
  let _idCounter = 1
  let _paused = false
  const _events = new Map()

  const defaultOptions = Object.assign({
    fadeIn: 100, fadeOut: 120, lifetime: 2000, stagger: 50,
    background: {
      enabled: true, color: 'rgba(255, 255, 255, 0.08)', blur: 6,
      padding: '6px 10px', borderRadius: '8px', opacity: 0.95, zIndex: 1
    },
    pointerEvents: false,
    size: { fontSize: null, scale: 1 },
    position: { x: null, y: null, unit: 'px' },
    transform: { rotate: 0, skewX: 0, skewY: 0 },
    className: '',
    style: {},
    zIndex: null
  }, defaults)

  // Simple event emitter
  const on = (event, handler) => {
    if (!_events.has(event)) _events.set(event, new Set())
    _events.get(event).add(handler)
  }
  const off = (event, handler) => {
    if (!_events.has(event)) return
    _events.get(event).delete(handler)
  }
  const _emit = (event, payload) => {
    const set = _events.get(event)
    if (!set) return
    for (const h of Array.from(set)) {
      try { h(payload) } catch (e) { console.error('ptg event error', e) }
    }
  }

  const _mergeOptions = (opts) => {
    const merged = Object.assign({}, defaultOptions, opts)
    merged.background = Object.assign({}, defaultOptions.background || {}, (opts && opts.background) || {})
    merged.size = Object.assign({}, defaultOptions.size || {}, (opts && opts.size) || {})
    merged.position = Object.assign({}, defaultOptions.position || {}, (opts && opts.position) || {})
    merged.transform = Object.assign({}, defaultOptions.transform || {}, (opts && opts.transform) || {})
    merged.fadeIn = isNumber(merged.fadeIn) ? Math.max(0, merged.fadeIn) : 100
    merged.fadeOut = isNumber(merged.fadeOut) ? Math.max(0, merged.fadeOut) : 120
    merged.lifetime = isNumber(merged.lifetime) ? Math.max(0, merged.lifetime) : 2000
    merged.stagger = isNumber(merged.stagger) ? Math.max(0, merged.stagger) : 50
    return merged
  }

  // Build inline style objects for wrapper and word
  const _buildStyles = (options) => {
    const wrapper = {}
    const word = {}

    if (isNumber(options.position.x) || isNumber(options.position.y)) {
      wrapper.position = 'absolute'
      if (isNumber(options.position.x)) wrapper.left = `${options.position.x}${options.position.unit || 'px'}`
      if (isNumber(options.position.y)) wrapper.top = `${options.position.y}${options.position.unit || 'px'}`
    } else {
      wrapper.position = 'relative'
    }

    if (options.size?.fontSize) wrapper.fontSize = options.size.fontSize
    if (isNumber(options.size?.scale) && options.size.scale !== 1) {
      word.transform = `scale(${options.size.scale})`
      word.transformOrigin = 'left top'
    }

    const t = []
    if (isNumber(options.transform?.rotate) && options.transform.rotate !== 0) t.push(`rotate(${options.transform.rotate}deg)`)
    if (isNumber(options.transform?.skewX) && options.transform.skewX !== 0) t.push(`skewX(${options.transform.skewX}deg)`)
    if (isNumber(options.transform?.skewY) && options.transform.skewY !== 0) t.push(`skewY(${options.transform.skewY}deg)`)
    if (t.length) wrapper.transform = t.join(' ')

    if (isNumber(options.zIndex)) wrapper.zIndex = options.zIndex

    wrapper.pointerEvents = options.pointerEvents ? 'auto' : 'none'
    Object.assign(wrapper, options.style || {})

    if (options.background?.enabled && options.background.padding) {
      wrapper.padding = options.background.padding
    }

    // Preserve spaces and wrapping so plain spaces in the text are rendered
    wrapper.whiteSpace = 'pre-wrap'

    return { wrapper, word }
  }

  const generateWord = (text, opts = {}) => {
    if (typeof text !== 'string' || text.length === 0) throw new TypeError('text must be a non-empty string')

    const id = _idCounter++
    const options = _mergeOptions(opts)

    // Create reactive letters with explicit animation properties and visible-state fields
    // Convert plain spaces to non-breaking spaces so they are preserved when rendered
    const letters = Array.from(text).map((ch, i) => {
      const displayChar = ch === ' ' ? '\u00A0' : ch
      return reactive({
        char: displayChar,
        animationName: 'ptg-fade-in',
        animationDuration: `${options.fadeIn}ms`,
        animationTimingFunction: 'ease',
        animationFillMode: 'both',      // keep 0% state during delay
        animationDelay: `${i * options.stagger}ms`,
        playState: 'running',
        animationPlayState: 'running',
        // explicit visual state fields to preserve between animations
        opacity: undefined,
        transform: undefined
      })
    })

    const styles = _buildStyles(options)

    const meta = reactive({
      id,
      text,
      options,
      letters,
      containerStyle: styles.wrapper,
      wordStyle: styles.word,
      createdAt: now(),
      timeouts: [],
      state: 'running',
      bgPlayState: 'running',
      _resolve: null
    })

    const promise = new Promise((resolve) => { meta._resolve = resolve })

    activeWords.value.push(meta)
    requestAnimationFrame(() => {})

    _startLetterAnimations(meta)

    _emit('created', { id, text, options })

    try {
      const lettersSnapshot = JSON.parse(JSON.stringify(meta.letters.map(l => ({
        char: l.char,
        animationName: l.animationName,
        animationDuration: l.animationDuration,
        animationDelay: l.animationDelay,
        playState: l.playState
      }))))
      // console.log('letters snapshot after create', lettersSnapshot)
    } catch (e) {
      // ignore serialization errors
    }

    return { id, promise }
  }

  const setWordPosition = (id, x = null, y = null, unit = 'px') => {
    const meta = activeWords.value.find(w => w.id === id)
    if (!meta) return false
    meta.options.position.x = isNumber(x) ? x : null
    meta.options.position.y = isNumber(y) ? y : null
    meta.options.position.unit = unit
    const styles = _buildStyles(meta.options)
    meta.containerStyle = styles.wrapper
    meta.wordStyle = styles.word
    return true
  }

  const setWordSize = (id, size = {}) => {
    const meta = activeWords.value.find(w => w.id === id)
    if (!meta) return false
    meta.options.size = Object.assign({}, meta.options.size || {}, size)
    const styles = _buildStyles(meta.options)
    meta.containerStyle = styles.wrapper
    meta.wordStyle = styles.word
    return true
  }

  // Core animation lifecycle: preserve final state after fade-in, then start fade-out cleanly
  const _startLetterAnimations = (meta) => {
    const { letters, options } = meta
    const totalLetters = letters.length
    const { fadeIn, fadeOut, stagger, lifetime } = options

    const lastLetterDelay = (totalLetters - 1) * stagger
    const fadeOutStart = lastLetterDelay + fadeIn + lifetime

    // After each letter's fade-in completes, preserve its final visible state
    letters.forEach((l, i) => {
      const clearAfter = i * stagger + fadeIn + 20
      const clearTimeoutId = setTimeout(() => {
        // Only preserve if still the fade-in animation (avoid clobbering if already changed)
        if (l.animationName === 'ptg-fade-in') {
          // compute and store final visual state so element doesn't snap back to base CSS
          l.opacity = '1'
          l.transform = 'translateY(0) scale(1)'

          // clear animation properties but keep the visible state
          l.animationName = 'none'
          l.animationDelay = '0ms'
          l.animationDuration = '0ms'
          l.animationPlayState = 'paused'
          l.playState = 'paused'
        }
      }, clearAfter)
      meta.timeouts.push(clearTimeoutId)
    })

    // Schedule fade-out using a clean restart approach that avoids a transient transparent fallback
    const fadeOutTimeout = setTimeout(() => {
      letters.forEach((l, i) => {
        // Ensure the letter is visible before starting fade-out
        l.opacity = '1'
        l.transform = 'translateY(0) scale(1)'

        // Clear any lingering animation state quickly, then start fade-out on next frame
        l.animationName = 'none'
        l.animationPlayState = 'paused'
        l.playState = 'paused'
        l.animationDelay = '0ms'

        // Use rAF to force a fresh animation lifecycle
        requestAnimationFrame(() => {
          l.animationName = 'ptg-fade-out'
          l.animationDuration = `${fadeOut}ms`
          l.animationTimingFunction = 'ease'
          l.animationFillMode = 'forwards'
          l.animationDelay = `${i * stagger}ms`
          l.playState = 'running'
          l.animationPlayState = 'running'
        })
      })
    }, fadeOutStart)

    meta.timeouts.push(fadeOutTimeout)

    const removalTime = fadeOutStart + fadeOut + (totalLetters - 1) * stagger + 20
    const removalTimeout = setTimeout(() => _finishWord(meta.id), removalTime)
    meta.timeouts.push(removalTimeout)

    _emit('started', { id: meta.id, text: meta.text, options })
  }

  const _finishWord = (id) => {
    const index = activeWords.value.findIndex(w => w.id === id)
    if (index === -1) return
    const meta = activeWords.value[index]

    if (meta.state === 'finished') return
    meta.state = 'finished'

    for (const t of meta.timeouts) clearTimeout(t)
    activeWords.value.splice(index, 1)

    if (meta._resolve) meta._resolve({ id, text: meta.text })
    _emit('ended', { id, text: meta.text })
  }

  const stopWord = (id) => {
    const index = activeWords.value.findIndex(w => w.id === id)
    if (index === -1) return false
    const meta = activeWords.value[index]

    meta.state = 'stopped'
    for (const t of meta.timeouts) clearTimeout(t)
    activeWords.value.splice(index, 1)

    if (meta._resolve) meta._resolve({ id, stopped: true })
    _emit('stopped', { id })
    return true
  }

  const clear = () => {
    for (const word of [...activeWords.value]) stopWord(word.id)
    _emit('cleared')
  }

  const pause = () => {
    if (_paused) return
    _paused = true
    for (const meta of activeWords.value) {
      meta.state = 'paused'
      meta.bgPlayState = 'paused'
      meta.letters.forEach(l => {
        l.playState = 'paused'
        l.animationPlayState = 'paused'
      })
      for (const t of meta.timeouts) clearTimeout(t)
      meta.timeouts = []
    }
    _emit('paused')
  }

  const resume = () => {
    if (!_paused) return
    _paused = false
    for (const meta of activeWords.value) {
      meta.state = 'running'
      meta.bgPlayState = 'running'
      meta.letters.forEach(l => {
        l.playState = 'running'
        l.animationPlayState = 'running'
      })

      const grace = 300
      const fadeOutTimeout = setTimeout(() => {
        meta.letters.forEach((l, i) => {
          // start fade-out cleanly on resume
          l.animationName = 'none'
          l.animationPlayState = 'paused'
          l.playState = 'paused'
          l.animationDelay = '0ms'

          requestAnimationFrame(() => {
            l.animationName = 'ptg-fade-out'
            l.animationDuration = `${meta.options.fadeOut}ms`
            l.animationTimingFunction = 'ease'
            l.animationFillMode = 'forwards'
            l.animationDelay = `${i * meta.options.stagger}ms`
            l.playState = 'running'
            l.animationPlayState = 'running'
          })
        })
        const removalTime = (meta.letters.length - 1) * meta.options.stagger + meta.options.fadeOut + 20
        const removalTimeout = setTimeout(() => _finishWord(meta.id), removalTime)
        meta.timeouts.push(removalTimeout)
      }, grace)
      meta.timeouts.push(fadeOutTimeout)
    }
    _emit('resumed')
  }

  return {
    activeWords,
    generateWord,
    stopWord,
    clear,
    pause,
    resume,
    on,
    off,
    setWordPosition,
    setWordSize
  }
}
