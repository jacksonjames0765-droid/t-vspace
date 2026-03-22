/**
 * ShapeTrail - Sparkle trail shape tracer
 */

// --- Utility helpers ---
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const now = () => performance.now();
const TAU = Math.PI * 2;

// --- Default styles inserted once ---
const STYLE_ID = 'shape-trail-styles';
if (typeof document !== 'undefined' && !document.getElementById(STYLE_ID)) {
  const s = document.createElement('style');
  s.id = STYLE_ID;
  s.textContent = `
    .shape-trail-canvas {
      position: fixed;
      left: 0;
      top: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
      z-index: 999999;
    }
    .shape-trail-vertex-img {
      position: absolute;
      transform: translate(-50%, -50%);
      pointer-events: none;
      will-change: transform, opacity;
    }
  `;
  document.head.appendChild(s);
}

// --- Class Definition ---
export class ShapeTrail {
  constructor(opts = {}) {
    this.container = opts.container instanceof HTMLElement ? opts.container : document.body;
    this.dpr = opts.dpr || Math.max(1, window.devicePixelRatio || 1);
    this.zIndex = opts.zIndex ?? 999999;
    this.width = 0;
    this.height = 0;

    // Canvas
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'shape-trail-canvas';
    this.canvas.style.zIndex = String(this.zIndex);
    this.ctx = this.canvas.getContext('2d', { alpha: true });
    this.container.appendChild(this.canvas);

    // Vertex image container
    this._imgContainer = document.createElement('div');
    this._imgContainer.style.position = 'fixed';
    this._imgContainer.style.left = '0';
    this._imgContainer.style.top = '0';
    this._imgContainer.style.width = '100%';
    this._imgContainer.style.height = '100%';
    this._imgContainer.style.pointerEvents = 'none';
    this._imgContainer.style.zIndex = String(this.zIndex - 1);
    this.container.appendChild(this._imgContainer);

    // State
    this._running = false;
    this._paused = false;
    this._raf = null;
    this._lastTs = now();

    // Shape & path
    this.shapeName = 'star';
    this.shapeOptions = { points: 5, radius: 120, innerRadiusRatio: 0.5 };
    this.path = [];
    this.segmentLengths = [];
    this.totalLength = 0;

    // Vertex images
    this.vertexImages = { dir: null, files: [], loaded: [] };

    // Main cluster
    this.cluster = {
      t: 0,
      speed: opts.speed ?? 0.08,
      size: opts.size ?? 14,
      color: opts.color ?? [255, 230, 200],
      glow: 1.0,
      nodeGlowBoost: 1.6,
      nodeGlowDuration: 220,
      easing: opts.easing ?? 'easeInOutQuad'
    };

    // Trail particles
    this.trail = {
      density: opts.density ?? 1.0,
      maxParticles: opts.maxParticles ?? 800,
      particles: new Map(),
      nextId: 1,
      baseLife: opts.baseLife ?? 900,
      fadeBeforeStop: opts.fadeBeforeStop ?? 180
    };

    this.globalComposite = opts.globalComposite ?? 'lighter';
    this._events = new Map();

    // Bindings
    this._onResize = this._onResize.bind(this);
    this._loop = this._loop.bind(this);

    // Init
    this._resize();
    window.addEventListener('resize', this._onResize);
    this.setShape(this.shapeName, this.shapeOptions);
  }

  // --- Public API ---
  start() {
    if (this._running) return;
    this._running = true;
    this._paused = false;
    this._lastTs = now();
    this._raf = requestAnimationFrame(this._loop);
    this._emit('started');
  }

  stop() {
    if (!this._running) return;
    this._running = false;
    cancelAnimationFrame(this._raf);
    this._raf = null;
    this._clearParticles();
    this._emit('stopped');
  }

  pause() {
    if (!this._running || this._paused) return;
    this._paused = true;
    this._emit('paused');
  }

  resume() {
    if (!this._running || !this._paused) return;
    this._paused = false;
    this._lastTs = now();
    this._emit('resumed');
  }

  destroy() {
    this.stop();
    window.removeEventListener('resize', this._onResize);
    try { this.canvas.remove(); } catch (e) {}
    try { this._imgContainer.remove(); } catch (e) {}
    this._events.clear();
  }

  on(event, handler) {
    if (!this._events.has(event)) this._events.set(event, new Set());
    this._events.get(event).add(handler);
  }

