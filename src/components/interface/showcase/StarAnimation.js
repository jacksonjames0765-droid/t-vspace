/**
 * Luminous Stars Overlay
 * - Expects an existing canvas element (e.g., passed via Vue template ref).
 * - Stars grow to max size at half-life, then shrink to 0 at end of life.
 * - Stars slowly rotate and experience a gravitational drift.
 * - Exploding stars: optional delay before explosion, explosion expands and fades with easing,
 * produces a screen flash and emits sparkles that float and fade.
 */

export default class LuminousStars {
  constructor(opts = {}) {
    // VUE ADAPTATION: Accept an existing canvas element rather than creating one.
    this.canvas = opts.canvas;
    if (!this.canvas) throw new Error('LuminousStars requires a canvas element in options');

    this.dpr = Math.max(1, window.devicePixelRatio || 1);
    this.ctx = this.canvas.getContext('2d', { alpha: true });

    this._resize();

    // Collections
    this.stars = new Map(); // id -> star
    this.particles = new Map(); // id -> sparkle particle
    this._id = 1;

    // Flash overlay state
    this.flash = { intensity: 0, decay: 0.02 };

    // Animation control
    this._running = false;
    this._raf = null;
    this._lastTs = performance.now();

    // Bindings
    this._onResize = this._onResize.bind(this);
    this._loop = this._loop.bind(this);

    window.addEventListener('resize', this._onResize);
  }

  // Public API ---------------------------------------------------------------

  start() {
    if (this._running) return;
    this._running = true;
    this._lastTs = performance.now();
    this._raf = requestAnimationFrame(this._loop);
  }

  stop() {
    if (!this._running) return;
    this._running = false;
    cancelAnimationFrame(this._raf);
    this._raf = null;
  }

  destroy() {
    this.stop();
    window.removeEventListener('resize', this._onResize);
    // VUE ADAPTATION: Removed this.canvas.remove() since Vue manages the DOM element.
    this.stars.clear();
    this.particles.clear();
  }

  clear() {
    this.stars.clear();
    this.particles.clear();
  }

  spawnStar(options = {}) {
    const rect = this.canvas.getBoundingClientRect();
    const w = rect.width * this.dpr;
    const h = rect.height * this.dpr;

    const id = this._id++;
    const now = performance.now();

    const star = {
      id,
      createdAt: now,
      life: options.life ?? 4000,
      maxSize: options.maxSize ?? (12 + Math.random() * 12),
      color: options.color ?? [255, 255, 220],
      rotation: Math.random() * Math.PI * 2,
      rotationSpeed: options.rotationSpeed ?? ( (Math.random() - 0.5) * 0.6 ),
      pos: {
        x: (options.x !== undefined ? options.x : (Math.random() * rect.width)) * this.dpr,
        y: (options.y !== undefined ? options.y : (Math.random() * rect.height)) * this.dpr
      },
      // Velocities: random in both axes (no downward bias)
      vel: {
        x: (Math.random() - 0.5) * 10 * this.dpr,
        y: (Math.random() - 0.5) * 10 * this.dpr
      },
      // Drift (acceleration): small random drift in both axes (can be negative or positive)
      acc: {
        x: (options.drift?.x ?? ((Math.random() - 0.5) * 0.04)) * this.dpr,
        y: (options.drift?.y ?? ((Math.random() - 0.5) * 0.04)) * this.dpr
      },
      luminosity: options.luminosity ?? 1,
      exploding: !!options.exploding,
      explosionDelay: options.explosionDelay ?? 0,
      sparkleCount: options.sparkleCount ?? 18,
      state: 'alive',
      halfLife: (options.life ?? 4000) / 2
    };

    this.stars.set(id, star);
    return id;
  }

  spawnRandomStar(opts = {}) {
    return this.spawnStar(Object.assign({}, opts));
  }

  // Internal helpers --------------------------------------------------------

  _onResize() {
    this._resize();
  }

