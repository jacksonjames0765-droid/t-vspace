/* -------------------------
   Global Configuration & State
   ------------------------- */
let config = {
  mode: "canvas",
  color: "#ffffff",
  size: 14,
  sparkleSize: 5,
  density: 1.8,
  enabled: true,
  maxNodes: 20,
  reducedMotion: null,
  canvasDensity: 1,
};

const singleton = {
  // Canvas system
  canvas: null,
  ctx: null,
  canvasParticles: [],
  canvasAnimationId: null,
  canvasHue: 0,

  // DOM system
  domParticles: new Set(),
  domPool: [],
  domPointerHandler: null,
  domLeaveHandler: null,

  // Shared
  isInitialized: false,
  enabled: true,
  mode: "canvas",
};

/* -------------------------
   Helpers
   ------------------------- */
const prefersReducedMotion = () => 
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const isReducedMotion = () =>
  config.reducedMotion === null ? prefersReducedMotion() : !!config.reducedMotion;

/* -------------------------
   Particle Classes
   ------------------------- */
class CanvasParticle {
  constructor(x, y, hue) {
    this.x = x + (Math.random() - 0.5) * 15;
    this.y = y + (Math.random() - 0.5) * 15;
    this.size = Math.random() * 2 + 1;
    this.hue = hue;
    this.vx = (Math.random() - 0.5) * 1.5;
    this.vy = (Math.random() - 0.5) * 1.5 - 0.5;
    this.life = 1;
    this.decay = Math.random() * 0.02 + 0.01;
  }

  update() {
    this.x += this.vx;
    this.y += this.vy;
    this.life -= this.decay;
  }

  draw(ctx) {
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
    ctx.fillStyle = `hsla(${this.hue}, 100%, 65%, ${this.life})`;
    ctx.shadowBlur = 12;
    ctx.shadowColor = `hsl(${this.hue}, 100%, 65%)`;
    ctx.fill();
  }
}

/* -------------------------
   Canvas System
   ------------------------- */