  off(event, handler) {
    if (!this._events.has(event)) return;
    this._events.get(event).delete(handler);
  }

  setShape(name, options = {}) {
    this.shapeName = name;
    this.shapeOptions = Object.assign({}, this.shapeOptions, options);
    this._computePath();
    this._placeVertexImages();
  }

  setVertexImages({ dir = null, files = [] } = {}) {
    this.vertexImages.dir = dir;
    this.vertexImages.files = Array.isArray(files) ? files.slice() : [];
    this._loadVertexImages();
  }

  // --- Internal Methods ---
  _emit(event, payload) {
    const set = this._events.get(event);
    if (!set) return;
    for (const h of Array.from(set)) {
      try { h(payload); } catch (e) { console.error('shape-trail event error', e); }
    }
  }

  _onResize() {
    this._resize();
    this._computePath();
    this._placeVertexImages();
  }

  _resize() {
    const rect = this.container.getBoundingClientRect();
    const cssW = Math.max(1, rect.width);
    const cssH = Math.max(1, rect.height);
    this.canvas.width = Math.round(cssW * this.dpr);
    this.canvas.height = Math.round(cssH * this.dpr);
    this.canvas.style.width = cssW + 'px';
    this.canvas.style.height = cssH + 'px';
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.width = cssW;
    this.height = cssH;
  }

  _computePath() {
    const cx = this.width / 2;
    const cy = this.height / 2;
    const opts = this.shapeOptions;
    let vertices = [];

    if (this.shapeName === 'circle') {
      const segments = opts.segments ?? 120;
      const r = opts.radius ?? Math.min(this.width, this.height) * 0.22;
      for (let i = 0; i < segments; i++) {
        const a = (i / segments) * TAU;
        vertices.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
      }
    } else if (this.shapeName === 'square') {
      const size = opts.size ?? Math.min(this.width, this.height) * 0.35;
      const half = size / 2;
      vertices = [
        { x: cx - half, y: cy - half },
        { x: cx + half, y: cy - half },
        { x: cx + half, y: cy + half },
        { x: cx - half, y: cy + half }
      ];
      vertices = this._subdivideVertices(vertices, opts.subdivide ?? 40);
    } else if (this.shapeName === 'star') {
      const points = Math.max(5, opts.points || 5);
      const outerR = opts.radius ?? Math.min(this.width, this.height) * 0.28;
      const innerR = outerR * (opts.innerRadiusRatio ?? 0.45);
      for (let i = 0; i < points * 2; i++) {
        const a = -Math.PI / 2 + (i * TAU) / (points * 2);
        const r = (i % 2 === 0) ? outerR : innerR;
        vertices.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
      }
      vertices = this._subdivideVertices(vertices, opts.subdivide ?? 30);
    }

    this.path = vertices;
    this.segmentLengths = [];
    this.totalLength = 0;
    for (let i = 0; i < vertices.length; i++) {
      const a = vertices[i];
      const b = vertices[(i + 1) % vertices.length];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      this.segmentLengths.push(len);
      this.totalLength += len;
    }
    this.cluster.t = Math.random();
  }

  _subdivideVertices(vertices, subdivisions = 40) {
    const out = [];
    for (let i = 0; i < vertices.length; i++) {
      const a = vertices[i];
      const b = vertices[(i + 1) % vertices.length];
      for (let s = 0; s < subdivisions; s++) {
        const p = s / subdivisions;
        out.push({ x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p });
      }
    }
    return out;
  }

  _tToPosition(t) {
    if (!this.path.length) return { x: 0, y: 0 };
    const target = (t % 1) * this.totalLength;
    let acc = 0;
    for (let i = 0; i < this.path.length; i++) {
      const len = this.segmentLengths[i];
      if (acc + len >= target) {
        const a = this.path[i];
        const b = this.path[(i + 1) % this.path.length];
        const local = (target - acc) / len;
        return { x: a.x + (b.x - a.x) * local, y: a.y + (b.y - a.y) * local, segmentIndex: i };
      }
      acc += len;
    }
    return { x: 0, y: 0, segmentIndex: 0 };
  }

