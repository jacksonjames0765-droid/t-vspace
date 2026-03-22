// WindEffect.js
export default class WindEffect {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {Object} options
   *   - direction: degrees (0 = right)
   *   - gustCount, minDuration, maxDuration, minThickness, maxThickness
   *   - color: "r,g,b"
   *   - baseAlpha, trailFraction, samplesPerStrip, spread
   *   - curveScale: multiplier for curve control point distances (>=1)
   *   - spawnOffscreen: boolean, if true start/end are placed offscreen
   */
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;

    this.opts = {
      gustCount: options.gustCount ?? 10,
      minDuration: options.minDuration ?? 220,
      maxDuration: options.maxDuration ?? 520,
      minThickness: options.minThickness ?? 0.2,
      maxThickness: options.maxThickness ?? .6,
      color: options.color ?? '255,255,255',
      baseAlpha: options.baseAlpha ?? 0.28,
      trailFraction: options.trailFraction ?? 0.28,
      samplesPerStrip: options.samplesPerStrip ?? 28,
      direction: options.direction ?? 0,
      spread: options.spread ?? 0.18,
      curveScale: options.curveScale ?? 5.0,
      spawnOffscreen: options.spawnOffscreen ?? true,
      wobbleAmp: options.wobbleAmp ?? 0,
      wobbleFreq: options.wobbleFreq ?? 0.018,
      dpr: Math.max(1, window.devicePixelRatio || 1),
      ...options,
    };

    this.dpr = this.opts.dpr;
    this.gusts = [];
    this.running = false;
    this._raf = null;
    this._boundLoop = this._loop.bind(this);

    if (this.canvas && this.ctx) {
      this.resize();
      if ((this.canvas.clientWidth === 0 || this.canvas.clientHeight === 0)) {
        requestAnimationFrame(() => this.resize());
      }
    }

