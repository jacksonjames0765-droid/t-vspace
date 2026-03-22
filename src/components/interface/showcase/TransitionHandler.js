import { createApp, defineComponent, ref, computed, reactive, h, onMounted, onBeforeUnmount } from 'vue';

const DEFAULTS = {
  duration: 150,
  easing: 'linear',
  background: '#000',
  blockPointerWhenVisible: true,
  contentScale: 1,
  initialVisible: false
};

/* Tiny event emitter */
function createEmitter() {
  const map = new Map();
  return {
    on(evt, h) {
      if (!map.has(evt)) map.set(evt, new Set());
      map.get(evt).add(h);
    },
    off(evt, h) {
      if (!map.has(evt)) return;
      map.get(evt).delete(h);
    },
    emit(evt, payload) {
      const set = map.get(evt);
      if (!set) return;
      for (const h of Array.from(set)) {
        try { h(payload); } catch (e) { console.error('transition-screen event error', e); }
      }
    }
  };
}

let _emitter = createEmitter();
const uiState = reactive({ ...DEFAULTS });

const TransitionOverlay = defineComponent({
  name: 'TransitionOverlaySingleton',
  setup(props, { expose }) {
    // visible = true means overlay is visible (fades in to opacity 1)
    // visible = false means overlay is hidden (fades out to opacity 0)
    const visible = ref(uiState.initialVisible);
    const animating = ref(false);
    const pendingAction = ref(null);
    let pendingResolve = null;
    let fallbackTimer = null;
    const rootRef = ref(null);

    const notify = (evt, payload) => _emitter.emit(evt, payload);

    function clearFallback() {
      if (fallbackTimer) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
    }

    async function show() {
      if (visible.value && !animating.value) {
        notify('entered');
        return true;
      }
      pendingAction.value = 'show';
      animating.value = true;
      visible.value = true; // Triggers transition to opacity 1
      notify('start', { action: 'show' });

      clearFallback();
      return await new Promise((resolve) => {
        pendingResolve = resolve;
        fallbackTimer = setTimeout(() => {
          if (pendingResolve) {
            pendingResolve(true);
            pendingResolve = null;
          }
          animating.value = false;
          pendingAction.value = null;
          clearFallback();
          notify('entered');
          notify('end', { action: 'show' });
        }, uiState.duration + 80);
      });
    }

    async function hide() {
      if (!visible.value && !animating.value) {
        notify('exited');
        return true;
      }
      pendingAction.value = 'hide';
      animating.value = true;
      notify('start', { action: 'hide' });
      visible.value = false; // Triggers transition to opacity 0

      clearFallback();
      return await new Promise((resolve) => {
        pendingResolve = resolve;
        fallbackTimer = setTimeout(() => {
          if (pendingResolve) {
            pendingResolve(true);
            pendingResolve = null;
          }
          animating.value = false;
          pendingAction.value = null;
          clearFallback();
          notify('exited');
          notify('end', { action: 'hide' });
        }, uiState.duration + 80);
      });
    }

    function onTransitionEnd(ev) {
      if (!animating.value || !rootRef.value || ev.target !== rootRef.value || ev.propertyName !== 'opacity') return;

      clearFallback();

      if (pendingAction.value === 'show' && visible.value) {
        animating.value = false;
        pendingAction.value = null;
        if (pendingResolve) pendingResolve(true);
        pendingResolve = null;
        notify('entered');
        notify('end', { action: 'show' });
      } else if (pendingAction.value === 'hide' && !visible.value) {
        animating.value = false;
        pendingAction.value = null;
        if (pendingResolve) pendingResolve(true);
        pendingResolve = null;
        notify('exited');
        notify('end', { action: 'hide' });
      }
    }

    onMounted(() => {
      if (rootRef.value) rootRef.value.addEventListener('transitionend', onTransitionEnd);
    });

    onBeforeUnmount(() => {
      if (rootRef.value) rootRef.value.removeEventListener('transitionend', onTransitionEnd);
      clearFallback();
    });

    expose({ show, hide, visible });

    const backdropStyle = computed(() => ({
      background: uiState.background,
      opacity: visible.value ? 1 : 0,
      transition: `opacity ${uiState.duration}ms ${uiState.easing}`
    }));

    const contentStyle = computed(() => ({
      opacity: visible.value ? 1 : 0,
      transition: `opacity ${uiState.duration}ms ${uiState.easing}, transform ${uiState.duration}ms ${uiState.easing}`,
      transform: visible.value ? `scale(${uiState.contentScale})` : `scale(1)`
    }));

    return () => {
      return h('div', {
        ref: rootRef,
        class: ['ts-overlay', { visible: visible.value }],
        role: 'dialog',
        style: {
          pointerEvents: (visible.value && uiState.blockPointerWhenVisible) ? 'auto' : 'none',
          opacity: visible.value ? 1 : 0,
          transition: `opacity ${uiState.duration}ms ${uiState.easing}`
        }
      }, [
        h('div', { class: 'ts-backdrop', style: backdropStyle.value }),
        h('div', {
          class: 'ts-content',
          style: contentStyle.value,
          'aria-hidden': 'true'
        })
      ]);
    };
  }
});

