import BaseEffect from './BaseEffect'; // Assuming the BaseEffect we created

export default class SnowEffect extends BaseEffect {
  constructor(canvas) {
    // 1. super(canvas) calls BaseEffect's constructor, which calls resize()
    super(canvas); 
    
    this.flakes = [];
    this._initFlakes();
  }

  // Use a dedicated init method like WindEffect does
  _initFlakes() {
    this.flakes = [];
    // Use logical dimensions (CSS pixels)
    const w = this.width; 
    const h = this.height;

    for (let i = 0; i < 200; i++) {
      this.flakes.push({
        x: Math.random() * w,
        y: Math.random() * h,
        r: 1 + Math.random() * 3,
        speed: 0.5 + Math.random() * 1.5,
        drift: Math.random() * 1 - 0.5,
      });
    }
  }

  // This is called by BaseEffect whenever the window resizes
  onResize(w, h) {
    this.width = w;
    this.height = h;
    this._initFlakes();
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.loop();
  }

  loop = () => {
    if (!this.running) return;

    const { ctx } = this;
    // Use the logical width/height for clearing
    ctx.clearRect(0, 0, this.width, this.height);

    ctx.fillStyle = "white";

    this.flakes.forEach((f) => {
      ctx.beginPath();
      // Because BaseEffect called ctx.setTransform(dpr...), 
      // these coordinates (f.x, f.y) map correctly to the screen.
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();

      // Update position
      f.y += f.speed;
      f.x += f.drift;

      // Reset when it leaves the logical screen height
      if (f.y > this.height) {
        f.y = -10;
        f.x = Math.random() * this.width;
      }
    });

    this._raf = requestAnimationFrame(this.loop);
  };
}