  _placeVertexImages() {
    this._imgContainer.innerHTML = '';
    this._vertexImgEls = [];
    const files = this.vertexImages.loaded || [];
    if (!files.length || this.shapeName === 'circle') return;

    const desired = (this.shapeName === 'star') ? (this.shapeOptions.points * 2 || 10) : 4;
    const step = Math.max(1, Math.floor(this.path.length / desired));
    
    for (let i = 0; i < this.path.length; i += step) {
      const node = this.path[i];
      const file = files[Math.floor(Math.random() * files.length)];
      const img = document.createElement('img');
      img.className = 'shape-trail-vertex-img';
      img.src = file;
      img.style.left = `${node.x}px`;
      img.style.top = `${node.y}px`;
      this._imgContainer.appendChild(img);
      this._vertexImgEls.push(img);
    }
  }

  _loadVertexImages() {
    const dir = this.vertexImages.dir;
    const files = this.vertexImages.files || [];
    if (!dir || !files.length) {
      this.vertexImages.loaded = [];
      this._placeVertexImages();
      return;
    }
    this.vertexImages.loaded = files.map(f => f.match(/^https?:\/\//) ? f : (dir.replace(/\/$/, '') + '/' + f.replace(/^\//, '')));
    this._placeVertexImages();
  }

  _loop(ts) {
    if (!this._running) return;
    const dt = clamp(ts - this._lastTs, 0, 60);
    this._lastTs = ts;
    if (!this._paused) this._update(dt);
    this._render();
    this._raf = requestAnimationFrame(this._loop);
  }

  _update(dtMs) {
    const dt = dtMs / 1000;
    const prevT = this.cluster.t;
    this.cluster.t = (this.cluster.t + this.cluster.speed * dt) % 1;

    const prevPos = this._tToPosition(prevT);
    const curPos = this._tToPosition(this.cluster.t);
    const dist = Math.hypot(curPos.x - prevPos.x, curPos.y - prevPos.y);
    
    const spawnCount = Math.floor(dist * this.trail.density * this.dpr);
    for (let i = 0; i < spawnCount; i++) {
      this._spawnParticle(prevPos.x + (curPos.x - prevPos.x) * (i / spawnCount), prevPos.y + (curPos.y - prevPos.y) * (i / spawnCount));
    }

    for (const [id, p] of this.trail.particles) {
      p.age += dtMs;
      p.vx *= (1 - 0.02 * dtMs / 16);
      p.vy += p.gravity * dtMs * 0.06;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const remaining = p.life - p.age;
      if (remaining <= 0) this.trail.particles.delete(id);
      else p.alpha = clamp(remaining / this.trail.fadeBeforeStop, 0, 1) * (remaining / p.life);
    }
  }

  _spawnParticle(x, y) {
    const id = 'p' + (this.trail.nextId++);
    const angle = Math.random() * TAU;
    const speed = (6 + Math.random() * 40) * this.dpr;
    this.trail.particles.set(id, {
      x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      life: this.trail.baseLife * (0.6 + Math.random() * 1.2),
      age: 0, size: (0.6 + Math.random() * 1.8) * (this.cluster.size * 0.35),
      alpha: 1, gravity: 0.02 + Math.random() * 0.06, color: this.cluster.color
    });
  }

  _clearParticles() {
    this.trail.particles.clear();
    this.trail.nextId = 1;
  }

  _render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.save();
    ctx.globalCompositeOperation = this.globalComposite;
    for (const p of this.trail.particles.values()) this._drawParticle(ctx, p);
    const pos = this._tToPosition(this.cluster.t);
    this._drawCluster(ctx, pos.x, pos.y, this.cluster.glow);
    ctx.restore();
  }

  _drawCluster(ctx, x, y, glow) {
    const size = this.cluster.size;
    const [r, g, b] = this.cluster.color;
    const halo = size * 3.2 * glow;
    const g1 = ctx.createRadialGradient(x, y, 0, x, y, halo);
    g1.addColorStop(0, `rgba(${r},${g},${b},${0.45 * glow})`);
    g1.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = g1;
    ctx.beginPath(); ctx.arc(x, y, halo, 0, TAU); ctx.fill();
  }

  _drawParticle(ctx, p) {
    const [r, g, b] = p.color;
    const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 3.2);
    grad.addColorStop(0, `rgba(255,255,255,${p.alpha})`);
    grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size * 2.2, 0, TAU); ctx.fill();
  }
}

// --- Exports ---

// Factory function for convenience
export function createShapeTrail(opts) {
  return new ShapeTrail(opts);
}

// Default export is the class itself
export default ShapeTrail;