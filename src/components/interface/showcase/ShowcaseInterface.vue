<template>
  <ShowcaseLayer ref="showcaseRef" />

  <div
    class="effect-toggle-panel"
    :class="{ visible: showPanel }"
    v-show="showPanel"
    role="dialog"
    :aria-hidden="(!showPanel).toString()"
    :inert="!showPanel"
    :tabindex="showPanel ? 0 : -1"
    aria-label="Password entry panel"
  >
    <div class="bg-ui">
      <div class="ui-header">
        <div style="display:flex;align-items:center;gap:10px">
          <div>
            <div class="title">Enter Password</div>
            <div class="sub"> Hint : Enter your 'nickname'</div>
          </div>
        </div>
      </div>

      <div class="list" style="padding: 8px 0;">
        <div class="list-item" :class="{ active: focused }" :style="effectRgbStyle">
          <div style="flex:1; display:flex; flex-direction:column; gap:8px;">
            <label class="title" for="passwordInput">Password</label>

            <div style="display:flex; gap:8px; align-items:center;">
              <input
                id="passwordInput"
                ref="passwordInput"
                v-model="password"
                :type="showPassword ? 'text' : 'password'"
                class="password-field"
                @focus="focused = true"
                @blur="focused = false"
                @keyup.enter="onEnter"
                :aria-invalid="isInvalid.toString()"
                :placeholder="placeholder"
                autocomplete="current-password"
              />

              <button
                class="btn"
                @click="toggleShowPassword"
                :aria-pressed="showPassword.toString()"
              >
                <svg v-if="!showPassword" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="effect-icon"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12z"></path><circle cx="12" cy="12" r="3"></circle></svg>
                <svg v-else xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="effect-icon"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a21.86 21.86 0 0 1 5.06-6.06"></path><path d="M1 1l22 22"></path></svg>
              </button>
            </div>

            <div class="sub" v-if="isInvalid" style="color: #ff6b6b;">Password is composed of 7 characters.</div>
          </div>
        </div>
      </div>

      <div class="ui-footer">
        <button
          class="btn"
          :disabled="isEnterDisabled"
          @click="onEnter"
          aria-label="Enter password"
        >
          Enter
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, nextTick, defineEmits, defineExpose } from 'vue';
import ShowcaseLayer from './ShowcaseLayer.vue';

const emit = defineEmits(['enter']);

/* Core reactive state (retained) */
const password = ref('');
const showPassword = ref(false);
const focused = ref(false);
const showPanel = ref(false);

const minLength = 6;
const placeholder = '••••••••';

/* Validation/computed */
const isInvalid = computed(() => password.value.length > 0 && password.value.length < minLength);
const isEnterDisabled = computed(() => password.value.length < minLength);

/* Template refs */
const passwordInput = ref(null);
const showcaseRef = ref(null); // ADDED: Ref to access ShowcaseLayer's exposed APIs

/* Toggle password visibility */
function toggleShowPassword() {
  showPassword.value = !showPassword.value;
  nextTick(() => {
    passwordInput.value?.focus?.();
  });
}

/* Enter handler (emits event for parent) */
function onEnter() {
  if (isEnterDisabled.value) return;

  // ADDED: Check if the password is correct, and if so, trigger the start API
  if (password.value.toLowerCase() === 'senator') {
    showcaseRef.value?.setLyricsSource(async () => {
      const r = await fetch('/assets/lyrics/never-enough.txt');
      return await r.text();
    });
    showcaseRef.value?.start({
        transitionOptions : {
            duration : 1000,
            delay : 3000,
        }
    });
  }

  emit('enter', password.value);
  // Clear input for security; remove if you prefer to keep it
  password.value = '';
}

/* New toggle function that toggles the UI panel.
   This is the exposed API the user requested. It returns the new visible state. */
function toggle() {
  showPanel.value = !showPanel.value;
  // If panel becomes visible, focus the input
  if (showPanel.value) {
    nextTick(() => passwordInput.value?.focus?.());
  }
  return showPanel.value;
}

/* Expose the toggle function so parent components can call it via template ref:
   <PasswordPanel ref="pwPanel" /> then call: this.$refs.pwPanel.toggle() */
defineExpose({ toggle });

/* Effect RGB style (kept from original) */
const effectRgb = ref('76,217,100');
const effectRgbStyle = computed(() => ({ '--effect-rgb': effectRgb.value }));
</script>

<style scoped>
.effect-canvas {
  position: fixed;
  top: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  pointer-events: none;
  z-index: -1;
}

.effect-toggle-panel {
  --panel-bg: rgba(18, 18, 18, 0.95);
  --accent: #4cd964;
  --text-dim: rgba(255, 255, 255, 0.6);
  position: fixed;
  left: 50%;
  bottom: 110px;
  transform: translateX(-50%) translateY(20px);
  opacity: 0;
  transition: opacity 0.4s cubic-bezier(0.16, 1, 0.3, 1), transform 0.4s cubic-bezier(0.16, 1, 0.3, 1);
  /* keep pointer-events none by default; visible class enables interactions */
  pointer-events: none;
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
  z-index: 2147483646;
}

/* When visible, allow pointer events and animate */
.effect-toggle-panel.visible {
  opacity: 1;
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
}

.ui-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 8px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.04);
}

.list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 34vh;
  overflow: auto;
}

.list-item {
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 8px;
  border-radius: 12px;
  cursor: pointer;
  transition: all 0.2s ease;
  border: 1px solid transparent;
}

.list-item:hover {
  background: rgba(255, 255, 255, 0.03);
}

/* Dynamic Active State */
.list-item.active {
  /* Uses the --effect-rgb variable passed via :style */
  background: linear-gradient(90deg, rgba(var(--effect-rgb), 0.12), rgba(var(--effect-rgb), 0.02));
  border-color: rgba(var(--effect-rgb), 0.3);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
}

.list-item.active .title {
  color: rgb(var(--effect-rgb));
}

.list-item img {
  width: 72px;
  height: 44px;
  object-fit: cover;
  border-radius: 8px;
}

.title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  font-size: 14px;
}

.effect-icon {
  display: inline-flex;
  opacity: 0.9;
}

.sub {
  font-size: 12px;
  color: var(--text-dim);
}

.ui-footer {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid rgba(255, 255, 255, 0.04);
  display: flex;
  justify-content: center;
}

.btn {
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.04);
  color: #fff;
  padding: 8px 16px;
  border-radius: 10px;
  cursor: pointer;
  font-weight: 600;
  transition: all 0.2s ease;
}

.btn:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.1);
}

.btn:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}

.index {
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--accent);
  background: rgba(76, 217, 100, 0.1);
  padding: 2px 8px;
  border-radius: 20px;
}

/* Additional styles for the password input */
.password-field {
  flex: 1;
  background: rgba(255,255,255,0.02);
  border: 1px solid rgba(255,255,255,0.04);
  color: #fff;
  padding: 10px 12px;
  border-radius: 10px;
  outline: none;
  font-size: 14px;
  transition: box-shadow 0.18s ease, border-color 0.18s ease;
}

.password-field::placeholder {
  color: rgba(255,255,255,0.18);
}

.password-field:focus {
  box-shadow: 0 6px 18px rgba(76,217,100,0.08);
  border-color: rgba(76,217,100,0.28);
}

/* Responsive tweaks */
@media (max-width: 420px) {
  .effect-toggle-panel {
    bottom: 80px;
    padding: 12px 14px;
  }
}
</style>