// src/effects/BaseEffect.js
export default class BaseEffect {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.running = false;
    this._raf = null;
    this.dpr = window.devicePixelRatio || 1;
    
    // Immediate resize to fix the "Incredibly Large" issue on init
    this.resize();
  }

  resize() {
    if (!this.canvas || !this.ctx) return;

    const width = window.innerWidth;
    const height = window.innerHeight;

    // 1. Set physical resolution
    this.canvas.width = Math.round(width * this.dpr);
    this.canvas.height = Math.round(height * this.dpr);

    // 2. Set display size
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;

    // 3. Normalize coordinate system (The WindEffect trick)
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    
    // If the child class has specific resize logic (like re-seeding particles), call it
    if (this.onResize) this.onResize(width, height);
  }

  stop() {
    this.running = false;
    if (this._raf) cancelAnimationFrame(this._raf);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }
}