  _resize() {
    // VUE ADAPTATION: Measure the parent element or fallback to body, 
    // ensuring the canvas scales to fit its Vue container.
    const parent = this.canvas.parentElement || document.body;
    const rect = parent.getBoundingClientRect();
    const cssW = Math.max(1, rect.width);
    const cssH = Math.max(1, rect.height);
    
    this.canvas.width = Math.round(cssW * this.dpr);
    this.canvas.height = Math.round(cssH * this.dpr);
    this.canvas.style.width = cssW + 'px';
    this.canvas.style.height = cssH + 'px';
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); 
  }

  _loop(ts) {
    const dt = Math.min(40, ts - this._lastTs); 
    this._lastTs = ts;

    this._update(dt);
    this._render();

    if (this._running) this._raf = requestAnimationFrame(this._loop);
  }

  _update(dtMs) {
    const dt = dtMs / 1000; 

    for (const [id, star] of this.stars) {
      if (star.state === 'dead') {
        this.stars.delete(id);
        continue;
      }

      star.vel.x += star.acc.x * dtMs;
      star.vel.y += star.acc.y * dtMs;
      star.pos.x += star.vel.x * dt;
      star.pos.y += star.vel.y * dt;

      star.rotation += star.rotationSpeed * dt;

      const age = performance.now() - star.createdAt;
      const t = clamp(age / star.life, 0, 1);

      if (star.exploding && star.state === 'alive' && age >= star.halfLife) {
        if (star.explosionDelay > 0) {
          star.state = 'primed';
          star._explodeAt = performance.now() + star.explosionDelay;
        } else {
          this._triggerExplosion(star);
        }
      }

      if (star.state === 'primed') {
        if (performance.now() >= star._explodeAt) {
          this._triggerExplosion(star);
        }
      }

      if (!star.exploding && age >= star.life) {
        star.state = 'dead';
      }

      const margin = 200 * this.dpr;
      if (star.pos.x < -margin || star.pos.x > (this.canvas.width + margin) ||
          star.pos.y < -margin || star.pos.y > (this.canvas.height + margin)) {
        this.stars.delete(id);
      }
    }

    for (const [id, p] of this.particles) {
      p.vx += (p.ax || 0) * dt;
      p.vy += (p.ay || 0) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dtMs;
      p.rotation += p.spin * dt;

      if (p.life <= 0) {
        this.particles.delete(id);
      }
    }

    if (this.flash.intensity > 0) {
      this.flash.intensity = Math.max(0, this.flash.intensity - this.flash.decay * dtMs);
    }
  }

  _triggerExplosion(star) {
    if (star.state === 'exploding' || star.state === 'dead') return;
    star.state = 'exploding';
    star._explosionStart = performance.now();

    const explosionDuration = 350 + Math.random() * 200; 
    star._explosionDuration = explosionDuration;

    const flashStrength = clamp((star.maxSize / 30) * star.luminosity, 0.2, 1.0);
    this.flash.intensity = Math.max(this.flash.intensity, flashStrength);

    const count = star.sparkleCount;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = (30 + Math.random() * 120) * this.dpr;
      const vx = Math.cos(angle) * speed;
      const vy = Math.sin(angle) * speed;
      const life = 600 + Math.random() * 900; 
      const size = 1 + Math.random() * 3;
      const id = 'p' + (this._id++);
      this.particles.set(id, {
        id, x: star.pos.x, y: star.pos.y, vx, vy,
        ax: 0, ay: 10 * this.dpr, life,
        color: star.color, size, rotation: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 6
      });
    }

    setTimeout(() => {
      star.state = 'dead';
    }, explosionDuration + 50);
  }

  _render() {
    const ctx = this.ctx;
    const canvas = this.canvas;

    // Reset composite operation for clearing
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Use additive blending for everything luminous
    ctx.globalCompositeOperation = 'lighter';

    for (const star of this.stars.values()) {
      this._drawStar(ctx, star);
    }

    for (const p of this.particles.values()) {
      this._drawParticle(ctx, p);
    }

    // Reset composite operation for the screen flash
    ctx.globalCompositeOperation = 'source-over';
    if (this.flash.intensity > 0.001) {
      ctx.save();
      const alpha = clamp(this.flash.intensity, 0, 1);
      ctx.fillStyle = `rgba(255,255,255,${alpha * 0.18})`;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
    }
  }

  _drawStar(ctx, star) {
    const age = performance.now() - star.createdAt;
    const life = star.life;
    const half = star.halfLife;
    const t = clamp(age / life, 0, 1);

    let size;
    if (age <= half) {
      const p = age / half;
      size = star.maxSize * this._easeOutCubic(p);
    } else {
      const p = (age - half) / (life - half);
      size = star.maxSize * (1 - this._easeInCubic(p));
    }

    // Hardening: ensure size is never zero to avoid Canvas gradient/arc errors
    size = Math.max(0.1, size);

    let explosionProgress = 0;
    if (star.state === 'exploding') {
      const exAge = performance.now() - star._explosionStart;
      explosionProgress = clamp(exAge / star._explosionDuration, 0, 1);
      const expand = 1 + 0.5 + Math.random() * 0.5;
      size = size * (1 + (expand - 1) * this._easeOutQuad(explosionProgress));
    }

    let lum;
    if (age <= half) {
      lum = star.luminosity * (0.6 + 0.4 * (age / half));
    } else {
      lum = star.luminosity * (0.6 + 0.4 * (1 - (age - half) / (life - half)));
    }
    
    // Twinkle effect: Add a fast subtle shimmer based on age and unique ID
    const twinkle = 1 + 0.25 * Math.sin(age * 0.008 + star.id);
    lum = clamp(lum * twinkle, 0, 1.5);

    if (star.state === 'exploding') {
      lum = Math.min(2.0, lum * (1 + 1.2 * (1 - Math.abs(0.5 - explosionProgress) * 2)));
    }

    ctx.save();
    ctx.translate(star.pos.x, star.pos.y);
    ctx.rotate(star.rotation);

    // compute radii
    const glowRadius = Math.max(0.1, size * 2.8);
    const [r, g, b] = Array.isArray(star.color) ? star.color : this._parseColor(star.color);

    // 1. Draw outer ambient glow
    if (glowRadius > 0.1) {
      const glowGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, glowRadius);
      glowGrad.addColorStop(0, `rgba(${r},${g},${b},${0.4 * lum})`);
      glowGrad.addColorStop(0.3, `rgba(${r},${g},${b},${0.1 * lum})`);
      glowGrad.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = glowGrad;
      ctx.beginPath();
      ctx.arc(0, 0, glowRadius, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Draw cinematic lens flare spikes
    this._drawStarSpikes(ctx, size * 1.5, lum, [r, g, b]);

    // 3. Draw hot core
    const coreRadius = Math.max(0.1, size * 0.5);
    const coreGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, coreRadius);
    coreGrad.addColorStop(0, `rgba(255,255,255,${1.0 * lum})`); // Pure white center
    coreGrad.addColorStop(0.4, `rgba(255,255,255,${0.8 * lum})`); // Slight bleed
    coreGrad.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(0, 0, coreRadius, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _drawStarSpikes(ctx, radius, lum, rgb) {
    ctx.save();
    const [r, g, b] = rgb;
    
    // Create a beautiful tapering 4-point star path using quadratic curves
    const inner = Math.max(0.1, radius * 0.15); 
    const outer = Math.max(0.1, radius * 1.2);  
    
    // Draw the spikes slightly faded to match the star color
    ctx.fillStyle = `rgba(${r},${g},${b},${0.7 * lum})`;
    ctx.beginPath();
    
    // Top spike
    ctx.moveTo(0, -outer);
    ctx.quadraticCurveTo(inner, -inner, outer, 0); // Right spike
    ctx.quadraticCurveTo(inner, inner, 0, outer);  // Bottom spike
    ctx.quadraticCurveTo(-inner, inner, -outer, 0); // Left spike
    ctx.quadraticCurveTo(-inner, -inner, 0, -outer); // Back to top
    
    ctx.fill();
    
    // Optional: add a smaller, brighter white star spike path inside it for intense cores
    ctx.fillStyle = `rgba(255,255,255,${0.5 * lum})`;
    ctx.beginPath();
    const innerCore = inner * 0.5;
    const outerCore = outer * 0.6;
    ctx.moveTo(0, -outerCore);
    ctx.quadraticCurveTo(innerCore, -innerCore, outerCore, 0);
    ctx.quadraticCurveTo(innerCore, innerCore, 0, outerCore);
    ctx.quadraticCurveTo(-innerCore, innerCore, -outerCore, 0);
    ctx.quadraticCurveTo(-innerCore, -innerCore, 0, -outerCore);
    ctx.fill();

    ctx.restore();
  }

  _drawParticle(ctx, p) {
    const pSize = Math.max(0.1, p.size);
    const alpha = clamp(p.life / 1000, 0, 1);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rotation);
    const [r, g, b] = Array.isArray(p.color) ? p.color : this._parseColor(p.color);
    
    // Make particles look like tiny glowing embers rather than blurry circles
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, pSize * 2);
    grad.addColorStop(0, `rgba(255,255,255,${1.0 * alpha})`);
    grad.addColorStop(0.4, `rgba(${r},${g},${b},${0.8 * alpha})`);
    grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, pSize * 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
  _easeInCubic(t) { return t * t * t; }
  _easeOutQuad(t) { return 1 - (1 - t) * (1 - t); }

  _parseColor(c) {
    if (!c) return [255, 255, 255];
    if (Array.isArray(c)) return c;
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.fillStyle = c;
    const computed = ctx.fillStyle; 
    if (computed.startsWith('rgb')) {
      const nums = computed.match(/\d+/g).map(Number);
      return [nums[0], nums[1], nums[2]];
    }
    if (computed.startsWith('#')) {
      const hex = computed.slice(1);
      if (hex.length === 3) {
        return [parseInt(hex[0] + hex[0], 16), parseInt(hex[1] + hex[1], 16), parseInt(hex[2] + hex[2], 16)];
      } else if (hex.length === 6) {
        return [parseInt(hex.slice(0,2),16), parseInt(hex.slice(2,4),16), parseInt(hex.slice(4,6),16)];
      }
    }
    return [255, 255, 255];
  }
}

// Helper clamp
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