function resizeCanvas() {
  if (!singleton.canvas) return;
  const dpr = window.devicePixelRatio || 1;
  const w = window.innerWidth;
  const h = window.innerHeight;
  singleton.canvas.width = w * dpr;
  singleton.canvas.height = h * dpr;
  singleton.canvas.style.width = `${w}px`;
  singleton.canvas.style.height = `${h}px`;
  if (singleton.ctx) singleton.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function canvasHandlePointerMove(e) {
  const density = Math.max(1, config.canvasDensity || 1);
  for (let i = 0; i < 4 * density; i++) {
    singleton.canvasParticles.push(new CanvasParticle(e.clientX, e.clientY, singleton.canvasHue));
  }
}

function canvasAnimate() {
  if (!singleton.ctx || !singleton.canvas) return;

  singleton.ctx.clearRect(0, 0, singleton.canvas.width, singleton.canvas.height);
  singleton.ctx.globalCompositeOperation = "lighter";
  singleton.canvasHue = (singleton.canvasHue + 0.5) % 360;

  for (let i = 0; i < singleton.canvasParticles.length; i++) {
    const p = singleton.canvasParticles[i];
    p.update();
    p.draw(singleton.ctx);
    if (p.life <= 0) {
      singleton.canvasParticles.splice(i, 1);
      i--;
    }
  }
  singleton.canvasAnimationId = requestAnimationFrame(canvasAnimate);
}

function startCanvasSystem() {
  if (singleton.canvas) return;
  singleton.canvas = document.createElement("canvas");
  singleton.canvas.className = "fairy-dust-canvas-singleton";
  document.body.appendChild(singleton.canvas);
  singleton.ctx = singleton.canvas.getContext("2d");
  
  resizeCanvas();
  window.addEventListener("resize", resizeCanvas);
  window.addEventListener("pointermove", canvasHandlePointerMove, { passive: true });
  singleton.canvasAnimationId = requestAnimationFrame(canvasAnimate);
}

function stopCanvasSystem() {
  if (singleton.canvasAnimationId) cancelAnimationFrame(singleton.canvasAnimationId);
  window.removeEventListener("resize", resizeCanvas);
  window.removeEventListener("pointermove", canvasHandlePointerMove);
  if (singleton.canvas && singleton.canvas.parentNode) singleton.canvas.remove();
  singleton.canvas = null;
  singleton.ctx = null;
  singleton.canvasParticles = [];
}

/* -------------------------
   DOM System
   ------------------------- */
function createDomParticle() {
  const el = document.createElement("div");
  el.className = "neon-sparkle";
  document.body.appendChild(el);
  return el;
}

function getDomParticle() {
  if (singleton.domPool.length) return singleton.domPool.pop();
  if (singleton.domParticles.size < config.maxNodes) return createDomParticle();
  const oldest = singleton.domParticles.values().next().value;
  singleton.domParticles.delete(oldest);
  return oldest;
}

function domEmit(x, y, vx, vy) {
  const el = getDomParticle();
  singleton.domParticles.add(el);

  const angle = Math.atan2(vy, vx);
  const speed = Math.sqrt(vx * vx + vy * vy);
  const spread = (Math.random() - 0.5) * 1.2;
  const velocity = speed * (0.3 + Math.random() * 0.5) + 0.4;

  const dx = Math.cos(angle + spread) * velocity * 100;
  const dy = Math.sin(angle + spread) * velocity * 100;
  const life = 900 + Math.random() * 400;
  const size = config.sparkleSize * (0.7 + Math.random() * 0.5);
  const rotation = (Math.random() - 0.5) * 720;

  el.style.setProperty("--dx", `${dx}px`);
  el.style.setProperty("--dy", `${dy}px`);
  el.style.setProperty("--life", `${life}ms`);
  el.style.setProperty("--size", `${size}px`);
  el.style.setProperty("--rot", `${rotation}deg`);
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;

  el.style.animation = "none";
  void el.offsetWidth;
  el.style.animation = `sparkle-life var(--life) ease-out forwards`;
  el.onanimationend = () => {
    singleton.domParticles.delete(el);
    singleton.domPool.push(el);
  };
}

let lastX = 0, lastY = 0, lastTime = 0, accumulatedDistance = 0;

function domPointerMove(e) {
  const now = performance.now();
  const dt = now - lastTime || 16;
  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  const distance = Math.sqrt(dx * dx + dy * dy);
  accumulatedDistance += distance;

  const emitThreshold = 5 / (config.density || 1.8);
  while (accumulatedDistance > emitThreshold) {
    domEmit(e.clientX, e.clientY, dx / dt, dy / dt);
    accumulatedDistance -= emitThreshold;
  }
  lastX = e.clientX; lastY = e.clientY; lastTime = now;
}

function startDomSystem() {
  if (singleton.domPointerHandler) return;
  singleton.domPointerHandler = domPointerMove;
  window.addEventListener("pointermove", singleton.domPointerHandler, { passive: true });
}

function stopDomSystem() {
  if (singleton.domPointerHandler) window.removeEventListener("pointermove", singleton.domPointerHandler);
  singleton.domPointerHandler = null;
  singleton.domParticles.forEach(p => p.remove());
  singleton.domPool.forEach(p => p.remove());
  singleton.domParticles.clear();
  singleton.domPool = [];
}

/* -------------------------
   Public API
   ------------------------- */
function applyMode(mode) {
  stopCanvasSystem();
  stopDomSystem();
  singleton.mode = mode;
  if (!singleton.enabled || isReducedMotion() || mode === "off") return;
  if (mode === "canvas") startCanvasSystem();
  else if (mode === "dom") startDomSystem();
}

export const mouseEffects = {
  init(options = {}) {
    if (singleton.isInitialized) return;
    Object.assign(config, options);
    singleton.enabled = config.enabled;
    applyMode(config.mode);
    singleton.isInitialized = true;
  },
  setMode(mode) { applyMode(mode); },
  enable() { singleton.enabled = true; applyMode(singleton.mode); },
  disable() { singleton.enabled = false; applyMode("off"); },
  spawnAt(x, y) {
    if (isReducedMotion()) return;
    if (singleton.mode === "canvas" && singleton.ctx) {
      for (let i = 0; i < 6; i++) singleton.canvasParticles.push(new CanvasParticle(x, y, singleton.canvasHue));
    } else if (singleton.mode === "dom") {
      for (let i = 0; i < 4; i++) domEmit(x, y, (Math.random() - 0.5) * 0.05, (Math.random() - 0.5) * 0.05);
    }
  }
};