/* CSS Injection */
const STYLE_TAG_ID = 'transition-screen-singleton-styles';
if (typeof document !== 'undefined' && !document.getElementById(STYLE_TAG_ID)) {
  const style = document.createElement('style');
  style.id = STYLE_TAG_ID;
  style.textContent = `
    .ts-overlay { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; z-index: 2147483646; opacity: 0; pointer-events: none; }
    .ts-overlay.visible { opacity: 1; pointer-events: auto; }
    .ts-backdrop { position: absolute; inset: 0; opacity: 0; will-change: opacity; background: ${DEFAULTS.background}; }
    .ts-overlay.visible .ts-backdrop { opacity: 1; }
    .ts-content { position: relative; z-index: 2; opacity: 0; will-change: opacity, transform; pointer-events: none; }
    .ts-overlay.visible .ts-content { opacity: 1; }
  `;
  document.head.appendChild(style);
}

/* Singleton Management */
let _internalInstance = null;
let _mountEl = null;

export async function init(userDefaults = {}) {
  if (_internalInstance) return _internalInstance;

  Object.assign(uiState, userDefaults);

  _mountEl = document.createElement('div');
  _mountEl.setAttribute('id', 'transition-screen-singleton-root');
  document.body.appendChild(_mountEl);

  const app = createApp(TransitionOverlay);
  const vm = app.mount(_mountEl);

  const api = {
    init: async (opts = {}) => {
      if (opts && Object.keys(opts).length) Object.assign(uiState, opts);
      return api;
    },
    show: async (opts = {}) => {
      if (opts && Object.keys(opts).length) Object.assign(uiState, opts);
      return await vm.show();
    },
    hide: async (opts = {}) => {
      if (opts && Object.keys(opts).length) Object.assign(uiState, opts);
      return await vm.hide();
    },
    toggle: async (opts = {}) => {
      if (opts && Object.keys(opts).length) Object.assign(uiState, opts);
      return vm.visible.value ? api.hide() : api.show();
    },
    isVisible: () => Boolean(vm.visible && vm.visible.value),
    setOptions: (opts = {}) => {
      if (opts && typeof opts === 'object') Object.assign(uiState, opts);
    },
    setContent: (htmlOrNode) => {
      const root = _mountEl.querySelector('.ts-content');
      if (!root) return;
      root.innerHTML = '';
      if (typeof htmlOrNode === 'string') root.innerHTML = htmlOrNode;
      else if (htmlOrNode instanceof Node) root.appendChild(htmlOrNode);
    },
    on: (evt, handler) => _emitter.on(evt, handler),
    off: (evt, handler) => _emitter.off(evt, handler),
    destroy: () => {
      try {
        app.unmount();
        if (_mountEl && _mountEl.parentNode) _mountEl.parentNode.removeChild(_mountEl);
      } catch (e) {
        console.warn('transition-screen destroy error', e);
      }
      _internalInstance = null;
      _mountEl = null;
      _emitter = createEmitter();
    }
  };

  _internalInstance = api;
  return _internalInstance;
}

export const getInstance = () => _internalInstance;
const transitionScreen = { init, getInstance, createTransitionScreen: init };
export default transitionScreen;
