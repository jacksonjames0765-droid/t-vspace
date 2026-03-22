import BaseEffect from './BaseEffect';

export default class RainEffect extends BaseEffect {
  constructor(canvas) {
    super(canvas); // Handles the scaling/DPR logic immediately
    this.drops = [];
    this.init();
  }

  init() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.drops = Array.from({ length: 300 }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      len: 10 + Math.random() * 20,
      speed: 4 + Math.random() * 4,
    }));
  }

  onResize() { this.init(); } // Re-randomize on resize

  start() {
    this.running = true;
    this.loop();
  }

  loop = () => {
    if (!this.running) return;
    const w = window.innerWidth;
    const h = window.innerHeight;

    this.ctx.clearRect(0, 0, w, h);
    this.ctx.strokeStyle = "rgba(174,194,224,0.6)";
    this.ctx.lineWidth = 1;

    this.drops.forEach(d => {
      this.ctx.beginPath();
      this.ctx.moveTo(d.x, d.y);
      this.ctx.lineTo(d.x, d.y + d.len);
      this.ctx.stroke();
      d.y += d.speed;
      if (d.y > h) { d.y = -d.len; d.x = Math.random() * w; }
    });

    this._raf = requestAnimationFrame(this.loop);
  }
}