    this._initGusts();
  }

  // ---------- Math helpers ----------
  static cubic(p0, p1, p2, p3, t) {
    const u = 1 - t;
    const tt = t * t;
    const uu = u * u;
    const uuu = uu * u;
    const ttt = tt * t;
    return {
      x: uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
      y: uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y,
    };
  }

  static cubicDerivative(p0, p1, p2, p3, t) {
    const u = 1 - t;
    return {
      x:
        3 * u * u * (p1.x - p0.x) +
        6 * u * t * (p2.x - p1.x) +
        3 * t * t * (p3.x - p2.x),
      y:
        3 * u * u * (p1.y - p0.y) +
        6 * u * t * (p2.y - p1.y) +
        3 * t * t * (p3.y - p2.y),
    };
  }

  static approxLength(p0, p1, p2, p3, samples = 12) {
    let prev = p0;
    let len = 0;
    for (let i = 1; i <= samples; i++) {
      const t = i / samples;
      const pt = WindEffect.cubic(p0, p1, p2, p3, t);
      len += Math.hypot(pt.x - prev.x, pt.y - prev.y);
      prev = pt;
    }
    return len;
  }

  // ---------- Direction helpers ----------
  _directionVector() {
    const rad = (this.opts.direction % 360) * (Math.PI / 180);
    return { x: Math.cos(rad), y: Math.sin(rad) };
  }

  setDirection(deg) {
    this.opts.direction = deg % 360;
    this._initGusts();
  }

  setCurveScale(s) {
    this.opts.curveScale = Math.max(0.1, s);
    this._initGusts();
  }

  setSpawnOffscreen(flag) {
    this.opts.spawnOffscreen = !!flag;
    this._initGusts();
  }

  // ---------- Gust creation ----------
  _createGust() {
    const w = (this.canvas && this.canvas.width / this.dpr) || window.innerWidth;
    const h = (this.canvas && this.canvas.height / this.dpr) || window.innerHeight;
    const dir = this._directionVector();

    const centerX = w * 0.5;
    const centerY = h * 0.5;

    const perp = { x: -dir.y, y: dir.x };
    const lateral = (Math.random() - 0.5) * h * 0.6;

    // Offscreen margin: larger when spawnOffscreen true
    const baseMargin = Math.max(80, Math.min(w, h) * 0.08);
    const offMargin = this.opts.spawnOffscreen ? Math.max(baseMargin, Math.max(w, h) * 0.25) : baseMargin;

    // Start and end along direction vector, optionally offscreen
    const start = {
      x: centerX - dir.x * (w * 0.6 + offMargin) + perp.x * lateral,
      y: centerY - dir.y * (w * 0.6 + offMargin) + perp.y * lateral,
    };
    const end = {
      x: centerX + dir.x * (w * 0.6 + offMargin) + perp.x * lateral * (0.6 + Math.random() * 0.8),
      y: centerY + dir.y * (w * 0.6 + offMargin) + perp.y * lateral * (0.6 + Math.random() * 0.8),
    };

    // Control points scaled by curveScale to create larger curves
    const spread = this.opts.spread * Math.max(w, h) * this.opts.curveScale;
    const cp1 = {
      x: start.x + dir.x * (w * (0.12 + Math.random() * 0.18) * this.opts.curveScale) + perp.x * (Math.random() - 0.5) * spread,
      y: start.y + dir.y * (w * (0.12 + Math.random() * 0.18) * this.opts.curveScale) + perp.y * (Math.random() - 0.5) * spread,
    };
    const cp2 = {
      x: end.x - dir.x * (w * (0.12 + Math.random() * 0.18) * this.opts.curveScale) + perp.x * (Math.random() - 0.5) * spread * 0.6,
      y: end.y - dir.y * (w * (0.12 + Math.random() * 0.18) * this.opts.curveScale) + perp.y * (Math.random() - 0.5) * spread * 0.6,
    };

    const duration = Math.floor(this.opts.minDuration + Math.random() * (this.opts.maxDuration - this.opts.minDuration));
    const thickness = this.opts.minThickness + Math.random() * (this.opts.maxThickness - this.opts.minThickness);
    const length = WindEffect.approxLength(start, cp1, cp2, end, 20);

    // If spawnOffscreen is true, ensure head starts slightly before entering visible range
    const initialAge = this.opts.spawnOffscreen ? -Math.floor(duration * (0.08 + Math.random() * 0.12)) : Math.floor(Math.random() * duration);

    return {
      p0: start,
      p1: cp1,
      p2: cp2,
      p3: end,
      t: 0,
      duration,
      age: initialAge,
      thickness,
      length,
      alpha: 0,
      active: true,
      phase: Math.random() * Math.PI * 2,
    };
  }

  _initGusts() {
    this.gusts.length = 0;
    for (let i = 0; i < this.opts.gustCount; i++) {
      const g = this._createGust();
      // If not spawning offscreen, desync start positions
      if (!this.opts.spawnOffscreen) {
        g.age = Math.floor(Math.random() * g.duration);
        g.t = g.age / g.duration;
      } else {
        // For offscreen spawn, keep negative ages so they enter later
        g.t = Math.max(0, g.age / g.duration);
      }
      this.gusts.push(g);
    }
  }

  // ---------- Public controls ----------
  start() {
    if (this.running) return;
    this.running = true;
    this._raf = requestAnimationFrame(this._boundLoop);
  }

  stop() {
    this.running = false;
    if (this._raf) {
      cancelAnimationFrame(this._raf);
      this._raf = null;
    }
  }

  // Robust resize
  resize() {
    if (!this.canvas) return;
    if (!this.ctx) this.ctx = this.canvas.getContext('2d');
    if (!this.ctx) return;

    const cssW = (this.canvas.clientWidth && this.canvas.clientWidth > 0) ? this.canvas.clientWidth : window.innerWidth;
    const cssH = (this.canvas.clientHeight && this.canvas.clientHeight > 0) ? this.canvas.clientHeight : window.innerHeight;

    this.dpr = Math.max(1, window.devicePixelRatio || 1);

    this.canvas.width = Math.round(cssW * this.dpr);
    this.canvas.height = Math.round(cssH * this.dpr);
    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;

    if (typeof this.ctx.resetTransform === 'function') {
      this.ctx.resetTransform();
      this.ctx.scale(this.dpr, this.dpr);
    } else {
      try {
        this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      } catch (err) {
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
        this.ctx.scale(this.dpr, this.dpr);
      }
    }

    this._initGusts();
  }

  // ---------- Rendering: body follows head precisely ----------
  _drawStrip(gust) {
    const { ctx } = this;
    const { p0, p1, p2, p3, t, thickness, alpha } = gust;
    const trailFrac = this.opts.trailFraction;
    const tHead = Math.max(0, Math.min(1, t));
    const tTail = Math.max(0, tHead - trailFrac);
    const samples = Math.max(6, Math.floor(this.opts.samplesPerStrip * trailFrac));

    // Build centerline points from tail to head
    const points = [];
    for (let i = 0; i <= samples; i++) {
      const s = i / samples;
      const tt = tTail + (tHead - tTail) * s;
      const pt = WindEffect.cubic(p0, p1, p2, p3, tt);

      const deriv = WindEffect.cubicDerivative(p0, p1, p2, p3, tt);
      const len = Math.hypot(deriv.x, deriv.y) || 1;
      const nx = -deriv.y / len;
      const ny = deriv.x / len;

      const wobble = (this.opts.wobbleAmp && this.opts.wobbleFreq)
        ? Math.sin((gust.age + s * gust.duration) * this.opts.wobbleFreq + gust.phase) * this.opts.wobbleAmp * (1 - s)
        : 0;

      points.push({
        x: pt.x + nx * wobble,
        y: pt.y + ny * wobble,
        s,
      });
    }

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Multi-pass stroke for soft tapered strip
    const passes = 3;
    for (let pass = passes; pass >= 1; pass--) {
      const wFactor = 0.6 + (pass / passes) * 0.8;
      ctx.beginPath();
      for (let i = 0; i < points.length; i++) {
        const p = points[i];
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      const w = thickness * wFactor;
      ctx.lineWidth = w;
      const passAlpha = alpha * (0.18 + (pass / passes) * 0.82);
      ctx.strokeStyle = `rgba(${this.opts.color}, ${passAlpha})`;
      ctx.stroke();
    }

    // Per-segment dots for smooth taper and head fade
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      const segAlpha = alpha * (0.12 + 0.88 * p.s);
      const segRadius = thickness * (0.45 + 0.6 * p.s);
      ctx.beginPath();
      ctx.fillStyle = `rgba(${this.opts.color}, ${segAlpha})`;
      ctx.arc(p.x, p.y, segRadius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Brighter head
    const head = WindEffect.cubic(p0, p1, p2, p3, tHead);
    ctx.beginPath();
    ctx.fillStyle = `rgba(${this.opts.color}, ${Math.min(1, alpha * 1.6)})`;
    ctx.arc(head.x, head.y, thickness * 1.15, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _loop() {
    if (!this.running) return;
    if (!this.ctx) return;

    const { ctx, canvas } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    for (let i = 0; i < this.gusts.length; i++) {
      const g = this.gusts[i];
      g.age++;

      // head progress; allow negative ages for offscreen spawn
      const progress = g.age / g.duration;
      g.t = progress;

      // improved fade in/out using smoothstep
      const rampIn = 0.08;
      const rampOut = 0.18;
      let a = 1;
      if (progress < rampIn) {
        const x = Math.max(0, progress / rampIn);
        a = x * x * (3 - 2 * x);
      } else if (progress > 1 - rampOut) {
        const x = Math.max(0, (1 - progress) / rampOut);
        a = x * x * (3 - 2 * x);
      }
      g.alpha = Math.max(0, Math.min(1, a)) * this.opts.baseAlpha;

      // draw body that follows head
      if (g.t >= 0 && g.t <= 1) {
        this._drawStrip(g);
      }

      // recycle when finished
      if (g.t >= 1) {
        this.gusts[i] = this._createGust();
      }
    }

    this._raf = requestAnimationFrame(this._boundLoop);
  }
}
