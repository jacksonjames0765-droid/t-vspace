import { ref, watch, onBeforeUnmount } from "vue";

/**
 * useEffects
 *
 * @param {Object} options
 *  - canvasRef: ref to <canvas> element
 *  - effectMap: { key: EffectClass }
 *  - mode: "single" | "multiple"
 *  - defaultValue: string | string[] initial selection
 */
export function useEffects({ canvasRef, effectMap = {}, mode = "single", defaultValue = mode === "multiple" ? [] : "" }) {
  const selected = ref(mode === "multiple" ? [...(defaultValue || [])] : (defaultValue || ""));
  const instances = ref({}); // key -> instance for multiple; single stored at instances.value.__single
  let singleKey = null;

  function createInstance(key) {
    const EffectClass = effectMap[key];
    if (!EffectClass || !canvasRef?.value) return null;
    try {
      const inst = new EffectClass(canvasRef.value);
      if (typeof inst.start === "function") inst.start();
      return inst;
    } catch (err) {
      // production: consider logging to telemetry
      console.error(`Failed to start effect ${key}`, err);
      return null;
    }
  }

  function stopInstance(inst) {
    try {
      if (!inst) return;
      if (typeof inst.stop === "function") inst.stop();
    } catch (err) {
      console.error("Error stopping effect instance", err);
    }
  }

  // Single mode operations
  function startEffect(key = null) {
    if (mode !== "single") return;
    const k = key ?? selected.value;
    // stop previous
    if (instances.value.__single) {
      stopInstance(instances.value.__single);
      instances.value.__single = null;
      singleKey = null;
    }
    if (!k) return;
    const inst = createInstance(k);
    if (inst) {
      instances.value.__single = inst;
      singleKey = k;
    }
  }

  function stopEffect() {
    if (mode !== "single") return;
    if (instances.value.__single) {
      stopInstance(instances.value.__single);
      instances.value.__single = null;
      singleKey = null;
    }
  }

  // Multiple mode operations
  function startEffects(keys = null) {
    if (mode !== "multiple") return;
    const want = new Set(keys ?? selected.value ?? []);
    // stop ones not wanted
    for (const k of Object.keys(instances.value)) {
      if (k === "__single") continue;
      if (!want.has(k)) {
        stopInstance(instances.value[k]);
        delete instances.value[k];
      }
    }
    // start missing ones
    for (const k of want) {
      if (!instances.value[k]) {
        const inst = createInstance(k);
        if (inst) instances.value[k] = inst;
      }
    }
  }

  function stopAll() {
    for (const k of Object.keys(instances.value)) {
      if (k === "__single") {
        stopInstance(instances.value.__single);
      } else {
        stopInstance(instances.value[k]);
      }
      delete instances.value[k];
    }
    instances.value = {};
    singleKey = null;
  }

  function toggleEffect(key) {
    if (mode === "multiple") {
      const arr = new Set(selected.value || []);
      if (arr.has(key)) arr.delete(key);
      else arr.add(key);
      selected.value = [...arr];
    } else {
      selected.value = selected.value === key ? "" : key;
    }
  }

  function resize() {
    // call resize on all running instances if provided
    for (const k of Object.keys(instances.value)) {
      const inst = instances.value[k];
      if (inst && typeof inst.resize === "function") {
        try { inst.resize(); } catch (err) { console.error("resize error", err); }
      }
    }
  }

  // watchers to react to selected changes
  if (mode === "single") {
    watch(selected, (val) => {
      // start the new effect and stop previous
      startEffect(val);
    }, { immediate: false });
  } else {
    watch(selected, (val) => {
      startEffects(val);
    }, { immediate: false, deep: true });
  }

  // cleanup
  onBeforeUnmount(() => {
    stopAll();
  });

  return {
    // reactive state
    selected,
    // single mode API
    startEffect,
    stopEffect,
    // multiple mode API
    startEffects,
    stopAll,
    // common
    toggleEffect,
    resize,
    // helper for introspection
    _instances: instances,
  };
}
